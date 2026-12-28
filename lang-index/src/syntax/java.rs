mod lambda;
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

fn overrides(node: Node<'_>, src: &str) -> bool {
    child(node, "modifiers").is_some_and(|mods| {
        mods.named_children(&mut mods.walk())
            .filter(|n| matches!(n.kind(), "annotation" | "marker_annotation"))
            .filter_map(|n| field(n, "name"))
            .any(|n| matches!(raw(n, src), "Override" | "java.lang.Override"))
    })
}

// Храним имена параметров отдельно от ограничений extends. Для перехода
// по Store<T> нужно связать T с аргументом конкретного наследника.
fn type_parameters(node: Node<'_>, src: &str) -> Vec<String> {
    let Some(list) = field(node, "type_parameters") else {
        return Vec::new();
    };
    list.named_children(&mut list.walk())
        .filter(|n| n.kind() == "type_parameter")
        .take(64)
        .map(|n| {
            child(n, "type_identifier")
                .map(|id| limited(raw(id, src)))
                .unwrap_or_default()
        })
        .collect()
}

fn base_arguments(base: Node<'_>, src: &str) -> Vec<String> {
    let Some(args) = child(base, "type_arguments") else {
        return Vec::new();
    };
    args.named_children(&mut args.walk())
        .filter(|n| !n.is_extra())
        .take(64)
        .map(|n| type_name(n, src))
        .collect()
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
                // В одной декларации могут быть несколько полей с лямбдами.
                // Сохраняем их между именами полей в порядке исходника.
                if let Some(value) = field(var, "value") {
                    lambda::collect(unit, value);
                }
            }
            return false;
        }
        "block" | "constructor_body" => {
            lambda::collect(unit, node);
            return false;
        }
        _ => return true,
    };
    let Some(name) = field(node, "name") else {
        return false;
    };
    let has_members = matches!(kind, "class" | "interface" | "enum" | "record");
    let hidden = kind == "method" && modifier(node, &["private", "static"]);
    let concrete = kind != "interface"
        && field(node, "body").is_some()
        && !modifier(node, &["abstract"])
        && !hidden;
    let mut types = Vec::new();
    if let Some(parent) = field(node, "superclass")
        .and_then(|n| n.named_children(&mut n.walk()).find(|ty| !ty.is_extra()))
    {
        types.push(parent);
    }
    for item in node
        .named_children(&mut node.walk())
        .filter(|n| matches!(n.kind(), "super_interfaces" | "extends_interfaces"))
    {
        if let Some(list) = child(item, "type_list") {
            types.extend(
                list.named_children(&mut list.walk())
                    .filter(|n| !n.is_extra())
                    .take(64 - types.len()),
            );
        }
    }
    let bases = types.iter().map(|n| reference(unit, *n)).collect();
    let arrows = unit.interfaces_only;
    if let Some(decl) = unit.emit(node, name, kind, unit.owner(node), concrete) {
        decl.bases = bases;
        decl.hidden = hidden;
        if has_members {
            decl.type_parameters = type_parameters(node, src);
            // Сохраняем позиции и для необобщённых соседей, только если
            // есть хотя бы одна подстановка в списке базовых типов.
            if types.iter().any(|n| n.kind() == "generic_type") {
                decl.base_arguments = types.iter().map(|n| base_arguments(*n, src)).collect();
                if decl.base_arguments.iter().all(Vec::is_empty) {
                    decl.base_arguments.clear();
                }
            }
        }
        if arrows && kind == "method" && !hidden && overrides(node, src) {
            decl.symbol.direction = "up";
        }
        if kind == "method"
            && let Some(result) = field(node, "type")
        {
            decl.returns.push(type_name(result, src));
        }
    }
    if !has_members && let Some(body) = field(node, "body") {
        lambda::collect(unit, body);
    }
    has_members
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn substitutions_follow_declared_bases() {
        let src = "package demo; interface Store<K, V extends Number> {}
            class Record<T> extends Base implements Ready, Store<String, T> {}";
        let (file, _) = Analyzer::default().parse("Record.java", src, None).unwrap();
        let store = &file.entries[0];
        assert_eq!(store.type_parameters, ["K", "V"]);
        assert!(store.base_arguments.is_empty());
        let record = &file.entries[1];
        assert_eq!(record.type_parameters, ["T"]);
        assert_eq!(record.bases, ["demo.Base", "demo.Ready", "demo.Store"]);
        assert_eq!(record.base_arguments, [vec![], vec![], vec!["String", "T"]]);
    }
}
