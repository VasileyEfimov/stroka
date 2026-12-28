use super::*;

// В Go проверку контракта часто пишут как var _ api.Reader = (*File)(nil)
// или var _ Reader = &File{}. Это подсказка для стрелки в текущем буфере.
// При переходе соответствие всему набору методов проверяется по индексу.
fn assertion<'a>(spec: Node<'a>, src: &'a str) -> Option<(&'a str, &'a str)> {
    let contract = field(spec, "type")?;
    if raw(field(spec, "name")?, src) != "_"
        || !matches!(contract.kind(), "type_identifier" | "qualified_type")
    {
        return None;
    }
    let value = field(spec, "value")?.named_child(0)?;
    let ty = match value.kind() {
        "call_expression" => {
            let function = field(value, "function")?;
            let args = field(value, "arguments")?;
            if function.kind() != "parenthesized_expression"
                || args.named_child_count() != 1
                || args.named_child(0)?.kind() != "nil"
            {
                return None;
            }
            let pointer = function.named_child(0)?;
            if raw(field(pointer, "operator")?, src) != "*" {
                return None;
            }
            field(pointer, "operand")?
        }
        "composite_literal" => field(value, "type")?,
        "unary_expression" if raw(field(value, "operator")?, src) == "&" => {
            let literal = field(value, "operand")?;
            if literal.kind() != "composite_literal" {
                return None;
            }
            field(literal, "type")?
        }
        _ => return None,
    };
    let name = raw(ty, src);
    let base = raw(contract, src);
    (matches!(ty.kind(), "identifier" | "type_identifier") && name != base && name.len() <= 512)
        .then_some((name, base))
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    match node.kind() {
        "source_file" if unit.interfaces_only => {
            // Проверка может стоять ниже объявления. Обходим только var верхнего
            // уровня, не заглядывая в тела функций, литералы и комментарии.
            for var in node
                .named_children(&mut node.walk())
                .filter(|n| n.kind() == "var_declaration")
            {
                let vars = child(var, "var_spec_list").unwrap_or(var);
                for spec in vars.named_children(&mut vars.walk()) {
                    if let Some((name, base)) = assertion(spec, src)
                        && unit.imports.len() < MAX_SYMBOLS
                    {
                        unit.imports.insert(name.into(), limited(base));
                    }
                }
            }
            true
        }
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
            let asserted = unit.interfaces_only
                && kind != "interface"
                && unit.imports.contains_key(raw(name, src));
            if let Some(d) = unit.emit(node, name, kind, String::new(), kind != "interface") {
                if asserted {
                    d.symbol.direction = "up";
                }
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
