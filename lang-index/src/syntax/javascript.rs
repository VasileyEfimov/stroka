use super::*;

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    match node.kind() {
        "function_declaration"
        | "generator_function_declaration"
        | "method_definition"
        | "class_declaration" => {
            let Some(name) = field(node, "name") else {
                return true;
            };
            let kind = match node.kind() {
                "class_declaration" => "class",
                "method_definition" if raw(name, src) == "constructor" => "constructor",
                "method_definition" => "method",
                _ => "function",
            };
            if let Some(d) = unit.emit(node, name, kind, unit.owner(node), true)
                && kind == "class"
                && let Some(heritage) = node
                    .named_children(&mut node.walk())
                    .find(|n| n.kind() == "class_heritage")
            {
                d.bases.push(type_name(heritage, src));
            }
        }
        "variable_declarator" | "field_definition" | "pair" | "assignment_expression" => {
            let Some(name) = field(node, "name")
                .or_else(|| field(node, "property"))
                .or_else(|| field(node, "key"))
                .or_else(|| field(node, "left").and_then(|n| field(n, "property")))
            else {
                return true;
            };
            let value = field(node, "value").or_else(|| field(node, "right"));
            let func = value.is_some_and(is_function);
            let mut owner = unit.owner(node);
            if let Some(left) = field(node, "left").and_then(|n| field(n, "object")) {
                owner = limited(raw(left, src).trim_end_matches(".prototype"));
            }
            let kind = if func {
                if owner.is_empty() {
                    "function"
                } else {
                    "method"
                }
            } else if node.kind() == "field_definition" {
                "field"
            } else if node.kind() != "variable_declarator"
                || ancestor(node, &["statement_block", "class_body"]).is_some()
            {
                return true;
            } else if value.is_some_and(|n| n.kind() == "class") {
                "class"
            } else if node
                .parent()
                .is_some_and(|n| raw(n, src).starts_with("const "))
            {
                "const"
            } else {
                "variable"
            };
            if let Some(d) = unit.emit(node, name, kind, owner, true) {
                d.symbol.signature = d.symbol.name.clone();
                if let Some(f) = value.filter(|_| func) {
                    d.params = parameters(f, Language::JavaScript, src);
                    if let Some(args) = field(f, "parameters").or_else(|| field(f, "parameter")) {
                        let args = compact(raw(args, src));
                        d.symbol.signature = if args.starts_with('(') {
                            format!("{}{args}", d.symbol.name)
                        } else {
                            format!("{}({args})", d.symbol.name)
                        };
                    }
                }
            }
        }
        _ => (),
    }
    true
}
