mod cpp;
mod csharp;
mod dart;
mod go;
mod java;
mod javascript;
mod kotlin;
mod rust;
mod script;
mod swift;
mod target;
mod usages;
mod web;

use crate::{
    Result,
    model::{Declaration, FileSymbols, Language, MAX_SYMBOLS, Symbol},
};
pub(crate) use target::Target;
use tree_sitter::{Node, Parser, Tree};

#[derive(Default)]
pub(crate) struct Analyzer {
    parser: Parser,
    language: Option<Language>,
}

impl Analyzer {
    pub(crate) fn parse(
        &mut self,
        path: &str,
        text: &str,
        offset: Option<usize>,
    ) -> Result<(FileSymbols, Option<Target>)> {
        let (unit, tree) = self.analyze(path, text, false)?;
        let target = offset.and_then(|pos| target::find(&unit, tree.root_node(), pos));
        Ok((unit.symbols, target))
    }

    pub(crate) fn interfaces(&mut self, path: &str, text: &str) -> Result<(FileSymbols, bool)> {
        let (unit, _) = self.analyze(path, text, true)?;
        Ok((unit.symbols, unit.truncated))
    }

    fn analyze<'a>(
        &mut self,
        path: &str,
        text: &'a str,
        interfaces_only: bool,
    ) -> Result<(Unit<'a>, Tree)> {
        let lang = Language::from_path(path).ok_or("язык не поддерживается")?;
        if self.language != Some(lang) {
            let grammar = match lang {
                Language::Go => tree_sitter_go::LANGUAGE,
                Language::Java => tree_sitter_java::LANGUAGE,
                Language::JavaScript => tree_sitter_javascript::LANGUAGE,
                Language::TypeScript => tree_sitter_typescript::LANGUAGE_TYPESCRIPT,
                Language::Tsx => tree_sitter_typescript::LANGUAGE_TSX,
                Language::Python => tree_sitter_python::LANGUAGE,
                Language::Rust => tree_sitter_rust::LANGUAGE,
                Language::C => tree_sitter_c::LANGUAGE,
                Language::Cpp => tree_sitter_cpp::LANGUAGE,
                Language::CSharp => tree_sitter_c_sharp::LANGUAGE,
                Language::Kotlin => tree_sitter_kotlin_ng::LANGUAGE,
                Language::Php => tree_sitter_php::LANGUAGE_PHP,
                Language::Ruby => tree_sitter_ruby::LANGUAGE,
                Language::Html => tree_sitter_html::LANGUAGE,
                Language::Css => tree_sitter_css::LANGUAGE,
                Language::Sql => tree_sitter_sequel::LANGUAGE,
                Language::Bash => tree_sitter_bash::LANGUAGE,
                Language::Lua => tree_sitter_lua::LANGUAGE,
                Language::Swift => tree_sitter_swift::LANGUAGE,
                Language::Dart => tree_sitter_dart::LANGUAGE,
            };
            self.parser.set_language(&grammar.into())?;
            self.language = Some(lang);
        }
        let tree = if lang == Language::Kotlin {
            kotlin::parse(&mut self.parser, text)
        } else {
            self.parser.parse(text, None)
        }
        .ok_or("не удалось разобрать файл")?;
        let root = tree.root_node();
        let mut unit = Unit {
            text,
            lang,
            symbols: FileSymbols::default(),
            imports: Default::default(),
            byte: 0,
            utf16: 0,
            interfaces_only,
            truncated: false,
        };
        // Обходим дерево итеративно: даже незакрытые скобки в редактируемом
        // документе могут давать очень глубокую вложенность.
        let mut cursor = root.walk();
        loop {
            let node = cursor.node();
            let descend = match lang {
                Language::Go => go::visit(&mut unit, node),
                Language::Java => java::visit(&mut unit, node),
                Language::JavaScript | Language::TypeScript | Language::Tsx => {
                    javascript::visit(&mut unit, node)
                }
                Language::C | Language::Cpp => cpp::visit(&mut unit, node),
                Language::Rust => rust::visit(&mut unit, node),
                Language::Kotlin => kotlin::visit(&mut unit, node),
                Language::Swift => swift::visit(&mut unit, node),
                Language::CSharp => csharp::visit(&mut unit, node),
                Language::Dart => dart::visit(&mut unit, node),
                Language::Python
                | Language::Ruby
                | Language::Bash
                | Language::Lua
                | Language::Php => script::visit(&mut unit, node),
                Language::Html | Language::Css | Language::Sql => web::visit(&mut unit, node),
            };
            if unit.symbols.entries.len() > MAX_SYMBOLS {
                return Err("слишком много символов в файле".into());
            }
            if descend && cursor.goto_first_child() {
                continue;
            }
            while !cursor.goto_next_sibling() {
                if !cursor.goto_parent() {
                    drop(cursor);
                    return Ok((unit, tree));
                }
            }
        }
    }
}

