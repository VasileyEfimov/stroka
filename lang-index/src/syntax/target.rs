use super::*;
use std::collections::HashMap;

#[derive(Default)]
pub struct Target {
    pub name: String,
    pub owner: String,
    pub params: Option<Vec<String>>,
    pub returns: Vec<String>,
    pub module: String,
    pub is_type: bool,
    pub web_kind: &'static str,
    pub callable: bool,
    pub declaration: Option<usize>,
    pub member: bool,
}

fn byte_at(text: &str, offset: usize) -> Option<usize> {
    let mut pos = 0;
    for (byte, ch) in text.char_indices() {
        if pos == offset {
            return Some(byte);
        }
        pos += ch.len_utf16();
        if pos > offset {
            return None;
        }
    }
    (pos == offset).then_some(text.len())
}

fn identifier<'a>(root: Node<'a>, text: &str, byte: usize) -> Option<Node<'a>> {
    [Some(byte), byte.checked_sub(1)]
        .into_iter()
        .flatten()
        .find_map(|p| {
            if p >= text.len() {
                return None;
            }
            let token = root.descendant_for_byte_range(p, p + 1)?;
            (token.kind() == "identifier"
                || token.kind() == "->"
                    && token
                        .parent()
                        .is_some_and(|p| p.kind() == "lambda_expression")
                || token.kind().ends_with("_identifier")
                || matches!(
                    token.kind(),
                    "name"
                        | "constant"
                        | "variable_name"
                        | "id_name"
                        | "attribute_value"
                        | "tag_name"
                        | "keyframes_name"
                )
                || matches!(token.kind(), "plain_value" | "property_name")
                    && raw(token, text).starts_with("--")
                || token.kind() == "word"
                    && token.parent().is_some_and(|p| {
                        matches!(p.kind(), "command_name" | "function_definition")
                    })
                || token.kind() == "literal"
                    && token.parent().is_some_and(|p| {
                        p.kind() == "column_definition" && field(p, "name") == Some(token)
                    }))
            .then_some(token)
        })
}

fn infer(node: Node<'_>, unit: &Unit<'_>) -> String {
    let src = unit.text;
    match node.kind() {
        "call" if unit.lang == Language::Python => field(node, "function")
            .map(|n| limited(raw(n, src)))
            .unwrap_or_default(),
        "call"
            if unit.lang == Language::Ruby
                && field(node, "method").is_some_and(|m| raw(m, src) == "new") =>
        {
            field(node, "receiver")
                .map(|n| limited(raw(n, src)))
                .unwrap_or_default()
        }
        "call_expression"
            if matches!(
                unit.lang,
                Language::Kotlin | Language::Dart | Language::Swift
            ) =>
        {
            node.named_child(0)
                .filter(|n| raw(*n, src).starts_with(char::is_uppercase))
                .map(|n| limited(raw(n, src)))
                .unwrap_or_default()
        }
        "object_creation_expression" | "composite_literal" => field(node, "type")
            .or_else(|| child(node, "name"))
            .map(|t| type_name(t, src))
            .unwrap_or_default(),
        "new_expression" => field(node, "constructor")
            .map(|n| type_name(n, src))
            .unwrap_or_default(),
        "struct_expression" => field(node, "name")
            .map(|n| type_name(n, src))
            .unwrap_or_default(),
        "call_expression" if unit.lang == Language::Rust => field(node, "function")
            .and_then(|n| field(n, "path"))
            .map(|n| type_name(n, src))
            .unwrap_or_default(),
        "call_expression"
            if unit.lang == Language::Go
                && field(node, "function").is_some_and(|n| raw(n, src) == "new") =>
        {
            field(node, "arguments")
                .and_then(|n| n.named_child(0))
                .map(|n| type_name(n, src))
                .unwrap_or_default()
        }
        "unary_expression" => field(node, "operand")
            .filter(|n| n.kind() == "composite_literal")
            .map(|n| infer(n, unit))
            .unwrap_or_default(),
        "string_literal" => "String".into(),
        "character_literal" => "char".into(),
        "true" | "false" if unit.lang == Language::Go => "bool".into(),
        "true" | "false" => "boolean".into(),
        "decimal_integer_literal"
        | "hex_integer_literal"
        | "binary_integer_literal"
        | "octal_integer_literal" => if raw(node, src).ends_with(['l', 'L']) {
            "long"
        } else {
            "int"
        }
        .into(),
        "decimal_floating_point_literal" | "hex_floating_point_literal" => {
            if raw(node, src).ends_with(['f', 'F']) {
                "float"
            } else {
                "double"
            }
            .into()
        }
        "interpreted_string_literal" | "raw_string_literal" => "string".into(),
        _ => String::new(),
    }
}

