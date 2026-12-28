//! У реализации Go нет явного implements. Методы и сам тип могут находиться
//! в разных файлах. Проверяем набор методов по пакету и получателю. Затем
//! читаем объявления только в каталогах кандидатов, даже при поиске метода.
use super::Documents;
use crate::{
    Result,
    model::{Declaration, FileSymbols, Response},
    syntax::Target,
};
use std::collections::{HashMap, HashSet};

fn folder(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

#[derive(PartialEq)]
struct Signature {
    params: Vec<String>,
    results: Vec<String>,
}

impl Signature {
    fn matches(&self, d: &Declaration) -> bool {
        d.params.as_ref() == Some(&self.params) && self.results == d.returns
    }
}

#[derive(Default)]
struct Methods {
    required: HashMap<String, Signature>,
    found: HashMap<(String, String, String), HashSet<String>>,
}

impl Methods {
    fn identify(&mut self, docs: &Documents, source: &str, target: &Target) -> Result<bool> {
        let interface = if target.is_type {
            &target.name
        } else {
            &target.owner
        };
        let mut pending = vec![interface.clone()];
        let mut seen = HashSet::new();
        let package = |path: &str| {
            if target.module.is_empty() {
                folder(path) == folder(source)
            } else {
                !folder(path).is_empty() && target.module.ends_with(folder(path))
            }
        };
        while let Some(name) = pending.pop() {
            if !seen.insert(name.clone()) {
                continue;
            }
            if seen.len() > 64 {
                return Err("слишком много вложенных интерфейсов".into());
            }
            let mut found = false;
            docs.visit(package, &name, |_, file| {
                let Some(ty) = file
                    .entries
                    .iter()
                    .find(|d| d.symbol.kind == "interface" && d.symbol.name == name)
                else {
                    return true;
                };
                found = true;
                pending.extend(ty.bases.iter().cloned());
                for d in &file.entries {
                    if d.symbol.kind == "method"
                        && d.symbol.owner == name
                        && !d.concrete
                        && let Some(params) = &d.params
                    {
                        self.required.insert(
                            d.symbol.name.clone(),
                            Signature {
                                params: params.clone(),
                                results: d.returns.clone(),
                            },
                        );
                    }
                }
                false
            })?;
            if !found {
                // Не считаем совпадение части контракта реализацией.
                self.required.clear();
                return Ok(name != *interface);
            }
        }
        Ok(true)
    }

    fn observe(&mut self, path: &str, file: &FileSymbols) {
        for d in &file.entries {
            if d.concrete
                && d.symbol.kind == "method"
                && self
                    .required
                    .get(&d.symbol.name)
                    .is_some_and(|s| s.matches(d))
            {
                let key = (
                    folder(path).to_owned(),
                    file.package.clone(),
                    d.symbol.owner.clone(),
                );
                self.found
                    .entry(key)
                    .or_default()
                    .insert(d.symbol.name.clone());
            }
        }
    }

    fn collect(&self, path: &str, file: &FileSymbols, target: &Target, response: &mut Response) {
        for d in &file.entries {
            if !d.concrete || !d.symbol.valid() {
                continue;
            }
            let receiver = if target.is_type && matches!(d.symbol.kind.as_str(), "type" | "struct")
            {
                &d.symbol.name
            } else if !target.is_type
                && d.symbol.kind == "method"
                && d.symbol.name == target.name
                && self
                    .required
                    .get(&target.name)
                    .is_some_and(|s| s.matches(d))
            {
                &d.symbol.owner
            } else {
                continue;
            };
            let key = (
                folder(path).to_owned(),
                file.package.clone(),
                receiver.clone(),
            );
            if self.found.contains_key(&key) {
                response.push(path, d.symbol.clone());
                if response.truncated {
                    break;
                }
            }
        }
    }
}

pub(super) fn implementations(docs: &Documents, source: &str, target: &Target) -> Result<Response> {
    let mut methods = Methods::default();
    let mut response = Response::default();
    if !methods.identify(docs, source, target)? && !target.is_type {
        // Вызов у известного конкретного получателя, а не у интерфейса.
        docs.visit(
            |_| true,
            &target.name,
            |path, file| {
                for d in &file.entries {
                    if d.concrete
                        && d.symbol.kind == "method"
                        && d.symbol.owner == target.owner
                        && d.symbol.name == target.name
                        && d.symbol.valid()
                    {
                        response.push(path, d.symbol.clone());
                    }
                }
                !response.truncated
            },
        )?;
        return Ok(response);
    }
    if methods.required.is_empty() {
        return Ok(response);
    }
    let needle = if methods.required.len() == 1 {
        methods.required.keys().next().cloned().unwrap_or_default()
    } else {
        String::from("\"kind\":\"method\"")
    };
    docs.visit(
        |_| true,
        &needle,
        |path, file| {
            methods.observe(path, file);
            true
        },
    )?;
    methods
        .found
        .retain(|_, names| names.len() == methods.required.len());
    if methods.found.is_empty() {
        return Ok(response);
    }
    let candidates: HashSet<_> = methods
        .found
        .keys()
        .map(|(dir, _, _)| dir.as_str())
        .collect();
    let needle = if target.is_type { "" } else { &target.name };
    docs.visit(
        |path| candidates.contains(folder(path)),
        needle,
        |path, file| {
            methods.collect(path, file, target, &mut response);
            !response.truncated
        },
    )?;
    Ok(response)
}

// Методы, объявленные прямо в интерфейсе. Вложение других интерфейсов
// разрешаем отдельно, поскольку они могут находиться в соседних файлах.
struct Contract<'a> {
    ty: &'a Declaration,
    methods: Vec<&'a Declaration>,
}