struct Unit<'a> {
    text: &'a str,
    lang: Language,
    symbols: FileSymbols,
    imports: std::collections::HashMap<String, String>,
    byte: usize,
    utf16: usize,
    interfaces_only: bool,
    truncated: bool,
}

fn field<'a>(node: Node<'a>, name: &str) -> Option<Node<'a>> {
    node.child_by_field_name(name)
}
fn child<'a>(node: Node<'a>, kind: &str) -> Option<Node<'a>> {
    node.children(&mut node.walk()).find(|n| n.kind() == kind)
}
fn has(node: Node, kind: &str) -> bool {
    child(node, kind).is_some()
}
fn raw<'a>(node: Node<'_>, text: &'a str) -> &'a str {
    text.get(node.byte_range()).unwrap_or_default()
}

fn limited(s: &str) -> String {
    s[..s.floor_char_boundary(512)].to_string()
}

fn compact(s: &str) -> String {
    let short = &s[..s.floor_char_boundary(512)];
    short
        .trim_end_matches([';', ','])
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn ancestor<'a>(node: Node<'a>, kinds: &[&str]) -> Option<Node<'a>> {
    std::iter::successors(node.parent(), Node::parent)
        .take(128)
        .find(|n| kinds.contains(&n.kind()))
}

fn type_name(mut node: Node<'_>, text: &str) -> String {
    for _ in 0..32 {
        match node.kind() {
            "qualified_type"
            | "scoped_type_identifier"
            | "scoped_identifier"
            | "member_expression" => {
                let Some(next) = field(node, "name")
                    .or_else(|| field(node, "property"))
                    .or_else(|| {
                        if node.kind() == "scoped_type_identifier" {
                            node.named_child(node.named_child_count().checked_sub(1)? as u32)
                        } else {
                            None
                        }
                    })
                else {
                    break;
                };
                node = next;
            }
            "pointer_type"
            | "reference_type"
            | "generic_type"
            | "type_annotation"
            | "type"
            | "variadic_parameter_declaration"
            | "superclass"
            | "class_heritage"
            | "type_elem" => {
                let Some(next) = field(node, "type").or_else(|| node.named_child(0)) else {
                    break;
                };
                node = next;
            }
            _ => return limited(raw(node, text)),
        }
    }
    String::new()
}

fn is_function(node: Node<'_>) -> bool {
    matches!(
        node.kind(),
        "arrow_function" | "function_expression" | "generator_function"
    )
}

impl Unit<'_> {
    fn owner(&self, node: Node<'_>) -> String {
        if self.lang == Language::Rust
            && let Some(parent) = ancestor(node, &["impl_item"])
            && let Some(ty) = field(parent, "type")
        {
            return type_name(ty, self.text);
        }
        let types = match self.lang {
            Language::Go => &["type_spec", "type_alias"][..],
            Language::Java => &[
                "class_declaration",
                "interface_declaration",
                "record_declaration",
                "enum_declaration",
                "annotation_type_declaration",
            ],
            Language::JavaScript | Language::TypeScript | Language::Tsx => &[
                "class_declaration",
                "abstract_class_declaration",
                "class",
                "variable_declarator",
                "pair",
                "interface_declaration",
                "type_alias_declaration",
            ],
            _ => &[
                "class_declaration",
                "interface_declaration",
                "class_definition",
                "class",
                "module",
                "trait_declaration",
                "enum_declaration",
                "struct_item",
                "trait_item",
                "impl_item",
                "class_specifier",
                "struct_specifier",
            ],
        };
        ancestor(node, types)
            .and_then(|parent| field(parent, "name").or_else(|| field(parent, "key")))
            .map(|name| limited(raw(name, self.text)))
            .unwrap_or_default()
    }

    fn emit(
        &mut self,
        node: Node<'_>,
        name: Node<'_>,
        kind: &str,
        owner: String,
        concrete: bool,
    ) -> Option<&mut Declaration> {
        if self.interfaces_only {
            // Оставляем только кандидатов для поля номеров строк. Связи
            // типа и метода станут известны после разбора всего документа.
            if !matches!(
                kind,
                "interface"
                    | "class"
                    | "struct"
                    | "enum"
                    | "record"
                    | "type"
                    | "impl"
                    | "method"
                    | "lambda"
            ) || node.kind() == "annotation_type_declaration"
                || kind == "method" && owner.is_empty()
            {
                return None;
            }
            if self.symbols.entries.len() >= MAX_SYMBOLS || raw(name, self.text).len() > 512 {
                self.truncated = true;
                return None;
            }
        }
        let id = raw(name, self.text);
        if id.is_empty()
            || id == "_" && self.lang == Language::Go
            || id.len() > 512
            || self.symbols.entries.len() > MAX_SYMBOLS
        {
            return None;
        }
        // Декларации выдаются в порядке исходника. Считаем кодовые единицы
        // между соседними именами, а не от начала файла на каждом шаге.
        let start = name.start_byte();
        if start < self.byte {
            return None;
        }
        self.utf16 += self.text.get(self.byte..start)?.encode_utf16().count();
        self.byte = start;
        let end = field(node, "body")
            .map(|n| n.start_byte())
            .unwrap_or_else(|| node.end_byte());
        let signature = compact(self.text.get(node.start_byte()..end)?);
        self.symbols.entries.push(Declaration {
            symbol: Symbol {
                name: id.to_string(),
                kind: kind.into(),
                owner,
                signature,
                start: self.utf16,
                end: self.utf16 + id.encode_utf16().count(),
                line: name.start_position().row + 1,
                direction: "",
            },
            params: parameters(node, self.lang, self.text),
            concrete,
            ..Default::default()
        });
        self.symbols.entries.last_mut()
    }
}