pub(super) fn bind_node(unit: &Unit<'_>, n: Node<'_>, mut bind: impl FnMut(String, String)) {
    let src = unit.text;
    match n.kind() {
        "formal_parameters" | "parameters" => {
            for name in n
                .named_children(&mut n.walk())
                .filter(|n| n.kind() == "identifier")
            {
                bind(limited(raw(name, src)), String::new());
            }
        }
        "formal_parameter" | "parameter_declaration" | "var_spec" => {
            let ty = field(n, "type")
                .or_else(|| child(n, "type"))
                .map(|v| type_name(v, src))
                .or_else(|| {
                    field(n, "value")
                        .and_then(|n| n.named_child(0))
                        .map(|v| infer(v, unit))
                })
                .unwrap_or_default();
            for name in n.children_by_field_name("name", &mut n.walk()) {
                bind(limited(raw(name, src)), ty.clone());
            }
            if let Some(name) = field(n, "declarator") {
                bind(limited(raw(name, src).trim_start_matches(['&', '*'])), ty);
            }
        }
        "parameter" | "property_declaration" if unit.lang == Language::Kotlin => {
            let binding = child(n, "variable_declaration").unwrap_or(n);
            if let Some(name) = child(binding, "identifier") {
                let ty = child(binding, "user_type")
                    .map(|v| type_name(v, src))
                    .or_else(|| child(n, "call_expression").map(|v| infer(v, unit)))
                    .unwrap_or_default();
                bind(limited(raw(name, src)), ty);
            }
        }
        "parameter" | "let_declaration" | "declaration" | "simple_parameter" => {
            if let Some(name) = field(n, "name")
                .or_else(|| field(n, "pattern"))
                .or_else(|| field(n, "declarator"))
            {
                let ty = field(n, "type")
                    .map(|v| type_name(v, src))
                    .or_else(|| field(n, "value").map(|v| infer(v, unit)))
                    .unwrap_or_default();
                bind(limited(raw(name, src).trim_start_matches(['&', '*'])), ty);
            }
        }
        "assignment" | "assignment_expression"
            if matches!(unit.lang, Language::Python | Language::Ruby | Language::Php) =>
        {
            if let (Some(name), Some(value)) = (field(n, "left"), field(n, "right")) {
                bind(limited(raw(name, src)), infer(value, unit));
            }
        }
        "required_parameter" | "optional_parameter" | "typed_parameter" => {
            if let Some(name) = field(n, "pattern").or_else(|| n.named_child(0))
                && let Some(ty) = field(n, "type")
            {
                bind(limited(raw(name, src)), type_name(ty, src));
            }
        }
        "variable_declarator" | "initialized_variable_declaration" => {
            if field(n, "value").is_some_and(is_function) {
                return;
            }
            if let Some(name) = field(n, "name") {
                let ty = field(n, "type")
                    .or_else(|| n.parent().and_then(|n| field(n, "type")))
                    .map(|v| type_name(v, src));
                let ty = ty
                    .filter(|s| s != "var")
                    .or_else(|| {
                        field(n, "value")
                            .or_else(|| child(n, "object_creation_expression"))
                            .map(|v| {
                                if v.kind() == "object" {
                                    limited(raw(name, src))
                                } else {
                                    infer(v, unit)
                                }
                            })
                    })
                    .unwrap_or_default();
                bind(limited(raw(name, src)), ty);
            }
        }
        "short_var_declaration" => {
            if let (Some(left), Some(right)) = (field(n, "left"), field(n, "right")) {
                for (name, value) in left
                    .named_children(&mut left.walk())
                    .zip(right.named_children(&mut right.walk()))
                {
                    bind(limited(raw(name, src)), infer(value, unit));
                }
            }
        }
        _ => (),
    }
}