fn contracts(file: &FileSymbols) -> HashMap<&str, Contract<'_>> {
    let mut result = HashMap::new();
    for d in &file.entries {
        if d.symbol.kind == "interface" {
            result.insert(
                d.symbol.name.as_str(),
                Contract {
                    ty: d,
                    methods: Vec::new(),
                },
            );
        } else if !d.concrete
            && d.symbol.kind == "method"
            && let Some(contract) = result.get_mut(d.symbol.owner.as_str())
        {
            contract.methods.push(d);
        }
    }
    result
}

// Ограничение как в прямом поиске. Неизвестный базовый интерфейс не даёт
// права предлагать реализацию, даже если собственные методы совпадают.
fn family<'a>(
    name: &'a str,
    bases: impl Fn(&str) -> Option<&'a [String]>,
) -> Option<HashSet<&'a str>> {
    let mut pending = vec![name];
    let mut seen = HashSet::new();
    while let Some(next) = pending.pop() {
        if seen.insert(next) {
            if seen.len() > 64 {
                return None;
            }
            pending.extend(bases(next)?.iter().map(String::as_str));
        }
    }
    Some(seen)
}

fn signature(d: &Declaration) -> Option<(&str, &[String], &[String])> {
    Some((&d.symbol.name, d.params.as_deref()?, &d.returns))
}

