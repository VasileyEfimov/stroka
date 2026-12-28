use serde::{Deserialize, Serialize};

pub(crate) const MAX_FILE: usize = 8 * 1024 * 1024;
pub(crate) const MAX_SYMBOLS: usize = 16_384;
pub(crate) const LIMIT: usize = 200;

#[derive(Deserialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Search,
    Outline,
    Interfaces,
    Definition,
    Usages,
    Implementation,
    Parent,
}

#[derive(Deserialize)]
pub struct Request {
    pub kind: Kind,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub offset: usize,
    #[serde(default)]
    pub query: String,
    pub overlays: Option<Vec<Buffer>>,
}

#[derive(Deserialize)]
pub struct Buffer {
    pub path: String,
    pub text: String,
}

#[derive(Serialize, Default)]
pub struct Status {
    pub files: usize,
    pub symbols: usize,
    pub skipped: usize,
    pub reused: usize,
    pub parsed: usize,
}

#[derive(Serialize)]
pub struct Progress {
    pub processed: usize,
    pub total: usize,
}

#[derive(Serialize, Deserialize, Debug, Default, Clone)]
pub struct Symbol {
    pub name: String,
    pub kind: String,
    pub owner: String,
    pub signature: String,
    pub start: usize,
    pub end: usize,
    pub line: usize,
    #[serde(skip_deserializing, skip_serializing_if = "str::is_empty")]
    pub direction: &'static str,
}

#[derive(Serialize, Deserialize, Debug, Default)]
pub(crate) struct Declaration {
    pub symbol: Symbol,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bases: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub returns: Vec<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub field_type: String,
    #[serde(default)]
    pub concrete: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub type_parameters: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub base_arguments: Vec<Vec<String>>,
}

#[derive(Serialize, Deserialize, Debug, Default)]
pub(crate) struct FileSymbols {
    pub package: String,
    pub entries: Vec<Declaration>,
}

#[derive(Serialize)]
pub struct Hit {
    pub path: String,
    #[serde(flatten)]
    pub symbol: Symbol,
}

#[derive(Serialize, Default)]
pub struct Response {
    pub items: Vec<Hit>,
    pub truncated: bool,
}

// Единственный список расширений индексатора. Ключ снимка — первое
// расширение группы. JSX читает грамматика JavaScript, TSX имеет свою.
macro_rules! languages {
    ($($name:ident => $ext:literal $(| $other:literal)*),* $(,)?) => {
        #[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
        pub(crate) enum Language { $($name,)* }

        impl Language {
            pub(crate) const ALL: &'static [Self] = &[$(Self::$name,)*];

            pub(crate) fn from_path(path: &str) -> Option<Self> {
                match path.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
                    $($ext $(| $other)* => Some(Self::$name),)*
                    _ => None,
                }
            }

            pub(crate) fn key(self) -> &'static str {
                match self { $(Self::$name => $ext,)* }
            }
        }
    };
}

languages! {
    Go => "go",
    Java => "java",
    JavaScript => "js" | "mjs" | "cjs" | "jsx",
    TypeScript => "ts" | "mts" | "cts",
    Tsx => "tsx",
    Python => "py" | "pyi" | "pyw",
    Rust => "rs",
    C => "c",
    Cpp => "cpp" | "cxx" | "cc" | "h" | "hpp" | "hxx" | "hh",
    CSharp => "cs",
    Kotlin => "kt" | "kts",
    Php => "php",
    Ruby => "rb",
    Html => "html" | "htm",
    Css => "css",
    Sql => "sql",
    Bash => "sh" | "bash",
    Lua => "lua",
    Swift => "swift",
    Dart => "dart",
}

impl Language {
    pub(crate) fn related(self, other: Self) -> bool {
        use Language::*;
        self == other
            || matches!(
                (self, other),
                (JavaScript | TypeScript | Tsx, JavaScript | TypeScript | Tsx)
                    | (C | Cpp, C | Cpp)
                    | (Html | Css, Html | Css)
            )
    }
}

pub(crate) fn safe_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 4096
        && !path.contains(['\\', ':', '\0'])
        && path.split('/').all(|part| {
            !matches!(part, "" | "." | "..")
                && !part.eq_ignore_ascii_case(".git")
                && !part.eq_ignore_ascii_case(".stroka")
        })
}

pub(crate) fn normalize(mut text: String) -> String {
    if text.contains('\r') {
        text = text.replace("\r\n", "\n").replace('\r', "\n");
    }
    text
}

impl Symbol {
    pub(crate) fn valid(&self) -> bool {
        !self.name.is_empty()
            && self.name.len() <= 512
            && self.kind.len() <= 32
            && self.owner.len() <= 512
            && self.signature.len() <= 1024
            && self.start < self.end
            && self.end <= MAX_FILE
            && (1..=MAX_FILE).contains(&self.line)
    }
}

impl Response {
    pub(crate) fn push(&mut self, path: &str, symbol: Symbol) {
        if self.items.len() >= LIMIT {
            self.truncated = true;
        } else {
            self.items.push(Hit {
                path: path.into(),
                symbol,
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relative_workspace_paths() {
        assert!(safe_path("моя папка/пример.js"));
        for path in [
            "",
            "/x",
            "x/..",
            "./x",
            "x//y",
            "x/",
            "x/.GIT/y",
            ".Stroka/index/x",
            "c:x",
            "x\\y",
            "x\0y",
        ] {
            assert!(!safe_path(path), "{path:?}");
        }
    }

    #[test]
    fn line_endings_and_suffixes() {
        assert_eq!(normalize("a\r\nb\rc\n".into()), "a\nb\nc\n");
        assert_eq!(
            Language::from_path("документ.MJS"),
            Some(Language::JavaScript)
        );
        assert_eq!(Language::from_path("app.js.txt"), None);
    }
}
