use super::*;

const TYPES: &[&str] = &[
    "class_specifier",
    "struct_specifier",
    "union_specifier",
    "enum_specifier",
];

fn simple(mut node: Node<'_>, src: &str) -> String {
    for _ in 0..32 {
        if let Some(name) = field(node, "name") {
            node = name;
        } else {
            return limited(raw(node, src));
        }
    }
    String::new()
}

fn owner(node: Node<'_>, src: &str) -> String {
    ancestor(node, TYPES)
        .and_then(|ty| {
            field(ty, "name").or_else(|| {
                let outer = ty.parent().filter(|n| n.kind() == "type_definition")?;
                field(outer, "declarator")
            })
        })
        .map(|name| simple(name, src))
        .unwrap_or_default()
}

fn pure_virtual(node: Node<'_>, src: &str) -> bool {
    (node.kind() == "function_definition" && has(node, "pure_virtual_clause"))
        || (field(node, "default_value").is_some_and(|v| raw(v, src) == "0")
            && (has(node, "virtual") || has(node, "function_declarator")))
}

fn aggregate(unit: &mut Unit<'_>, node: Node<'_>) {
    let src = unit.text;
    let (Some(name), Some(body)) = (field(node, "name"), field(node, "body")) else {
        return;
    };
    let kind = if unit.lang == Language::Cpp
        && body
            .named_children(&mut body.walk())
            .any(|decl| pure_virtual(decl, src))
    {
        "interface"
    } else {
        match node.kind() {
            "class_specifier" => "class",
            "enum_specifier" => "enum",
            _ => "struct",
        }
    };
    if let Some(d) = unit.emit(node, name, kind, owner(node, src), kind != "interface")
        && let Some(bases) = child(node, "base_class_clause")
    {
        d.bases.extend(
            bases
                .named_children(&mut bases.walk())
                .filter(|n| {
                    matches!(
                        n.kind(),
                        "type_identifier" | "qualified_identifier" | "template_type"
                    )
                })
                .take(64)
                .map(|n| simple(n, src)),
        );
    }
}

// Декларатор читаем до самого имени. В int *f() ближайший к имени
// узел — функция, а в int (*f)() — указатель на функцию.
fn declarator(unit: &mut Unit<'_>, decl: Node<'_>, mut name: Node<'_>, pure: bool) {
    let src = unit.text;
    let lang = unit.lang;
    let mut args = None;
    let mut owner = owner(decl, src);
    for _ in 0..32 {
        match name.kind() {
            "identifier" | "type_identifier" | "field_identifier" | "destructor_name"
            | "operator_name" => break,
            "qualified_identifier" => {
                if let Some(scope) = field(name, "scope") {
                    owner = simple(scope, src);
                }
            }
            "function_declarator" => args = field(name, "parameters"),
            "pointer_declarator" | "reference_declarator" | "array_declarator" => args = None,
            _ => (),
        }
        let Some(next) = field(name, "declarator")
            .or_else(|| field(name, "name"))
            .or_else(|| name.named_child(0))
        else {
            return;
        };
        name = next;
    }
    let kind = match decl.kind() {
        "type_definition" => "type",
        _ if args.is_some() && owner.is_empty() => "function",
        _ if args.is_some() && owner == raw(name, src) => "constructor",
        _ if args.is_some() => "method",
        "field_declaration" => "field",
        _ => "variable",
    };
    // В распространённом typedef struct Item { ... } Item два токена
    // указывают на один тип. Для перехода оставляем его определение.
    if kind == "type"
        && let Some(ty) = field(decl, "type")
        && field(ty, "body").is_some()
        && field(ty, "name").is_some_and(|tag| raw(tag, src) == raw(name, src))
    {
        return;
    }
    let concrete = args.is_none()
        || (!pure
            && (decl.kind() == "function_definition"
                || field(decl, "default_value").is_some_and(|v| v.kind() == "initializer_list")));
    if let Some(d) = unit.emit(decl, name, kind, owner, concrete) {
        if let Some(params) = args {
            d.params = parameter_types(params, lang, src);
            if d.params
                .as_ref()
                .is_some_and(|p| p.len() == 1 && p[0] == "void")
            {
                d.params = Some(Vec::new());
            }
        } else if let Some(ty) = field(decl, "type") {
            if field(ty, "body").is_some() {
                d.symbol.signature = format!(
                    "{} {}",
                    ty.kind().trim_end_matches("_specifier"),
                    d.symbol.name
                );
            } else {
                d.field_type = simple(ty, src);
            }
        }
    }
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    if !node.is_named() {
        return false;
    }
    // В typedef struct { ... } Item сначала идут поля, потом псевдоним.
    // Дожидаемся первого декларатора, чтобы сохранить порядок смещений.
    if let Some(parent) = node.parent()
        && matches!(
            parent.kind(),
            "declaration" | "function_definition" | "field_declaration" | "type_definition"
        )
        && field(parent, "declarator") == Some(node)
    {
        let pure = unit.lang == Language::Cpp && pure_virtual(parent, unit.text);
        if unit.interfaces_only && !pure {
            return false;
        }
        for item in parent.children_by_field_name("declarator", &mut parent.walk()) {
            declarator(unit, parent, item, pure);
            if unit.symbols.entries.len() > MAX_SYMBOLS || unit.truncated {
                break;
            }
        }
        return false;
    }
    let kind = match node.kind() {
        k if TYPES.contains(&k) => {
            aggregate(unit, node);
            return true;
        }
        "preproc_def" | "preproc_function_def" => "macro",
        "enumerator" => "const",
        "alias_declaration" => "type",
        "namespace_definition" => "module",
        "compound_statement" | "parameter_list" | "initializer_list" | "init_declarator" => {
            return false;
        }
        _ => return true,
    };
    if let Some(name) = field(node, "name") {
        unit.emit(node, name, kind, owner(node, unit.text), true);
    }
    kind == "module"
}