pub(super) fn local_parents(file: &FileSymbols) -> HashSet<usize> {
    let mut up = HashSet::new();
    let mut types = HashMap::new();
    let mut methods = HashMap::new();
    for d in &file.entries {
        let s = &d.symbol;
        if matches!(s.kind.as_str(), "struct" | "type") {
            types.insert(s.name.as_str(), s.start);
            if s.direction == "up" {
                up.insert(s.start);
            }
        } else if d.concrete
            && s.kind == "method"
            && let Some(key) = signature(d)
        {
            methods
                .entry(key)
                .or_insert_with(HashMap::new)
                .insert(s.owner.as_str(), s.start);
        }
    }
    if methods.is_empty() {
        return up;
    }
    let contracts = contracts(file);
    let mut seen = HashSet::new();
    for (name, contract) in &contracts {
        let Some(family) = family(name, |n| Some(&contracts.get(n)?.ty.bases)) else {
            continue;
        };
        let Some(required) = family
            .iter()
            .flat_map(|key| &contracts[key].methods)
            .map(|d| signature(d))
            .collect::<Option<Vec<_>>>()
        else {
            continue;
        };
        // Одинаковые простые контракты (например, Close()) проверяем один
        // раз. Вложенные наборы не запоминаем, общая база бывает большой.
        if contract.ty.bases.is_empty() && !seen.insert(required.clone()) {
            continue;
        }
        let Some(mut groups) = required
            .iter()
            .map(|key| methods.get(key))
            .collect::<Option<Vec<_>>>()
        else {
            continue;
        };
        // Ищем пересечение по получателю, начиная с самой редкой сигнатуры.
        groups.sort_unstable_by_key(|group| group.len());
        let Some((first, rest)) = groups.split_first() else {
            continue;
        };
        for (&receiver, &start) in *first {
            if rest.iter().all(|group| group.contains_key(receiver)) {
                up.insert(start);
                up.extend(types.get(receiver));
                up.extend(rest.iter().map(|group| group[receiver]));
            }
        }
    }
    up
}

pub(super) fn parents(docs: &Documents, source: &str, target: &Target) -> Result<Response> {
    let mut response = Response::default();
    let receiver = if target.is_type {
        &target.name
    } else {
        &target.owner
    };
    let package = &docs.buffers[source].package;
    let mut methods = HashMap::new();
    docs.visit(
        |path| folder(path) == folder(source),
        receiver,
        |_, file| {
            if file.package == *package {
                for d in &file.entries {
                    if d.concrete
                        && d.symbol.kind == "method"
                        && d.symbol.owner == *receiver
                        && let Some(params) = &d.params
                    {
                        methods.insert(
                            d.symbol.name.clone(),
                            Signature {
                                params: params.clone(),
                                results: d.returns.clone(),
                            },
                        );
                    }
                }
            }
            true
        },
    )?;
    if methods.is_empty() || !target.is_type && !methods.contains_key(&target.name) {
        return Ok(response);
    }

    // В памяти остаются только связи совместимых интерфейсов. Учитываем
    // пакет и каталог отдельно, в том числе для неэкспортируемых методов.
    let mut compatible = HashMap::new();
    let needle = "\"kind\":\"interface\"";
    docs.visit(
        |_| true,
        needle,
        |path, file| {
            let local = folder(path) == folder(source) && file.package == *package;
            for (name, c) in contracts(file) {
                if c.methods.iter().all(|m| {
                    let key = &m.symbol.name;
                    (local || key.starts_with(char::is_uppercase))
                        && methods.get(key).is_some_and(|s| s.matches(m))
                }) {
                    compatible
                        .entry((folder(path).to_owned(), file.package.clone()))
                        .or_insert_with(HashMap::new)
                        .insert(name.to_owned(), (c.ty.bases.clone(), !c.methods.is_empty()));
                }
            }
            true
        },
    )?;
    if compatible.is_empty() {
        return Ok(response);
    }
    docs.visit(
        |_| true,
        if target.is_type { needle } else { &target.name },
        |path, file| {
            let Some(group) = compatible.get(&(folder(path).to_owned(), file.package.clone()))
            else {
                return true;
            };
            for d in &file.entries {
                let s = &d.symbol;
                let name = if target.is_type && s.kind == "interface" {
                    &s.name
                } else if !target.is_type
                    && !d.concrete
                    && s.kind == "method"
                    && s.name == target.name
                {
                    &s.owner
                } else {
                    continue;
                };
                if s.valid()
                    && let Some(family) = family(name, |n| Some(&group.get(n)?.0))
                    && family.iter().any(|key| group[*key].1)
                {
                    response.push(path, s.clone());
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
