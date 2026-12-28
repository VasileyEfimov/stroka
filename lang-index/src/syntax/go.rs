use super::*;

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    match node.kind() {
        "package_clause" => {
            if let Some(name) = node.named_child(0) {
                unit.symbols.package = limited(raw(name, src));
            }
            false
        }
        "type_spec" | "type_alias" => {
            let Some(name) = field(node, "name") else {
                return false;
            };
            let Some(ty) = field(node, "type") else {
                return false;
            };
            let kind = match ty.kind() {
                "interface_type" => "interface",
                "struct_type" => "struct",
                _ => "type",
            };
            if let Some(d) = unit.emit(node, name, kind, String::new(), kind != "interface") {
                // У типа в Go нет поля body: в индекс попадает только заголовок.
                d.symbol.signature = format!("type {} {kind}", d.symbol.name);
                if kind == "interface" {
                    d.bases.extend(
                        ty.named_children(&mut ty.walk())
                            .filter(|n| n.kind() == "type_elem")
                            .take(64)
                            .map(|n| limited(raw(n, src))),
                    );
                }
            }
            true
        }
        "method_elem" | "function_declaration" | "method_declaration" => {
            let Some(name) = field(node, "name") else {
                return false;
            };
            let owner = field(node, "receiver")
                .and_then(|n| n.named_child(0))
                .and_then(|n| field(n, "type"))
                .map(|ty| type_name(ty, src))
                .unwrap_or_else(|| unit.owner(node));
            let kind = if node.kind() == "function_declaration" {
                "function"
            } else {
                "method"
            };
            if let Some(decl) = unit.emit(node, name, kind, owner, field(node, "body").is_some())
                && kind == "method"
                && let Some(result) = field(node, "result")
            {
                decl.returns = if result.kind() == "parameter_list" {
                    parameter_types(result, Language::Go, src).unwrap_or_default()
                } else {
                    vec![compact(raw(result, src))]
                };
            }
            false
        }
        "field_declaration" | "var_spec" | "const_spec" => {
            let kind = match node.kind() {
                "var_spec" => "variable",
                "const_spec" => "const",
                _ => "field",
            };
            let ty = field(node, "type")
                .map(|n| type_name(n, src))
                .unwrap_or_default();
            for name in node.children_by_field_name("name", &mut node.walk()) {
                if let Some(d) = unit.emit(node, name, kind, unit.owner(node), true) {
                    d.field_type = ty.clone();
                    d.symbol.signature = compact(&format!("{} {}", d.symbol.name, ty));
                }
            }
            false
        }
        "block" | "expression_list" | "function_literal" => false,
        _ => true,
    }
}
