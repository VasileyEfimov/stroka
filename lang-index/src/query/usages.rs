use crate::{
    Result, cache,
    matching::Matches,
    model::{Declaration, FileSymbols, Kind, Language, Request, Response, normalize},
    syntax::{Analyzer, Target},
};
use cap_std::fs::Dir;
use std::collections::BTreeMap;

struct Candidate {
    path: String,
    package: String,
    declaration: Declaration,
}

// Оставляем только одноимённые объявления. Без полного списка выбор
// перегрузки или получателя был бы недостоверным, даже для первых 200 мест.
fn candidates(result: &mut Vec<Candidate>, path: &str, file: FileSymbols, name: &str) -> bool {
    for d in file.entries {
        if d.symbol.name == name
            && matches!(d.symbol.kind.as_str(), "method" | "function")
            && d.symbol.valid()
        {
            if result.len() >= 4096 {
                return false;
            }
            result.push(Candidate {
                path: path.into(),
                package: file.package.clone(),
                declaration: d,
            });
        }
    }
    true
}

fn resolve(candidates: &[Candidate], path: &str, target: Target) -> Option<usize> {
    let lang = Language::from_path(path)?;
    if let Some(start) = target.declaration
        && !matches!(lang, Language::C | Language::Cpp)
    {
        return candidates
            .iter()
            .position(|c| c.path == path && c.declaration.symbol.start == start);
    }
    let owner = target.owner.clone();
    let has_module = !target.module.is_empty();
    let unknown_receiver = target.member && owner.is_empty() && !has_module;
    let free = owner.is_empty() && !target.member;
    let lookup = Matches::new(Kind::Definition, Some(lang), path, "", target);
    let mut best = None;
    let mut selected = None;
    let mut receiver = None;
    for (i, candidate) in candidates.iter().enumerate() {
        let d = &candidate.declaration;
        // При явном несовпадении получателя не используем запасной переход
        // только по имени. У динамического получателя не угадываем между
        // разными классами на основании соседства файлов.
        if !owner.is_empty() && owner != d.symbol.owner
            || free && !d.symbol.owner.is_empty()
            || unknown_receiver && d.symbol.owner.is_empty()
        {
            continue;
        }
        if unknown_receiver {
            if receiver.is_some_and(|prev| prev != &d.symbol.owner) {
                return None;
            }
            receiver = Some(&d.symbol.owner);
        }
        let module = has_module && lookup.matches_module(&candidate.path, &candidate.package);
        if has_module && !module {
            continue;
        }
        let Some(score) = lookup.rank(d, &candidate.path, module) else {
            continue;
        };
        if best == Some(score) {
            selected = None;
        } else if best.is_none_or(|b| b < score) {
            selected = Some(i);
            best = Some(score);
        }
    }
    selected
}

pub(super) fn find(root: &Dir, req: Request) -> Result<Response> {
    let language = Language::from_path(&req.path).ok_or("язык не поддерживается")?;
    let mut analyzer = Analyzer::default();
    let text = normalize(req.text);
    let (active, target) = analyzer.parse(&req.path, &text, Some(req.offset))?;
    let Some(target) = target.filter(|t| t.callable) else {
        return Ok(Response::default());
    };
    let name = target.name.clone();
    let mut buffers = BTreeMap::from([(req.path.clone(), text)]);
    let mut definitions = Vec::new();
    let limit = "слишком много одноимённых объявлений для поиска использований";
    if !candidates(&mut definitions, &req.path, active, &name) {
        return Err(limit.into());
    }
    for overlay in req.overlays.unwrap_or_default() {
        if Language::from_path(&overlay.path).is_some_and(|l| language.related(l))
            && !buffers.contains_key(&overlay.path)
        {
            // Даже пустой черновик должен закрыть устаревшие данные с диска.
            let text = normalize(overlay.text);
            if text.contains(&name) {
                let (file, _) = analyzer.parse(&overlay.path, &text, None)?;
                if !candidates(&mut definitions, &overlay.path, file, &name) {
                    return Err(limit.into());
                }
            }
            buffers.insert(overlay.path, text);
        }
    }
    let include = |path: &str| !buffers.contains_key(path);
    let mut complete = true;
    cache::visit(
        root,
        Some(language),
        include,
        |row| row.contains(&name),
        |path, file| {
            complete = candidates(&mut definitions, &path, file, &name);
            complete
        },
    )?;
    if !complete {
        return Err(limit.into());
    }
    let mut response = Response::default();
    let Some(selected) = resolve(&definitions, &req.path, target) else {
        return Ok(response);
    };
    // При неполной странице интерфейс передаёт фильтр следующего поиска.
    // Отбираем до ограничения выдачи, чтобы были доступны и поздние вызовы.
    let owner = &definitions[selected].declaration.symbol.owner;
    let filter = req.query.trim().to_lowercase();
    let by_owner = filter.is_empty() || owner.to_lowercase().contains(&filter);
    let mut scan = |path: &str, text: &str| -> Result<bool> {
        let by_file = by_owner || path.to_lowercase().contains(&filter);
        analyzer.usages(path, text, &name, |site, mut symbol| {
            if (by_file
                || symbol.name.to_lowercase().contains(&filter)
                || symbol.signature.to_lowercase().contains(&filter))
                && resolve(&definitions, path, site) == Some(selected)
            {
                symbol.owner = owner.clone();
                response.push(path, symbol);
            }
            !response.truncated
        })?;
        Ok(!response.truncated)
    };
    for (path, text) in &buffers {
        if text.contains(&name) && !scan(path, text)? {
            return Ok(response);
        }
    }
    cache::sources(root, language, &name, include, scan)?;
    Ok(response)
}
