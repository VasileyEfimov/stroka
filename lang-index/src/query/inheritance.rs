//! Строим только связи extends/implements. Объявления методов из снимка
//! читаем вторым проходом по имени, без хранения целых классов в памяти.
use super::Documents;
use crate::{
    Result,
    matching::same_types,
    model::{Language, Response},
    syntax::Target,
};
use std::collections::{HashMap, HashSet};

fn descendants(edges: &HashMap<String, Vec<String>>, root: &str) -> HashSet<String> {
    let mut pending = vec![root];
    let mut result = HashSet::new();
    while let Some(current) = pending.pop() {
        if let Some(children) = edges.get(current) {
            for child in children {
                if result.insert(child.clone()) {
                    pending.push(child);
                }
            }
        }
    }
    result.remove(root);
    result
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

pub(super) fn implementations(docs: &Documents, source: &str, target: &Target) -> Result<Response> {
    let mut response = Response::default();
    let name = if target.is_type {
        &target.name
    } else {
        &target.owner
    };
    let java = docs.language == Language::Java;
    // Только Java записывает полные имена баз с пакетами.
    let qualified = |package: &str, name: &str| {
        if java && !package.is_empty() {
            format!("{package}.{name}")
        } else {
            name.to_string()
        }
    };
    let root = if !java || target.module.is_empty() {
        qualified(&docs.buffers[source].package, name)
    } else {
        target.module.replace('/', ".")
    };
    let mut edges = HashMap::<String, Vec<String>>::new();
    docs.visit(
        |_| true,
        "\"bases\":[",
        |_, file| {
            for ty in &file.entries {
                for base in &ty.bases {
                    edges
                        .entry(base.clone())
                        .or_default()
                        .push(qualified(&file.package, &ty.symbol.name));
                }
            }
            true
        },
    )?;
    let children = descendants(&edges, &root);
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
            let interface = file
                .entries
                .iter()
                .any(|d| d.symbol.kind == "interface" && d.symbol.name == *name);
            for d in &file.entries {
                let symbol = &d.symbol;
                if !d.concrete || !symbol.valid() {
                    continue;
                }
                let matches = if target.is_type {
                    matches!(
                        symbol.kind.as_str(),
                        "class" | "enum" | "record" | "struct" | "type"
                    ) && children.contains(&qualified(&file.package, &symbol.name))
                } else if symbol.kind == "method" && symbol.name == target.name {
                    let owner = qualified(&file.package, &symbol.owner);
                    (children.contains(&owner) || !interface && owner == root)
                        && match (&target.params, &d.params) {
                            (None, _) => true,
                            (Some(expected), Some(actual)) if java => same_types(expected, actual),
                            (Some(expected), Some(actual)) => {
                                expected.len() == actual.len()
                                    || matches!(
                                        docs.language,
                                        Language::JavaScript | Language::Python | Language::Ruby
                                    )
                            }
                            (_, None) => !java,
                        }
                        && (!java || compatible_return(&target.returns, &d.returns))
                } else {
                    false
                };
                if matches {
                    response.push(path, symbol.clone());
                    if response.truncated {
                        return false;
                    }
                }
            }
            true
        },
    )?;
    Ok(response)
}
