//! В памяти остаются только рёбра наследования. Сигнатуры читаем
//! отдельно и отбираем по имени и владельцу, не загружая целые классы.
use super::{Documents, functional};
use crate::{
    Result,
    matching::same_types,
    model::{Declaration, Kind, LIMIT, Language, Response, Symbol},
    syntax::Target,
};
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Default)]
pub(super) struct Hierarchy {
    pub(super) lambda_types: HashSet<String>,
    parents: HashMap<String, Vec<String>>,
    arguments: HashMap<String, Vec<Vec<String>>>,
    parameters: HashMap<String, Vec<String>>,
}

fn qualified(lang: Language, package: &str, name: &str) -> String {
    if lang == Language::Java && !package.is_empty() {
        format!("{package}.{name}")
    } else {
        name.to_string()
    }
}

fn origin(docs: &Documents, source: &str, target: &Target) -> String {
    if docs.language == Language::Java && !target.module.is_empty() {
        return target.module.replace('/', ".");
    }
    let name = if target.is_type {
        &target.name
    } else {
        &target.owner
    };
    qualified(docs.language, &docs.buffers[source].package, name)
}

impl Hierarchy {
    pub(super) fn read(docs: &Documents, query: Kind) -> Result<Self> {
        let mut graph = Self::default();
        // Фильтруем строки до разбора JSON. Подстановки и сведения о
        // лямбдах собираем вместе с рёбрами за один проход по снимку.
        let java = docs.language == Language::Java;
        let lambdas = java && query == Kind::Implementation;
        docs.visit_matching(
            |_| true,
            |row| {
                row.contains("\"bases\":[")
                    || java && row.contains("\"type_parameters\":[")
                    || lambdas && row.contains("\"kind\":\"lambda\"")
            },
            |_, file| {
                for d in &file.entries {
                    if lambdas && d.symbol.kind == "lambda" {
                        graph.lambda_types.insert(d.symbol.owner.clone());
                    }
                    if !d.type_parameters.is_empty() {
                        graph.parameters.insert(
                            qualified(docs.language, &file.package, &d.symbol.name),
                            d.type_parameters.clone(),
                        );
                    }
                    if !d.bases.is_empty() {
                        let name = qualified(docs.language, &file.package, &d.symbol.name);
                        if !d.base_arguments.is_empty() {
                            graph
                                .arguments
                                .insert(name.clone(), d.base_arguments.clone());
                        }
                        graph
                            .parents
                            .entry(name)
                            .or_default()
                            .extend(d.bases.iter().cloned());
                    }
                }
                true
            },
        )?;
        Ok(graph)
    }

    // В цепочке Local extends Base<String> implements Store<T> сравниваем
    // параметр метода контракта уже после подстановки T = String.
    fn java_params(&self, child: &str, base: &str, actual: &[String], expected: &[String]) -> bool {
        if actual.len() != expected.len() {
            return false;
        }
        let Some(params) = self.parameters.get(base) else {
            return same_types(expected, actual);
        };
        if !params.iter().any(|p| expected.contains(p)) {
            return same_types(expected, actual);
        }
        let mut pending = VecDeque::from([(child, Vec::<&str>::new())]);
        let mut seen = HashSet::from([child]);
        while let Some((current, values)) = pending.pop_front() {
            let Some(bases) = self.parents.get(current) else {
                continue;
            };
            let names = self.parameters.get(current);
            let resolve = |arg: &String| {
                names
                    .and_then(|ns| ns.iter().position(|p| p == arg))
                    .and_then(|i| values.get(i))
                    .copied()
            };
            for (i, parent) in bases.iter().enumerate() {
                if !seen.insert(parent) {
                    continue;
                }
                let args: Vec<_> = self
                    .arguments
                    .get(current)
                    .and_then(|v| v.get(i))
                    .into_iter()
                    .flatten()
                    .map(|arg| resolve(arg).unwrap_or(arg.as_str()))
                    .collect();
                if parent == base {
                    return expected.iter().zip(actual).all(|(p, a)| {
                        let ty = params
                            .iter()
                            .position(|n| n == p)
                            .and_then(|i| args.get(i))
                            .copied()
                            .unwrap_or(p);
                        a.is_empty() || ty.is_empty() || a == ty
                    });
                }
                pending.push_back((parent, args));
            }
        }
        same_types(expected, actual)
    }

    fn descendants<'a>(&'a self, root: &'a str) -> HashSet<&'a str> {
        let mut children = HashMap::<&str, Vec<&str>>::new();
        for (name, bases) in &self.parents {
            for base in bases {
                children.entry(base).or_default().push(name);
            }
        }
        let mut pending = vec![root];
        let mut found = HashSet::new();
        while let Some(current) = pending.pop() {
            if let Some(next) = children.get(current) {
                for &child in next {
                    if child != root && found.insert(child) {
                        pending.push(child);
                    }
                }
            }
        }
        found
    }

    // В каждой ветви наследования останавливаемся на ближайшем объявлении.
    // Множество посещённых узлов ограничивает обход ромбов и циклов в черновике.
    pub(super) fn ancestors<'a>(&'a self, root: &'a str, mut visit: impl FnMut(&'a str) -> bool) {
        let mut pending = VecDeque::from([root]);
        let mut seen = HashSet::from([root]);
        while let Some(current) = pending.pop_front() {
            if let Some(next) = self.parents.get(current) {
                for parent in next {
                    if seen.insert(parent.as_str()) && visit(parent) {
                        pending.push_back(parent)
                    }
                }
            }
        }
    }
}