// Локальные типы нужны только для одного вызова. Собираем их из области
// видимости в тексте редактора, в индекс локальные имена не попадают.
fn bindings(unit: &Unit<'_>, token: Node<'_>) -> HashMap<String, String> {
    let mut vars = HashMap::new();
    let Some(scope) = ancestor(
        token,
        &[
            "method_declaration",
            "function_definition",
            "module",
            "function_declaration",
            "constructor_declaration",
            "method_definition",
            "function_item",
            "program",
        ],
    ) else {
        return vars;
    };
    let mut cursor = scope.walk();
    loop {
        let n = cursor.node();
        if n.start_byte() > token.start_byte() {
            break;
        }
        bind_node(unit, n, |name, ty| {
            vars.insert(name, ty);
        });
        let outside = n.end_byte() < token.start_byte()
            && matches!(
                n.kind(),
                "block"
                    | "statement_block"
                    | "class_body"
                    | "function_declaration"
                    | "method_definition"
                    | "class_declaration"
            );
        if !outside && cursor.goto_first_child() {
            continue;
        }
        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() {
                return vars;
            }
        }
    }
    vars
}

fn receiver(
    unit: &Unit<'_>,
    node: Node<'_>,
    local: &HashMap<String, String>,
    current: &str,
) -> String {
    let literal = infer(node, unit);
    if !literal.is_empty() {
        return literal;
    }
    let mut ty = String::new();
    for (i, key) in raw(node, unit.text).split('.').take(8).enumerate() {
        let key = key.trim();
        if i == 0 {
            if matches!(key, "this" | "self" | "$this" | "cls" | "Self") {
                ty = current.into();
                continue;
            }
            if let Some(bound) = local.get(key) {
                ty = bound.clone();
                continue;
            }
            if key.starts_with(char::is_uppercase) {
                ty = limited(key);
                continue;
            }
            ty = current.into();
        }
        ty = unit
            .symbols
            .entries
            .iter()
            .find(|d| d.symbol.name == key && d.symbol.owner == ty)
            .map(|d| d.field_type.clone())
            .unwrap_or_default();
    }
    ty
}

pub(super) type Imports = HashMap<String, (String, String)>;

pub(super) fn imports(root: Node<'_>, unit: &Unit<'_>) -> Imports {
    let mut result = HashMap::new();
    let mut add = |alias: &str, name: &str, module: &str| {
        if result.len() < MAX_SYMBOLS
            && alias.len() <= 512
            && name.len() <= 512
            && module.len() <= 4096
        {
            result.insert(alias.into(), (name.into(), module.into()));
        }
    };
    if !matches!(
        unit.lang,
        Language::Go
            | Language::Java
            | Language::JavaScript
            | Language::Python
            | Language::TypeScript
            | Language::Tsx
    ) {
        return result;
    }
    let src = unit.text;
    for import in root.named_children(&mut root.walk()).filter(|n| {
        matches!(
            n.kind(),
            "import_declaration" | "import_statement" | "import_from_statement"
        )
    }) {
        match unit.lang {
            Language::JavaScript | Language::TypeScript | Language::Tsx => {
                let source = field(import, "source")
                    .map(|n| raw(n, src).trim_matches(['\'', '"']))
                    .unwrap_or_default();
                let Some(clause) = import.named_child(0) else {
                    continue;
                };
                for n in clause.named_children(&mut clause.walk()) {
                    if n.kind() == "identifier" {
                        add(raw(n, src), raw(n, src), source);
                    }
                    for spec in n.named_children(&mut n.walk()) {
                        let Some(id) = field(spec, "name") else {
                            continue;
                        };
                        add(
                            raw(field(spec, "alias").unwrap_or(id), src),
                            raw(id, src),
                            source,
                        );
                    }
                }
            }
            Language::Python => {
                for item in import.children_by_field_name("name", &mut import.walk()) {
                    let original = field(item, "name").unwrap_or(item);
                    let module = field(import, "module_name").unwrap_or(original);
                    add(
                        raw(field(item, "alias").unwrap_or(original), src),
                        raw(original, src),
                        &raw(module, src).trim_start_matches('.').replace('.', "/"),
                    );
                }
            }
            Language::Java => {
                let Some(child) = import.named_child(0) else {
                    continue;
                };
                let full = raw(child, src);
                if let Some(name) = full.rsplit('.').next() {
                    add(name, name, &full.replace('.', "/"));
                }
            }
            Language::Go => {
                let list = import
                    .named_child(0)
                    .filter(|n| n.kind() == "import_spec_list")
                    .unwrap_or(import);
                for spec in list.named_children(&mut list.walk()) {
                    let Some(path) = field(spec, "path") else {
                        continue;
                    };
                    let module = raw(path, src).trim_matches(['"', '`']);
                    let alias = field(spec, "name")
                        .map(|n| raw(n, src))
                        .or_else(|| module.rsplit('/').next());
                    if let Some(name) = alias {
                        add(name, name, module);
                    }
                }
            }
            _ => (),
        }
    }
    result
}

