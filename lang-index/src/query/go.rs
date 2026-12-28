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
