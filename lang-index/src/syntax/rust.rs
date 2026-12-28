use super::*;

// Для impl<T> api::Store<T> for model::Local<T> нужны именно токены
// Store и Local. Так совпадут и имена типов, и позиции перехода.
fn type_id(mut node: Node<'_>) -> Option<Node<'_>> {
    for _ in 0..32 {
        node = match node.kind() {
            "generic_type" | "reference_type" | "pointer_type" => field(node, "type")?,
            "scoped_type_identifier" => field(node, "name")?,
            "type_identifier" | "primitive_type" => return Some(node),
            _ => return None,
        };
    }
    None
}

fn owner(node: Node<'_>, src: &str) -> (String, bool) {
    let Some(parent) = ancestor(
        node,
        &[
            "trait_item",
            "impl_item",
            "struct_item",
            "enum_item",
            "union_item",
            "enum_variant",
        ],
    ) else {
        return (String::new(), false);
    };
    let name = if parent.kind() == "impl_item" {
        field(parent, "type").and_then(type_id)
    } else {
        field(parent, "name")
    };
    (
        name.map(|n| limited(raw(n, src))).unwrap_or_default(),
        parent.kind() == "trait_item",
    )
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    if node.kind() == "impl_item" {
        if let Some(base) = field(node, "trait").and_then(type_id)
            && let Some(name) = field(node, "type").and_then(type_id)
            && let Some(d) = unit.emit(node, name, "impl", String::new(), true)
        {
            d.bases.push(limited(raw(base, src)));
        }
        return true;
    }
    let kind = match node.kind() {
        "trait_item" => "interface",
        "struct_item" | "union_item" => "struct",
        "enum_item" => "enum",
        "mod_item" => "module",
        "macro_definition" => "macro",
        "type_item" | "associated_type" => "type",
        "field_declaration" => "field",
        "static_item" => "variable",
        "const_item" | "enum_variant" => "const",
        "function_item" | "function_signature_item" => "function",
        "block" | "macro_invocation" | "use_declaration" => return false,
        _ => return true,
    };
    let Some(name) = field(node, "name") else {
        return true;
    };
    let (owner, in_trait) = owner(node, src);
    let kind = if kind == "function" && !owner.is_empty() {
        "method"
    } else {
        kind
    };
    let concrete = !in_trait && !matches!(node.kind(), "function_signature_item" | "trait_item");
    if let Some(d) = unit.emit(node, name, kind, owner, concrete) {
        if kind == "interface"
            && let Some(bounds) = field(node, "bounds")
        {
            d.bases.extend(
                bounds
                    .named_children(&mut bounds.walk())
                    .filter_map(type_id)
                    .take(64)
                    .map(|n| limited(raw(n, src))),
            );
        }
        if kind == "method"
            && let Some(args) = field(node, "parameters")
            && has(args, "self_parameter")
            && let Some(params) = &mut d.params
            && !params.is_empty()
        {
            params.remove(0);
        }
        if let Some(ty) = field(node, "type").and_then(type_id) {
            d.field_type = limited(raw(ty, src));
        }
    }
    matches!(kind, "interface" | "struct" | "enum" | "module") || node.kind() == "enum_variant"
}
