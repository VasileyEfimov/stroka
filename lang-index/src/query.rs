mod functional;
mod go;
mod inheritance;
mod markers;
mod usages;

use crate::{
    Result, cache,
    matching::Matches,
    model::{FileSymbols, Hit, Kind, Language, MAX_FILE, Request, Response, normalize, safe_path},
    syntax::Analyzer,
};
use cap_std::fs::Dir;
use std::collections::{BTreeMap, HashSet};

// Для методов из разных файлов нужны несколько проходов. Храним только
// объявления открытых буферов, остальные читаем по одному из снимка.
struct Documents<'a> {
    root: &'a Dir,
    language: Language,
    buffers: BTreeMap<String, FileSymbols>,
}

impl Documents<'_> {
    fn visit(
        &self,
        include: impl Fn(&str) -> bool,
        needle: &str,
        visitor: impl FnMut(&str, &FileSymbols) -> bool,
    ) -> Result<()> {
        self.visit_matching(include, |row| row.contains(needle), visitor)
    }

    fn visit_matching(
        &self,
        include: impl Fn(&str) -> bool,
        accept_row: impl Fn(&str) -> bool,
        mut visitor: impl FnMut(&str, &FileSymbols) -> bool,
    ) -> Result<()> {
        for (path, file) in &self.buffers {
            if include(path) && !visitor(path, file) {
                return Ok(());
            }
        }
        cache::visit(
            self.root,
            Some(self.language),
            |path| {
                Language::from_path(path).is_some_and(|l| self.language.related(l))
                    && !self.buffers.contains_key(path)
                    && include(path)
            },
            accept_row,
            |path, file| visitor(&path, &file),
        )
    }
}

fn check(req: &Request) -> Result<()> {
    if req.path.is_empty() && req.kind != Kind::Search
        || !req.path.is_empty() && !safe_path(&req.path)
    {
        return Err("недопустимый путь документа".into());
    }
    let overlay = req.overlays.as_deref().unwrap_or_default();
    if req.text.len() > MAX_FILE
        || req.query.len() > 4096
        || overlay.len() > 512
        || overlay.iter().map(|b| b.text.len()).sum::<usize>() > MAX_FILE
    {
        return Err("превышен размер запроса навигации".into());
    }
    if overlay.iter().any(|b| !safe_path(&b.path)) {
        return Err("недопустимый путь открытого документа".into());
    }
    Ok(())
}

// Для значков нужны позиции в текущем буфере, даже когда индекс ещё не готов.
// Повторяющийся длинный путь не должен переполнить транспорт Go.
fn interfaces(req: Request) -> Result<Response> {
    let language = Language::from_path(&req.path).ok_or("язык не поддерживается")?;
    let (mut symbols, truncated) =
        Analyzer::default().interfaces(&req.path, &normalize(req.text))?;
    markers::select(&mut symbols, language);
    let mut result = Response {
        truncated,
        ..Default::default()
    };
    let mut bytes = 64;
    let mut scratch = Vec::new();
    for d in symbols.entries {
        if !d.symbol.valid() {
            result.truncated = true;
            continue;
        }
        let item = Hit {
            path: req.path.clone(),
            symbol: d.symbol,
        };
        scratch.clear();
        serde_json::to_writer(&mut scratch, &item)?;
        bytes += scratch.len() + 1;
        if bytes > MAX_FILE {
            result.truncated = true;
            break;
        }
        result.items.push(item);
    }
    Ok(result)
}

pub(crate) fn run(root: &Dir, req: Request) -> Result<Response> {
    check(&req)?;
    if req.kind == Kind::Interfaces {
        return interfaces(req);
    }
    if req.kind == Kind::Usages {
        return usages::find(root, req);
    }
    let mut analyzer = Analyzer::default();
    let mut overlays = HashSet::new();
    let lang = Language::from_path(&req.path);
    let at_cursor = matches!(
        req.kind,
        Kind::Definition | Kind::Implementation | Kind::Parent
    );
    let (active, target) = if lang.is_some() {
        overlays.insert(req.path.clone());
        analyzer.parse(
            &req.path,
            &normalize(req.text),
            at_cursor.then_some(req.offset),
        )?
    } else if req.kind == Kind::Search {
        Default::default()
    } else {
        return Err("язык не поддерживается".into());
    };
    if at_cursor && target.is_none() {
        return Ok(Response::default());
    }
    let target = target.unwrap_or_default();
    if let Some(language) = lang
        && (req.kind == Kind::Parent
            || req.kind == Kind::Implementation && (target.is_type || !target.owner.is_empty())
            || req.kind == Kind::Definition && target.name == "->" && language == Language::Java)
    {
        let mut buffers = BTreeMap::from([(req.path.clone(), active)]);
        for overlay in req.overlays.unwrap_or_default() {
            if Language::from_path(&overlay.path).is_some_and(|l| language.related(l))
                && !buffers.contains_key(&overlay.path)
            {
                let (symbols, _) = analyzer.parse(&overlay.path, &normalize(overlay.text), None)?;
                buffers.insert(overlay.path, symbols);
            }
        }
        let documents = Documents {
            root,
            language,
            buffers,
        };
        let parent = req.kind != Kind::Implementation;
        return match (language, parent) {
            (Language::Go, true) => go::parents(&documents, &req.path, &target),
            (Language::Go, false) => go::implementations(&documents, &req.path, &target),
            (Language::Java, true) if target.name == "->" => {
                functional::parent(&documents, &target)
            }
            (_, true) => inheritance::parents(&documents, &req.path, &target),
            (_, false) => inheritance::implementations(&documents, &req.path, &target),
        };
    }
    let mut matches = Matches::new(req.kind, lang, &req.path, &req.query, target);
    matches.scan(&req.path, active);
    if req.kind == Kind::Outline || !matches.wants_more() {
        return Ok(matches.finish());
    }
    for overlay in req.overlays.unwrap_or_default() {
        let language = Language::from_path(&overlay.path);
        if language.is_some()
            && (req.kind == Kind::Search || lang.zip(language).is_some_and(|(a, b)| a.related(b)))
            && overlays.insert(overlay.path.clone())
        {
            let (symbols, _) = analyzer.parse(&overlay.path, &normalize(overlay.text), None)?;
            matches.scan(&overlay.path, symbols);
            if !matches.wants_more() {
                return Ok(matches.finish());
            }
        }
    }
    // Кандидаты, которые не содержат имя даже в байтах сохранённой записи,
    // не требуют разбора JSON. У интерфейсов Go нет явного списка реализаций.
    let search = req.kind == Kind::Search;
    let needle = matches.needle();
    let include = |path: &str| !overlays.contains(path);
    cache::visit(
        root,
        if search { None } else { lang },
        include,
        |row| {
            row.contains(&needle)
                || (search || lang == Some(Language::Sql)) && row.to_lowercase().contains(&needle)
        },
        |path, symbols| {
            matches.scan(&path, symbols);
            matches.wants_more()
        },
    )?;
    Ok(matches.finish())
}
