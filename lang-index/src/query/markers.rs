//! Кнопки строим по тексту вкладки. Запрос к индексу выполняется только
//! при переходе. Один маркер может давать два независимых направления.
use super::go;
use crate::model::{FileSymbols, Language};
use std::collections::{HashMap, HashSet};

#[derive(Default)]
struct Type<'a> {
    contract: bool,
    bases: Vec<&'a str>,
    methods: HashSet<&'a str>,
}

fn inherited(types: &HashMap<&str, Type<'_>>, owner: &str, name: &str) -> bool {
    let Some(ty) = types.get(owner) else {
        return false;
    };
    if ty.bases.is_empty() {
        return false;
    }
    let mut pending = ty.bases.clone();
    let mut seen = HashSet::new();
    while let Some(base) = pending.pop() {
        // Внешний тип, как и длинную цепочку, проверяем при щелчке.
        let Some(parent) = types.get(base) else {
            return true;
        };
        if parent.methods.contains(name) || seen.len() >= 64 {
            return true;
        }
        if seen.insert(base) {
            pending.extend(&parent.bases);
        }
    }
    false
}

pub(super) fn select(file: &mut FileSymbols, lang: Language) {
    let go_parents = if lang == Language::Go {
        go::local_parents(file)
    } else {
        HashSet::new()
    };
    let mut types = HashMap::<&str, Type>::new();
    for d in &file.entries {
        let s = &d.symbol;
        if s.kind == "method" {
            if !d.hidden {
                types.entry(&s.owner).or_default().methods.insert(&s.name);
            }
        } else if s.kind != "lambda" {
            let ty = types.entry(&s.name).or_default();
            ty.contract |= s.kind == "interface";
            ty.bases.extend(d.bases.iter().map(|base| {
                base.strip_prefix(&file.package)
                    .and_then(|b| b.strip_prefix('.'))
                    .unwrap_or(base)
            }));
        }
    }

    let directions: Vec<_> = file
        .entries
        .iter()
        .map(|d| {
            let s = &d.symbol;
            if d.hidden {
                return "";
            }
            let (up, down) = match s.kind.as_str() {
                "lambda" => (true, false),
                "method" => {
                    let contract = types.get(s.owner.as_str()).is_some_and(|ty| ty.contract);
                    let up = if lang == Language::Go {
                        go_parents.contains(&s.start)
                    } else {
                        s.direction == "up" || inherited(&types, &s.owner, &s.name)
                    };
                    (up, contract || !d.concrete && lang != Language::Cpp)
                }
                _ => {
                    let up = if lang == Language::Go {
                        go_parents.contains(&s.start)
                    } else {
                        !d.bases.is_empty()
                    };
                    (
                        up,
                        s.kind == "interface"
                            || matches!(s.kind.as_str(), "class" | "record") && !d.concrete,
                    )
                }
            };
            match (up, down) {
                (true, true) => "both",
                (true, false) => "up",
                (false, true) => "down",
                _ => "",
            }
        })
        .collect();
    for (d, direction) in file.entries.iter_mut().zip(directions) {
        d.symbol.direction = direction;
        // Отдельный блок impl/extension ведёт к контракту, но не является
        // ещё одним определением типа в структуре файла.
        if d.symbol.kind == "impl" {
            d.symbol.kind = "type".into();
        }
    }
    file.entries.retain(|d| !d.symbol.direction.is_empty());
}