fn compatible_return(expected: &[String], actual: &[String]) -> bool {
    let Some(result) = expected.first() else {
        return true;
    };
    let Some(actual) = actual.first() else {
        return false;
    };
    let primitive = |name: &str| {
        matches!(
            name,
            "void" | "boolean" | "byte" | "char" | "short" | "int" | "long" | "float" | "double"
        )
    };
    // У переопределённого метода разрешён ковариантный возвращаемый тип.
    result == actual || (!primitive(result) && !primitive(actual))
}

fn method(
    lang: Language,
    target: &Target,
    d: &Declaration,
    java_params: impl FnOnce(&[String], &[String]) -> bool,
) -> bool {
    if d.hidden || d.symbol.kind != "method" || d.symbol.name != target.name {
        return false;
    }
    if lang == Language::Java && !compatible_return(&target.returns, &d.returns) {
        return false;
    }
    match (&target.params, &d.params) {
        (None, _) => true,
        (Some(expected), Some(actual)) if lang == Language::Java => java_params(expected, actual),
        (Some(expected), Some(actual)) => {
            expected.len() == actual.len()
                || matches!(
                    lang,
                    Language::JavaScript | Language::Python | Language::Ruby
                )
        }
        (_, None) => lang != Language::Java,
    }
}

fn is_type(s: &Symbol) -> bool {
    matches!(
        s.kind.as_str(),
        "class" | "enum" | "record" | "struct" | "type" | "interface"
    )
}

pub(super) fn parents(docs: &Documents, source: &str, target: &Target) -> Result<Response> {
    let mut response = Response::default();
    let graph = Hierarchy::read(docs, Kind::Parent)?;
    let root = origin(docs, source, target);
    let mut owners = HashSet::new();
    graph.ancestors(&root, |owner| {
        owners.insert(owner);
        !target.is_type
    });
    if owners.is_empty() {
        return Ok(response);
    }
    let mut found = HashMap::<String, Vec<(String, Symbol)>>::new();
    let mut count = 0;
    let names: Vec<_> = if target.is_type {
        owners
            .iter()
            .map(|name| name.rsplit('.').next().unwrap_or(name))
            .collect()
    } else {
        vec![target.name.as_str()]
    };
    docs.visit_matching(
        |_| true,
        |row| names.iter().any(|name| row.contains(name)),
        |path, file| {
            for d in &file.entries {
                let s = &d.symbol;
                let name = if target.is_type && is_type(s) {
                    &s.name
                } else if !target.is_type && s.kind == "method" && s.name == target.name {
                    &s.owner
                } else {
                    continue;
                };
                let owner = qualified(docs.language, &file.package, name);
                if owners.contains(owner.as_str())
                    && s.valid()
                    && (target.is_type
                        || method(docs.language, target, d, |child, base| {
                            graph.java_params(&root, &owner, child, base)
                        }))
                {
                    if count == LIMIT {
                        response.truncated = true;
                        return false;
                    }
                    found
                        .entry(owner)
                        .or_default()
                        .push((path.to_owned(), s.clone()));
                    count += 1;
                }
            }
            true
        },
    )?;
    graph.ancestors(&root, |owner| {
        let Some(items) = found.remove(owner) else {
            return !target.is_type;
        };
        for (path, symbol) in items {
            response.push(&path, symbol);
        }
        false
    });
    Ok(response)
}

pub(super) fn implementations(docs: &Documents, source: &str, target: &Target) -> Result<Response> {
    let mut response = Response::default();
    let root = origin(docs, source, target);
    let graph = Hierarchy::read(docs, Kind::Implementation)?;
    let children = graph.descendants(&root);
    let needle = if target.is_type && matches!(docs.language, Language::Rust | Language::Swift) {
        ""
    } else if target.is_type {
        "\"bases\":["
    } else {
        &target.name
    };
    docs.visit(
        |_| true,
        needle,
        |path, file| {
            let interface = file.entries.iter().any(|d| {
                d.symbol.kind == "interface"
                    && qualified(docs.language, &file.package, &d.symbol.name) == root
            });
            for d in &file.entries {
                let s = &d.symbol;
                if !d.concrete || d.hidden || !s.valid() {
                    continue;
                }
                let matches = if target.is_type {
                    is_type(s)
                        && children
                            .contains(qualified(docs.language, &file.package, &s.name).as_str())
                } else if s.kind == "method" && s.name == target.name {
                    let owner = qualified(docs.language, &file.package, &s.owner);
                    (children.contains(owner.as_str()) || !interface && owner == root)
                        && method(docs.language, target, d, |base, child| {
                            graph.java_params(&owner, &root, child, base)
                        })
                } else {
                    false
                };
                if matches {
                    response.push(path, s.clone());
                    if response.truncated {
                        return false;
                    }
                }
            }
            true
        },
    )?;
    if docs.language == Language::Java && !response.truncated {
        functional::implementations(docs, &graph, &root, &children, target, &mut response)?;
    }
    Ok(response)
}
