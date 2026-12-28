use crate::{
    model::{Declaration, FileSymbols, Kind, Language, Response},
    syntax::Target,
};

pub(crate) struct Matches<'a> {
    kind: Kind,
    lang: Option<Language>,
    source: &'a str,
    query: String,
    target: Target,
    response: Response,
    best: u32,
}

fn is_type(kind: &str) -> bool {
    matches!(
        kind,
        "type" | "interface" | "class" | "record" | "enum" | "struct"
    )
}

impl<'a> Matches<'a> {
    pub(crate) fn new(
        kind: Kind,
        lang: Option<Language>,
        source: &'a str,
        query: &str,
        target: Target,
    ) -> Self {
        Self {
            kind,
            lang,
            source,
            query: query.trim().to_lowercase(),
            target,
            response: Response::default(),
            best: 0,
        }
    }

    pub(crate) fn finish(self) -> Response {
        self.response
    }
    pub(crate) fn wants_more(&self) -> bool {
        self.kind == Kind::Definition || !self.response.truncated
    }
    pub(crate) fn needle(&self) -> String {
        // Поиск до разбора строки JSON должен учитывать экранированные имена.
        let name = if self.kind == Kind::Search {
            &self.query
        } else {
            &self.target.name
        };
        if name.contains(['"', '\\']) || name.contains(char::is_control) {
            return String::new();
        }
        if self.lang == Some(Language::Sql) {
            name.to_lowercase()
        } else {
            name.clone()
        }
    }

    pub(crate) fn scan(&mut self, path: &str, symbols: FileSymbols) {
        if self.kind != Kind::Search
            && !Language::from_path(path)
                .zip(self.lang)
                .is_some_and(|(a, b)| a.related(b))
        {
            return;
        }
        let module = !self.target.module.is_empty() && self.matches_module(path, &symbols.package);
        for d in symbols.entries {
            // Безымянные лямбды видны в структуре файла, где есть
            // сигнатура и строка. Общий поиск имён оставляем для объявлений.
            let lambda = d.symbol.kind == "lambda";
            if d.symbol.kind == "impl" || lambda && self.kind != Kind::Outline || !d.symbol.valid()
            {
                continue;
            }
            if self.kind == Kind::Definition {
                let Some(score) = self.rank(&d, path, module) else {
                    continue;
                };
                if score < self.best {
                    continue;
                }
                if score > self.best {
                    self.response.items.clear();
                    self.response.truncated = false;
                    self.best = score;
                }
            } else if self.kind == Kind::Implementation {
                if !self.is_implementation(&d) {
                    continue;
                }
            } else if !self.query.is_empty()
                && !d.symbol.name.to_lowercase().contains(&self.query)
                && !(lambda && d.symbol.signature.to_lowercase().contains(&self.query))
            {
                continue;
            }
            self.response.push(path, d.symbol);
            if !self.wants_more() {
                break;
            }
        }
    }

    pub(crate) fn matches_module(&self, path: &str, package: &str) -> bool {
        let stem = path.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(path);
        let parent = path.rsplit_once('/').map(|(dir, _)| dir).unwrap_or("");
        let module = &self.target.module;
        match self.lang {
            Some(Language::Go) => {
                (!parent.is_empty() && module.ends_with(parent))
                    || (!package.is_empty() && module.rsplit('/').next() == Some(package))
            }
            Some(Language::Java) => {
                stem.ends_with(module)
                    || !package.is_empty()
                        && module
                            .rsplit_once('/')
                            .is_some_and(|(prefix, _)| prefix == package.replace('.', "/"))
            }
            Some(Language::Python) => {
                stem == module
                    || stem
                        .strip_suffix(module)
                        .is_some_and(|prefix| prefix.ends_with('/'))
            }
            Some(Language::JavaScript | Language::TypeScript | Language::Tsx) => {
                let mut segments: Vec<_> = self.source.split('/').collect();
                segments.pop();
                for part in module.split('/') {
                    match part {
                        "." => (),
                        ".." => {
                            segments.pop();
                        }
                        name => segments.push(name),
                    }
                }
                let normalized = segments.join("/");
                normalized == path
                    || normalized == stem
                    || stem.strip_suffix("/index") == Some(&normalized)
            }
            _ => false,
        }
    }