fn parameters(node: Node<'_>, lang: Language, text: &str) -> Option<Vec<String>> {
    if field(node, "parameter").is_some() {
        return Some(vec![String::new()]);
    }
    parameter_types(field(node, "parameters")?, lang, text)
}

fn parameter_types(args: Node<'_>, lang: Language, text: &str) -> Option<Vec<String>> {
    let mut params = Vec::new();
    for arg in args
        .named_children(&mut args.walk())
        .filter(|n| !n.is_extra())
    {
        if params.len() >= 64 {
            return None;
        }
        let ty = field(arg, "type")
            .or_else(|| {
                if arg.kind() == "spread_parameter" {
                    arg.named_child(0)
                } else {
                    None
                }
            })
            .map(|n| match lang {
                Language::Go if arg.kind() == "variadic_parameter_declaration" => {
                    format!("...{}", compact(raw(n, text)))
                }
                Language::Go => compact(raw(n, text)),
                Language::Java if arg.kind() == "spread_parameter" => {
                    format!("{}[]", type_name(n, text))
                }
                _ => type_name(n, text),
            })
            .unwrap_or_default();
        let count = if lang == Language::Go {
            arg.children_by_field_name("name", &mut arg.walk())
                .count()
                .max(1)
        } else {
            1
        };
        if count + params.len() > 64 {
            return None;
        }
        params.extend(std::iter::repeat_n(ty, count));
    }
    Some(params)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn go_selector_resolves_typed_field_and_grouped_parameters() {
        let text = "package git\ntype Client interface { Dirty(ctx context.Context, from,to string) bool }\ntype Git struct { client Client }\nfunc(g *Git) Status(ctx context.Context) bool { return g.client.Dirty(ctx,\"a\",\"b\") }";
        let offset = text.rfind("Dirty").unwrap() + "Dirty".len();
        let (file, target) = Analyzer::default()
            .parse("git.go", text, Some(offset))
            .unwrap();
        let target = target.unwrap();
        assert_eq!(target.name, "Dirty");
        assert_eq!(target.owner, "Client");
        let method = &file.entries[1];
        assert_eq!(
            method.params.as_deref().unwrap(),
            ["context.Context", "string", "string"]
        );
        assert_eq!(target.params.unwrap(), ["Context", "string", "string"]);
        assert!(!method.concrete);
    }

    #[test]
    fn recovered_tree_and_reused_parser() {
        let mut analyzer = Analyzer::default();
        let (java, _) = analyzer
            .parse(
                "Demo.java",
                "record Point(int x, int y) { void draw() {} } class Broken {",
                None,
            )
            .unwrap();
        assert_eq!(java.entries[0].symbol.kind, "record");
        assert_eq!(java.entries[1].symbol.owner, "Point");
        let (js, _) = analyzer
            .parse(
                "demo.cjs",
                "Shape.prototype.draw = function(size){ return size };",
                None,
            )
            .unwrap();
        assert_eq!(js.entries.len(), 1);
        assert_eq!(js.entries[0].symbol.owner, "Shape");
        assert_eq!(js.entries[0].symbol.signature, "draw(size)");
    }
}
