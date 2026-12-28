use super::*;

fn bases(node: Node<'_>, src: &str) -> Vec<String> {
    let mut result = Vec::new();
    let mut append = |list: Node<'_>| {
        result.extend(
            list.named_children(&mut list.walk())
                .filter(|n| !n.is_extra() && n.kind() != "type_arguments")
                .take(64 - result.len())
                .map(|n| type_name(n, src)),
        );
    };
    if let Some(extends) = child(node, "extends_type_clause") {
        append(extends)
    }
    if let Some(heritage) = child(node, "class_heritage") {
        if has(heritage, "extends_clause") || has(heritage, "implements_clause") {
            for clause in heritage.named_children(&mut heritage.walk()) {
                append(clause)
            }
        } else {
            append(heritage)
        }
    }
    result
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    match node.kind() {
        "function_declaration"
        | "generator_function_declaration"
        | "method_definition"
        | "class_declaration"
        | "abstract_class_declaration"
        | "interface_declaration"
        | "type_alias_declaration"
        | "enum_declaration"
        | "function_signature"
        | "method_signature"
        | "abstract_method_signature"
        | "property_signature" => {
            let Some(name) = field(node, "name") else {
                return true;
            };
            let kind = match node.kind() {
                "class_declaration" | "abstract_class_declaration" => "class",
                "interface_declaration" => "interface",
                "type_alias_declaration" => "type",
                "enum_declaration" => "enum",
                "method_signature" | "abstract_method_signature" => "method",
                "property_signature" => "field",
                "method_definition" if raw(name, src) == "constructor" => "constructor",
                "method_definition" => "method",
                _ => "function",
            };
            let concrete = !node.kind().ends_with("_signature")
                && !matches!(
                    node.kind(),
                    "abstract_class_declaration" | "interface_declaration"
                );
            if let Some(d) = unit.emit(node, name, kind, unit.owner(node), concrete)
                && matches!(kind, "class" | "interface")
            {
                d.bases = bases(node, src);
            }
        }
        "variable_declarator"
        | "public_field_definition"
        | "field_definition"
        | "pair"
        | "assignment_expression" => {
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
            } else if matches!(node.kind(), "field_definition" | "public_field_definition") {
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
