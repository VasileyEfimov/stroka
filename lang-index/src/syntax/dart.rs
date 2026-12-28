use super::*;

const TYPES: &[&str] = &[
    "class_declaration",
    "enum_declaration",
    "mixin_declaration",
    "extension_declaration",
];

fn type_id(node: Node<'_>, src: &str) -> Option<String> {
    node.named_children(&mut node.walk())
        .filter(|n| n.kind() == "type_identifier")
        .last()
        .map(|n| limited(raw(n, src)))
}

fn parameters_list(args: Node<'_>, src: &str) -> Option<Vec<String>> {
    let optional = child(args, "optional_formal_parameters");
    let mut params = Vec::new();
    for list in std::iter::once(args).chain(optional) {
        for arg in list
            .named_children(&mut list.walk())
            .filter(|n| n.kind() == "formal_parameter")
        {
            if params.len() == 64 {
                return None;
            }
            params.push(
                child(arg, "type")
                    .and_then(|ty| type_id(ty, src))
                    .unwrap_or_default(),
            );
        }
    }
    Some(params)
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    let kind = match node.kind() {
        "class_declaration" if has(node, "abstract") || has(node, "interface") => "interface",
        "class_declaration" | "mixin_declaration" => "class",
        "extension_declaration" | "type_alias" => "type",
        "enum_declaration" => "enum",
        "enum_entry" => "const",
        "initialized_identifier" | "static_final_declaration" => "variable",
        "constructor_signature" | "factory_constructor_signature" => "constructor",
        "getter_signature" | "setter_signature" => "field",
        "function_signature" => "function",
        "function_body" | "initializers" | "block" | "formal_parameter_list" => return false,
        _ => return true,
    };
    let Some(name) = node
        .children_by_field_name("name", &mut node.walk())
        .last()
        .or_else(|| child(node, "type_identifier"))
    else {
        return true;
    };
    let owner = ancestor(node, TYPES)
        .and_then(|ty| {
            field(ty, "class")
                .and_then(|n| type_id(n, src))
                .or_else(|| field(ty, "name").map(|n| limited(raw(n, src))))
        })
        .unwrap_or_default();
    let kind = match kind {
        "function" if !owner.is_empty() => "method",
        "variable" if !owner.is_empty() => "field",
        _ => kind,
    };
    let concrete = kind != "interface"
        && (kind != "method" || ancestor(node, &["method_declaration"]).is_some());
    if let Some(d) = unit.emit(node, name, kind, owner, concrete) {
        if TYPES.contains(&node.kind()) {
            let superclass = field(node, "superclass");
            let mixins = superclass
                .and_then(|n| child(n, "mixins"))
                .or_else(|| child(node, "mixins"));
            for list in [superclass, mixins, field(node, "interfaces")]
                .into_iter()
                .flatten()
            {
                d.bases.extend(
                    list.named_children(&mut list.walk())
                        .filter(|n| n.kind() == "type")
                        .filter_map(|ty| type_id(ty, src))
                        .take(64 - d.bases.len()),
                );
            }
        }
        if let Some(args) = field(node, "parameters") {
            d.params = parameters_list(args, src);
        }
        if matches!(kind, "variable" | "field") {
            let ty = field(node, "return_type").or_else(|| {
                let decl = ancestor(node, &["declaration", "top_level_variable_declaration"])?;
                child(decl, "type")
            });
            d.field_type = ty.and_then(|n| type_id(n, src)).unwrap_or_default();
        }
    }
    TYPES.contains(&node.kind())
}