    pub(crate) fn rank(&self, d: &Declaration, path: &str, module: bool) -> Option<u32> {
        if d.symbol.name != self.target.name
            && !(self.lang == Some(Language::Sql)
                && d.symbol.name.eq_ignore_ascii_case(&self.target.name))
        {
            return None;
        }
        let mut rank = match self.target.web_kind {
            "id" if d.symbol.kind == "id" => 50,
            "id" if d.symbol.kind == "selector" => 10,
            "" => 0,
            kind if kind == d.symbol.kind => 10,
            _ => return None,
        };
        if d.concrete && matches!(self.lang, Some(Language::C | Language::Cpp)) {
            rank += 8
        }
        if !self.target.owner.is_empty() && d.symbol.owner == self.target.owner {
            rank += 1000;
        }
        if module {
            rank += 500;
        }
        if self.target.is_type && is_type(&d.symbol.kind) {
            rank += 100;
        }
        if let (Some(expected), Some(actual)) = (&self.target.params, &d.params) {
            rank += 20;
            if actual.len() == expected.len() {
                rank += 50;
                if same_types(expected, actual) {
                    rank += 50;
                }
            }
        }
        if self.target.owner.is_empty() && d.symbol.owner.is_empty() {
            rank += 4;
        }
        if self.source == path {
            rank += 2;
        }
        if self.source.rsplit_once('/').map(|p| p.0) == path.rsplit_once('/').map(|p| p.0) {
            rank += 1;
        }
        Some(rank)
    }

    // Типы и методы с известным владельцем обрабатывает запрос по графу.
    // Здесь остаются свободные функции и вызовы с неизвестным получателем.
    fn is_implementation(&self, d: &Declaration) -> bool {
        d.concrete
            && self.target.name == d.symbol.name
            && matches!(d.symbol.kind.as_str(), "function" | "method")
            && match (&self.target.params, &d.params) {
                (Some(expected), Some(actual))
                    if !matches!(
                        self.lang,
                        Some(Language::JavaScript | Language::Python | Language::Ruby)
                    ) =>
                {
                    same_types(expected, actual)
                }
                _ => true,
            }
    }
}

pub(crate) fn same_types(expected: &[String], actual: &[String]) -> bool {
    expected.len() == actual.len()
        && expected
            .iter()
            .zip(actual)
            .all(|(a, b)| a.is_empty() || b.is_empty() || a == b)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{LIMIT, Symbol};

    #[test]
    fn stronger_definition_replaces_truncated_results() {
        let target = Target {
            name: "save".into(),
            owner: "Orders".into(),
            ..Default::default()
        };
        let mut result = Matches::new(
            Kind::Definition,
            Some(Language::Java),
            "Other.java",
            "",
            target,
        );
        let declaration = |owner: &str| Declaration {
            symbol: Symbol {
                name: "save".into(),
                owner: owner.into(),
                line: 1,
                end: 4,
                ..Default::default()
            },
            ..Default::default()
        };
        result.scan(
            "Other.java",
            FileSymbols {
                entries: (0..=LIMIT).map(|_| declaration("Other")).collect(),
                ..Default::default()
            },
        );
        assert!(result.wants_more());
        result.scan(
            "Orders.java",
            FileSymbols {
                entries: vec![declaration("Orders")],
                ..Default::default()
            },
        );
        let response = result.finish();
        assert!(!response.truncated);
        assert_eq!(response.items.len(), 1);
        assert_eq!(response.items[0].path, "Orders.java");
    }
}
