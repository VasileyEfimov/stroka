use super::*;
use tree_sitter::{InputEdit, Point, Tree};

// kotlin-ng может поглотить следующий класс в ERROR после interface A { fun f() }.
// Только в этом случае один раз разбираем с явным разделителем перед скобкой
// из дерева. Скобки внутри строк и комментариев в поиске не участвуют.
pub(super) fn parse(parser: &mut Parser, text: &str) -> Option<Tree> {
    let tree = parser.parse(text, None)?;
    let root = tree.root_node();
    if !root.has_error() {
        return Some(tree);
    }
    let brace = root
        .named_children(&mut root.walk())
        .filter(|n| n.is_error() && has(*n, "interface") && has(*n, "function_declaration"))
        .find_map(|n| child(n, "}").filter(|b| b.end_byte() < n.end_byte()));
    let Some(brace) = brace else {
        return Some(tree);
    };
    let byte = brace.start_byte();
    let point = brace.start_position();
    drop(tree);
    let mut fixed = String::with_capacity(text.len() + 1);
    fixed.push_str(&text[..byte]);
    fixed.push(';');
    fixed.push_str(&text[byte..]);
    let mut tree = parser.parse(&fixed, None)?;
    // Убираем временный байт из координат дерева до расчёта смещений UTF-16.
    tree.edit(&InputEdit {
        start_byte: byte,
        old_end_byte: byte + 1,
        new_end_byte: byte,
        start_position: point,
        old_end_position: Point::new(point.row, point.column + 1),
        new_end_position: point,
    });
    Some(tree)
}

fn user_type(node: Node<'_>, src: &str) -> Option<String> {
    let ty = child(node, "user_type")
        .or_else(|| child(node, "nullable_type").and_then(|n| child(n, "user_type")))?;
    ty.named_children(&mut ty.walk())
        .filter(|n| n.kind() == "identifier")
        .last()
        .map(|n| limited(raw(n, src)))
}

fn base(node: Node<'_>, src: &str) -> Option<String> {
    let specifier = child(node, "constructor_invocation")
        .or_else(|| child(node, "explicit_delegation"))
        .unwrap_or(node);
    user_type(specifier, src)
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    let kind = match node.kind() {
        "package_header" => {
            if let Some(name) = child(node, "qualified_identifier") {
                unit.symbols.package = limited(raw(name, src));
            }
            return false;
        }
        "class_declaration" if has(node, "interface") => "interface",
        "class_declaration" if has(node, "enum_class_body") => "enum",
        "class_declaration" | "object_declaration" => "class",
        "type_alias" => "type",
        "enum_entry" => "const",
        "function_declaration" => "function",
        "class_parameter" if has(node, "val") || has(node, "var") => "field",
        "property_declaration" => "variable",
        "block" | "lambda_literal" | "anonymous_initializer" => return false,
        _ => return true,
    };
    let binding = child(node, "variable_declaration").unwrap_or(node);
    let Some(name) = field(node, "name").or_else(|| child(binding, "identifier")) else {
        return true;
    };
    let parent = ancestor(node, &["class_declaration", "object_declaration"]);
    let mut owner = parent
        .and_then(|n| field(n, "name"))
        .map(|n| limited(raw(n, src)))
        .unwrap_or_default();
    if kind == "function" && owner.is_empty() {
        // У функции-расширения тип получателя стоит перед именем.
        if let Some(receiver) =
            child(node, "user_type").filter(|n| n.end_byte() <= name.start_byte())
        {
            owner = limited(raw(receiver, src));
        }
    }
    let kind = match kind {
        "function" if !owner.is_empty() => "method",
        "variable" if !owner.is_empty() => "field",
        _ => kind,
    };
    let body = child(node, "class_body")
        .or_else(|| child(node, "function_body"))
        .or_else(|| child(node, "enum_class_body"));
    let concrete = match kind {
        "interface" => false,
        "method" => body.is_some() && !parent.is_some_and(|p| has(p, "interface")),
        "class" => !child(node, "modifiers")
            .and_then(|n| child(n, "inheritance_modifier"))
            .is_some_and(|n| has(n, "abstract")),
        _ => true,
    };
    if let Some(d) = unit.emit(node, name, kind, owner, concrete) {
        if let Some(body) = body {
            d.symbol.signature = compact(&src[node.start_byte()..body.start_byte()]);
        }
        if let Some(bases) = child(node, "delegation_specifiers") {
            d.bases.extend(
                bases
                    .named_children(&mut bases.walk())
                    .filter_map(|n| base(n, src))
                    .take(64),
            );
        }
        if let Some(params) = child(node, "function_value_parameters") {
            let types: Vec<_> = params
                .named_children(&mut params.walk())
                .filter(|n| n.kind() == "parameter")
                .take(65)
                .map(|p| user_type(p, src).unwrap_or_default())
                .collect();
            d.params = (types.len() <= 64).then_some(types);
        }
        if matches!(kind, "variable" | "field") {
            d.field_type = user_type(binding, src).unwrap_or_default();
        }
    }
    matches!(kind, "interface" | "class" | "enum")
}
