use super::*;

const TYPES: &[&str] = &[
    "class_declaration",
    "record_declaration",
    "struct_declaration",
    "interface_declaration",
    "enum_declaration",
];

fn type_id(mut node: Node<'_>, src: &str) -> String {
    for _ in 0..32 {
        let next = match node.kind() {
            "generic_name" => node.named_child(0),
            "qualified_name" | "alias_qualified_name" => field(node, "name"),
            "primary_constructor_base_type" | "nullable_type" => field(node, "type"),
            _ => return limited(raw(node, src)),
        };
        let Some(next) = next else { break };
        node = next;
    }
    String::new()
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    let kind = match node.kind() {
        "file_scoped_namespace_declaration" | "namespace_declaration" => {
            if let Some(name) = field(node, "name") {
                unit.symbols.package = limited(raw(name, src));
            }
            return true;
        }
        "class_declaration" => "class",
        "record_declaration" => "record",
        "struct_declaration" => "struct",
        "interface_declaration" => "interface",
        "enum_declaration" => "enum",
        "enum_member_declaration" => "const",
        "delegate_declaration" => "type",
        "method_declaration" => "method",
        "constructor_declaration" => "constructor",
        "property_declaration" | "event_declaration" => "field",
        "variable_declarator"
            if ancestor(node, &["field_declaration", "event_field_declaration"]).is_some() =>
        {
            "field"
        }
        // Только позиционные параметры record автоматически создают свойства.
        "parameter"
            if node
                .parent()
                .and_then(|n| n.parent())
                .is_some_and(|p| p.kind() == "record_declaration") =>
        {
            "field"
        }
        "block" | "arrow_expression_clause" | "global_statement" => return false,
        _ => return true,
    };
    let Some(name) = field(node, "name") else {
        return true;
    };
    let parent = ancestor(node, TYPES);
    let owner = parent
        .and_then(|n| field(n, "name"))
        .map(|n| limited(raw(n, src)))
        .unwrap_or_default();
    let concrete = match kind {
        "interface" => false,
        "method" => {
            field(node, "body").is_some()
                && !parent.is_some_and(|n| n.kind() == "interface_declaration")
        }
        "class" | "record" => !node
            .named_children(&mut node.walk())
            .any(|n| n.kind() == "modifier" && has(n, "abstract")),
        _ => true,
    };
    let decl = if node.kind() == "variable_declarator" {
        node.parent().unwrap_or(node)
    } else {
        node
    };
    if let Some(d) = unit.emit(decl, name, kind, owner, concrete) {
        if let Some(bases) = child(node, "base_list") {
            d.bases.extend(
                bases
                    .named_children(&mut bases.walk())
                    .filter(|n| !n.is_extra())
                    .take(64)
                    .map(|n| type_id(n, src)),
            );
        }
        if kind == "field"
            && let Some(ty) = field(decl, "type")
        {
            d.field_type = type_id(ty, src);
        }
    }
    TYPES.contains(&node.kind())
}
