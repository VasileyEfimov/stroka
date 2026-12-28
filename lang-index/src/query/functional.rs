//! В Java лямбда реализует единственный абстрактный метод целевого
//! интерфейса. Одного совпадения имени или числа параметров недостаточно.
use super::{Documents, inheritance::Hierarchy};
use crate::{
    Result,
    model::{Kind, Response, Symbol},
    syntax::Target,
};
use std::collections::{HashMap, HashSet};

struct Method {
    path: String,
    symbol: Symbol,
    params: Vec<String>,
    abstract_method: bool,
}

type Contracts = HashMap<String, Vec<Method>>;

fn qualify(package: &str, name: &str) -> String {
    if package.is_empty() {
        name.into()
    } else {
        format!("{package}.{name}")
    }
}

// Публичные методы Object не входят в контракт функционального интерфейса.
fn object_method(name: &str, params: &[String]) -> bool {
    match name {
        "toString" | "hashCode" => params.is_empty(),
        "equals" => params == ["Object"],
        _ => false,
    }
}

fn contracts(docs: &Documents, graph: &Hierarchy, types: &HashSet<String>) -> Result<Contracts> {
    let mut needed = HashSet::new();
    for ty in types {
        needed.insert(ty.as_str());
        graph.ancestors(ty, |name| needed.insert(name));
    }
    let mut contracts = Contracts::new();
    docs.visit(
        |_| true,
        "\"kind\":\"interface\"",
        |path, file| {
            let mut owners = HashSet::new();
            for d in &file.entries {
                if d.symbol.kind == "interface" {
                    let ty = qualify(&file.package, &d.symbol.name);
                    if needed.contains(ty.as_str()) {
                        contracts.entry(ty).or_default();
                        owners.insert(&d.symbol.name);
                    }
                }
            }
            for d in &file.entries {
                let s = &d.symbol;
                if d.hidden || s.kind != "method" || !owners.contains(&s.owner) || !s.valid() {
                    continue;
                }
                let Some(params) = &d.params else { continue };
                if object_method(&s.name, params) {
                    continue;
                }
                if let Some(methods) = contracts.get_mut(&qualify(&file.package, &s.owner)) {
                    methods.push(Method {
                        path: path.to_string(),
                        symbol: s.clone(),
                        params: params.clone(),
                        abstract_method: !d.concrete,
                    });
                }
            }
            true
        },
    )?;
    Ok(contracts)
}

fn single_method<'a>(contracts: &'a Contracts, graph: &Hierarchy, ty: &str) -> Option<&'a Method> {
    let mut seen = HashSet::new();
    let mut result = None;
    // Сначала ближние объявления. Метод по умолчанию перекрывает
    // одноимённый унаследованный абстрактный метод с такой же сигнатурой.
    let mut include = |owner: &str| {
        for method in contracts.get(owner)? {
            if seen.insert((&method.symbol.name, &method.params))
                && method.abstract_method
                && result.replace(method).is_some()
            {
                return None;
            }
        }
        Some(())
    };
    include(ty)?;
    let mut complete = true;
    graph.ancestors(ty, |base| {
        complete = complete && include(base).is_some();
        complete
    });
    if complete { result } else { None }
}

pub(super) fn parent(docs: &Documents, target: &Target) -> Result<Response> {
    let mut response = Response::default();
    let graph = Hierarchy::read(docs, Kind::Parent)?;
    let contracts = contracts(docs, &graph, &HashSet::from([target.owner.clone()]))?;
    if let Some(method) = single_method(&contracts, &graph, &target.owner)
        && target
            .params
            .as_ref()
            .is_some_and(|p| p.len() == method.params.len())
    {
        response.push(&method.path, method.symbol.clone());
    }
    Ok(response)
}

pub(super) fn implementations(
    docs: &Documents,
    graph: &Hierarchy,
    root: &str,
    children: &HashSet<&str>,
    target: &Target,
    response: &mut Response,
) -> Result<()> {
    // Не загружаем объявления всех интерфейсов проекта. Сначала отбираем
    // только типы, встречающиеся у подходящих лямбд в снимке и черновиках.
    const NEEDLE: &str = "\"kind\":\"lambda\"";
    let types: HashSet<_> = graph
        .lambda_types
        .iter()
        .filter(|ty| ty.as_str() == root || children.contains(ty.as_str()))
        .cloned()
        .collect();
    if types.is_empty() {
        return Ok(());
    }
    let contracts = contracts(docs, graph, &types)?;
    let mut eligible = HashMap::new();
    for owner in &types {
        if let Some(method) = single_method(&contracts, graph, owner)
            && (target.is_type
                || (method.symbol.name == target.name
                    && target
                        .params
                        .as_ref()
                        .is_none_or(|params| *params == method.params)))
        {
            eligible.insert(owner, method.params.len());
        }
    }
    if eligible.is_empty() {
        return Ok(());
    }
    docs.visit(
        |_| true,
        NEEDLE,
        |path, file| {
            for d in &file.entries {
                let s = &d.symbol;
                if s.kind == "lambda"
                    && s.valid()
                    && let Some(n) = eligible.get(&s.owner)
                    && d.params.as_ref().is_some_and(|p| p.len() == *n)
                {
                    response.push(path, s.clone());
                    if response.truncated {
                        return false;
                    }
                }
            }
            true
        },
    )
}
