use crate::{
    model::{Declaration, FileSymbols, Kind, Language, Response},
    syntax::Target,
};
use std::collections::HashSet;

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
        if self.kind == Kind::Search {
            self.query.clone()
        } else {
            self.target.name.clone()
        }
    }

    pub(crate) fn scan(&mut self, path: &str, symbols: FileSymbols) {
        if self.kind != Kind::Search && Language::from_path(path) != self.lang {
            return;
        }
        let implementations = self.implementations(&symbols);
        let module = !self.target.module.is_empty() && self.matches_module(path, &symbols.package);
        for d in symbols.entries {
            if !d.symbol.valid() {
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
                if !self.is_implementation(&d, &implementations) {
                    continue;
                }
            } else if !self.query.is_empty() && !d.symbol.name.to_lowercase().contains(&self.query)
            {
                continue;
            }
            self.response.push(path, d.symbol);
            if !self.wants_more() {
                break;
            }
        }
    }

    fn matches_module(&self, path: &str, package: &str) -> bool {
        let stem = path.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(path);
        let parent = path.rsplit_once('/').map(|(dir, _)| dir).unwrap_or("");
        let module = &self.target.module;
        match self.lang {
            Some(Language::Go) => {
                (!parent.is_empty() && module.ends_with(parent))
                    || (!package.is_empty() && module.rsplit('/').next() == Some(package))
            }
            Some(Language::Java) => stem.ends_with(module),
            Some(Language::JavaScript) => {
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

    fn rank(&self, d: &Declaration, path: &str, module: bool) -> Option<u32> {
        if d.symbol.name != self.target.name {
            return None;
        }
        let mut rank = 0;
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

    fn implementations(&self, symbols: &FileSymbols) -> HashSet<String> {
        let mut owners = HashSet::new();
        if self.kind != Kind::Implementation {
            return owners;
        }
        if !self.target.owner.is_empty() {
            for ty in &symbols.entries {
                if ty.bases.contains(&self.target.owner) {
                    owners.insert(ty.symbol.name.clone());
                }
            }
        }
        owners
    }

    fn is_implementation(&self, d: &Declaration, owners: &HashSet<String>) -> bool {
        if !d.concrete {
            return false;
        }
        if self.target.is_type {
            return is_type(&d.symbol.kind)
                && (d.bases.contains(&self.target.name) || owners.contains(&d.symbol.name));
        }
        if self.target.name != d.symbol.name
            || !matches!(d.symbol.kind.as_str(), "function" | "method")
        {
            return false;
        }
        if let (Some(expected), Some(actual)) = (&self.target.params, &d.params)
            && self.lang != Some(Language::JavaScript)
            && !same_types(expected, actual)
        {
            return false;
        }
        self.lang == Some(Language::Go)
            || self.target.owner.is_empty()
            || owners.contains(&d.symbol.owner)
            || self.target.owner == d.symbol.owner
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
