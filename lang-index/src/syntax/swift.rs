use super::*;

fn identifier(node: Node<'_>) -> Option<Node<'_>> {
    match node.kind() {
        "user_type" => node
            .named_children(&mut node.walk())
            .filter(|n| n.kind() == "type_identifier")
            .last(),
        "pattern" => field(node, "bound_identifier"),
        _ => Some(node),
    }
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    let kind = match node.kind() {
        "protocol_declaration" => "interface",
        "class_declaration" if has(node, "extension") => "impl",
        "class_declaration" if has(node, "struct") => "struct",
        "class_declaration" if has(node, "enum") => "enum",
        "class_declaration" => "class",
        "enum_entry" => "const",
        "typealias_declaration" | "associatedtype_declaration" => "type",
        "property_declaration" | "protocol_property_declaration" => "variable",
        "function_declaration" | "protocol_function_declaration" => "function",
        "init_declaration" | "deinit_declaration" | "statements" | "function_body" => return false,
        _ => return true,
    };
    let parent = ancestor(node, &["class_declaration", "protocol_declaration"]);
    let owner = parent
        .and_then(|n| field(n, "name"))
        .and_then(identifier)
        .map(|n| limited(raw(n, src)))
        .unwrap_or_default();
    let kind = match kind {
        "function" if !owner.is_empty() => "method",
        "variable" if !owner.is_empty() => "field",
        _ => kind,
    };
    if matches!(kind, "variable" | "field" | "const") {
        for binding in node.children_by_field_name("name", &mut node.walk()) {
            if let Some(name) = identifier(binding)
                && let Some(d) = unit.emit(node, name, kind, owner.clone(), true)
                && let Some(ty) = binding
                    .next_named_sibling()
                    .filter(|n| n.kind() == "type_annotation")
                    .and_then(|n| field(n, "name"))
                    .and_then(identifier)
            {
                d.field_type = limited(raw(ty, src));
            }
        }
        return false;
    }
    let Some(name) = field(node, "name").and_then(identifier) else {
        return true;
    };
    if kind == "impl" && !has(node, "inheritance_specifier") {
        return true;
    }
    let concrete = !matches!(
        node.kind(),
        "protocol_declaration" | "protocol_function_declaration"
    );
    if let Some(d) = unit.emit(node, name, kind, owner, concrete) {
        if matches!(kind, "method" | "function") {
            let params: Vec<_> = node
                .named_children(&mut node.walk())
                .filter(|n| n.kind() == "parameter")
                .take(65)
                .map(|p| {
                    child(p, "user_type")
                        .and_then(identifier)
                        .map(|id| limited(raw(id, src)))
                        .unwrap_or_default()
                })
                .collect();
            d.params = (params.len() <= 64).then_some(params);
        } else {
            d.bases.extend(
                node.named_children(&mut node.walk())
                    .filter(|n| n.kind() == "inheritance_specifier")
                    .filter_map(|n| field(n, "inherits_from"))
                    .filter_map(identifier)
                    .take(64)
                    .map(|n| limited(raw(n, src))),
            );
        }
    }
    matches!(kind, "class" | "struct" | "enum" | "interface" | "impl")
}
