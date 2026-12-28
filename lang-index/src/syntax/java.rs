use super::*;

// Квалифицируем базовый тип до записи. Одноимённые интерфейсы из разных
// пакетов не должны получать одинаковый список реализаций.
fn reference(unit: &Unit<'_>, node: Node<'_>) -> String {
    let name = compact(raw(node, unit.text).split('<').next().unwrap_or_default());
    if let Some(full) = unit.imports.get(&name) {
        full.clone()
    } else if name.contains('.') || unit.symbols.package.is_empty() {
        name
    } else {
        format!("{}.{}", unit.symbols.package, name)
    }
}

fn modifier(node: Node<'_>, names: &[&str]) -> bool {
    node.named_child(0)
        .filter(|n| n.kind() == "modifiers")
        .is_some_and(|mods| {
            mods.children(&mut mods.walk())
                .any(|n| names.contains(&n.kind()))
        })
}

pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    let kind = match node.kind() {
        "package_declaration" => {
            if let Some(name) = node.named_child(0) {
                unit.symbols.package = limited(raw(name, src));
            }
            return false;
        }
        "import_declaration" => {
            if let Some(path) = node.named_child(0) {
                let full = raw(path, src);
                if let Some((_, name)) = full.rsplit_once('.') {
                    unit.imports.insert(limited(name), limited(full));
                }
            }
            return false;
        }
        "class_declaration" => "class",
        "interface_declaration" | "annotation_type_declaration" => "interface",
        "enum_declaration" => "enum",
        "record_declaration" => "record",
        "method_declaration" => "method",
        "constructor_declaration" | "compact_constructor_declaration" => "constructor",
        "field_declaration" | "constant_declaration" => {
            let ty = field(node, "type")
                .map(|n| type_name(n, src))
                .unwrap_or_default();
            for var in node.children_by_field_name("declarator", &mut node.walk()) {
                let Some(name) = field(var, "name") else {
                    continue;
                };
                if let Some(d) = unit.emit(node, name, "field", unit.owner(node), true) {
                    d.field_type = ty.clone();
                    d.symbol.signature = compact(&format!("{ty} {}", d.symbol.name));
                }
            }
            return false;
        }
        "block" | "constructor_body" => return false,
        _ => return true,
    };
    let Some(name) = field(node, "name") else {
        return false;
    };
    let has_members = matches!(kind, "class" | "interface" | "enum" | "record");
    let concrete = kind != "interface"
        && field(node, "body").is_some()
        && !modifier(node, &["abstract"])
        && !(kind == "method" && modifier(node, &["private", "static"]));
    let mut bases = Vec::new();
    if let Some(parent) = field(node, "superclass").and_then(|n| n.named_child(0)) {
        bases.push(reference(unit, parent));
    }
    for item in node
        .named_children(&mut node.walk())
        .filter(|n| matches!(n.kind(), "super_interfaces" | "extends_interfaces"))
    {
        if let Some(list) = item.named_child(0) {
            for ty in list.named_children(&mut list.walk()).take(64) {
                bases.push(reference(unit, ty));
            }
        }
    }
    if let Some(decl) = unit.emit(node, name, kind, unit.owner(node), concrete) {
        decl.bases = bases;
        if kind == "method"
            && let Some(result) = field(node, "type")
        {
            decl.returns.push(type_name(result, src));
        }
    }
    has_members
}
