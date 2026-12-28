use super::*;

// Простые имена типов достаточны для явного наследования. Аргументы
// обобщённых типов и промежуточные имена модулей не являются базами.
fn base(mut node: Node<'_>, src: &str) -> String {
    for _ in 0..16 {
        let next = match node.kind() {
            "attribute" => field(node, "attribute"),
            "subscript" => field(node, "value"),
            "qualified_name" | "scope_resolution" => {
                child(node, "name").or_else(|| field(node, "name"))
            }
            "superclass" => node.named_child(0),
            _ => None,
        };
        let Some(n) = next else { break };
        node = n;
    }
    limited(raw(node, src))
}

fn bases(node: Node<'_>, src: &str) -> Vec<String> {
    let mut result = Vec::new();
    if let Some(parent) = field(node, "superclass") {
        result.push(base(parent, src));
    }
    for list in node.named_children(&mut node.walk()).filter(|n| {
        matches!(
            n.kind(),
            "argument_list" | "base_clause" | "class_interface_clause"
        )
    }) {
        result.extend(
            list.named_children(&mut list.walk())
                .filter(|n| !n.is_extra() && n.kind() != "keyword_argument")
                .take(64 - result.len())
                .map(|n| base(n, src)),
        );
    }
    result
}

fn lua(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let (name, func) = match node.kind() {
        "function_declaration" => (field(node, "name"), Some(node)),
        "assignment_statement" => (
            child(node, "variable_list").and_then(|l| field(l, "name")),
            child(node, "expression_list")
                .and_then(|l| field(l, "value"))
                .filter(|v| v.kind() == "function_definition"),
        ),
        _ => return true,
    };
    if let Some(name) = name {
        let owner = field(name, "table")
            .map(|v| limited(raw(v, unit.text)))
            .unwrap_or_default();
        let kind = if func.is_none() {
            "variable"
        } else if owner.is_empty() {
            "function"
        } else {
            "method"
        };
        let id = field(name, "method")
            .or_else(|| field(name, "field"))
            .unwrap_or(name);
        let src = unit.text;
        if id.kind() == "identifier"
            && let Some(d) = unit.emit(node, id, kind, owner, true)
        {
            d.symbol.signature = d.symbol.name.clone();
            if let Some(f) = func {
                d.params = parameters(f, Language::Lua, src);
                if let Some(args) = field(f, "parameters") {
                    d.symbol.signature.push_str(&compact(raw(args, src)))
                }
            }
        }
    }
    false
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    if unit.lang == Language::Lua {
        return lua(unit, node);
    }
    let src = unit.text;
    let kind = match node.kind() {
        "class_definition" | "class" | "class_declaration" => "class",
        "module" if unit.lang == Language::Ruby => "module",
        "trait_declaration" | "interface_declaration" => "interface",
        "enum_declaration" => "enum",
        "method" | "singleton_method" | "method_declaration" => "method",
        "function_definition" => "function",
        "assignment" | "variable_assignment" => "variable",
        "property_element" => "field",
        "const_element" => "const",
        _ => return true,
    };
    let Some(mut name) = field(node, "name")
        .or_else(|| field(node, "left"))
        .or_else(|| child(node, "name"))
    else {
        return true;
    };
    if name.kind() == "variable_name" && unit.lang == Language::Php {
        let Some(ident) = child(name, "name") else {
            return false;
        };
        name = ident;
    }
    if kind == "variable" && !matches!(name.kind(), "identifier" | "constant" | "variable_name") {
        return false;
    }
    let owner = unit.owner(node);
    let kind = match kind {
        "function" if !owner.is_empty() => "method",
        "variable" if name.kind() == "constant" => "const",
        "variable" if !owner.is_empty() => "field",
        _ => kind,
    };
    let is_type = matches!(kind, "interface" | "class" | "module" | "enum");
    let concrete = kind != "interface"
        && !has(node, "abstract_modifier")
        && !(unit.lang == Language::Php && kind == "method" && field(node, "body").is_none());
    let python = unit.lang == Language::Python;
    if let Some(d) = unit.emit(node, name, kind, owner, concrete) {
        if is_type {
            d.bases = bases(node, src);
        } else if matches!(kind, "variable" | "const" | "field") {
            d.symbol.signature = d.symbol.name.clone();
            if let Some(ty) = field(node, "type") {
                d.field_type = limited(raw(ty, src));
            }
        } else if python
            && kind == "method"
            && let Some(args) = field(node, "parameters")
            && args
                .named_child(0)
                .is_some_and(|p| matches!(raw(p, src), "self" | "cls"))
            && let Some(params) = &mut d.params
            && !params.is_empty()
        {
            params.remove(0);
        }
    }
    is_type
}