pub(super) fn find(unit: &Unit<'_>, root: Node<'_>, offset: usize) -> Option<Target> {
    let src = unit.text;
    let byte = byte_at(src, offset)?;
    let id = identifier(root, src, byte)?;
    let start = src[..id.start_byte()].encode_utf16().count();
    resolve(unit, id, byte, start, None, &imports(root, unit))
}

pub(super) fn resolve(
    unit: &Unit<'_>,
    id: Node<'_>,
    byte: usize,
    start: usize,
    locals: Option<&HashMap<String, String>>,
    imports: &Imports,
) -> Option<Target> {
    let src = unit.text;
    let (name, web_kind) = match (unit.lang, id.kind()) {
        (Language::Html, "attribute_value") => web::html_reference(id, src, byte)?,
        (Language::Html, "tag_name") => (raw(id, src), "tag"),
        (Language::Css, "id_name") => (raw(id, src), "id"),
        (Language::Css, "identifier") => (raw(id, src), "class"),
        (Language::Css, _) => (raw(id, src), "variable"),
        _ => (raw(id, src), ""),
    };
    if name.len() > 512 {
        return None;
    }
    let mut target = Target {
        name: name.into(),
        web_kind,
        is_type: id.kind() == "type_identifier",
        ..Default::default()
    };
    let entries = &unit.symbols.entries;
    if let Ok(index) = entries.binary_search_by_key(&start, |d| d.symbol.start) {
        let decl = &entries[index];
        target.declaration = Some(start);
        target.callable = matches!(decl.symbol.kind.as_str(), "method" | "function");
        target.owner = decl.symbol.owner.clone();
        target.params = decl.params.clone();
        target.returns = decl.returns.clone();
        target.is_type = matches!(
            decl.symbol.kind.as_str(),
            "class" | "interface" | "type" | "struct" | "record" | "enum" | "impl"
        );
        return Some(target);
    }
    if id.kind() == "->" {
        return None;
    }
    let parent = id.parent()?;
    if unit.lang == Language::Sql {
        if let Some(schema) = field(parent, "schema") {
            target.owner = limited(raw(schema, src));
        }
        return Some(target);
    }
    let object = match parent.kind() {
        "attribute" if field(parent, "attribute") == Some(id) => field(parent, "object"),
        "member_call_expression" if field(parent, "name") == Some(id) => field(parent, "object"),
        "member_access_expression" if field(parent, "name") == Some(id) => {
            field(parent, "expression").or_else(|| field(parent, "object"))
        }
        "field_expression" if field(parent, "field") == Some(id) => {
            field(parent, "value").or_else(|| field(parent, "argument"))
        }
        "scoped_identifier" if field(parent, "name") == Some(id) => field(parent, "path"),
        "qualified_identifier" if field(parent, "name") == Some(id) => field(parent, "scope"),
        "method_reference" if parent.named_child(0) != Some(id) => parent.named_child(0),
        "call" if field(parent, "method") == Some(id) => field(parent, "receiver"),
        "method_index_expression" | "dot_index_expression"
            if field(parent, "table") != Some(id) =>
        {
            field(parent, "table")
        }
        "navigation_expression" if parent.named_child(0) != Some(id) => parent.named_child(0),
        "navigation_suffix" => parent.parent().and_then(|n| n.named_child(0)),
        "method_invocation" if field(parent, "name") == Some(id) => field(parent, "object"),
        "field_access" if field(parent, "field") == Some(id) => field(parent, "object"),
        "member_expression" if field(parent, "property") == Some(id) => field(parent, "object"),
        "selector_expression" if field(parent, "field") == Some(id) => field(parent, "operand"),
        "qualified_type" if field(parent, "name") == Some(id) => field(parent, "package"),
        _ => None,
    };
    target.member = object.is_some();
    target.callable = usages::reference(id, target.member);
    let one;
    let local = if let Some(local) = locals {
        if !target.callable {
            return None;
        }
        local
    } else {
        one = bindings(unit, id);
        &one
    };
    let current = unit.owner(id);
    let module = if let Some(obj) = object {
        target.owner = receiver(unit, obj, local, &current);
        let import = imports.get(if target.owner.is_empty() {
            raw(obj, src)
        } else {
            target.owner.as_str()
        });
        if let Some((original, _)) = &import
            && !target.owner.is_empty()
        {
            target.owner = original.clone();
        }
        import
    } else {
        if local.contains_key(name)
            && matches!(
                unit.lang,
                Language::JavaScript
                    | Language::TypeScript
                    | Language::Tsx
                    | Language::Python
                    | Language::Go
            )
        {
            target.callable = false;
        }
        if unit.lang == Language::Java && parent.kind() == "method_invocation"
            || matches!(
                unit.lang,
                Language::CSharp | Language::Cpp | Language::Kotlin | Language::Swift
            ) && target.callable
        {
            target.owner = current;
        }
        let import = imports.get(name);
        if let Some((original, _)) = &import {
            target.name = original.clone();
        }
        import
    };
    if let Some((_, path)) = module {
        target.module = path.clone();
    } else if unit.lang == Language::Java
        && !target.owner.is_empty()
        && !unit.symbols.package.is_empty()
    {
        target.module = format!(
            "{}/{}",
            unit.symbols.package.replace('.', "/"),
            target.owner
        );
    }
    let call = if object.is_some()
        && !matches!(
            parent.kind(),
            "method_invocation" | "member_call_expression" | "call"
        ) {
        parent.parent()
    } else {
        Some(parent)
    };
    if let Some(args) = call
        .filter(|c| {
            matches!(
                c.kind(),
                "method_invocation"
                    | "call_expression"
                    | "call"
                    | "member_call_expression"
                    | "invocation_expression"
                    | "function_call_expression"
                    | "function_call"
                    | "object_creation_expression"
                    | "new_expression"
            )
        })
        .and_then(|n| field(n, "arguments"))
    {
        target.params = Some(
            args.named_children(&mut args.walk())
                .filter(|n| !n.is_extra())
                .take(64)
                .map(|n| {
                    local
                        .get(raw(n, src))
                        .cloned()
                        .unwrap_or_else(|| infer(n, unit))
                })
                .collect(),
        );
    }
    Some(target)
}

#[cfg(test)]
mod tests {
    use super::byte_at;

    #[test]
    fn positions_are_utf16_boundaries() {
        let source = "я😀x";
        let offsets = [Some(0), Some(2), None, Some(6), Some(7), None];
        for (index, expected) in offsets.into_iter().enumerate() {
            assert_eq!(byte_at(source, index), expected);
        }
    }
}
