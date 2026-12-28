use super::*;

// В индекс попадают только имена. Не сохраняем тела процедур, содержимое
// атрибутов формы, значения CSS и текст запросов.
pub(super) fn visit(unit: &mut Unit<'_>, node: Node<'_>) -> bool {
    let src = unit.text;
    let (kind, name, owner) = match unit.lang {
        Language::Html => match node.kind() {
            "attribute" => {
                let Some(attr) = child(node, "attribute_name") else {
                    return false;
                };
                if !raw(attr, src).eq_ignore_ascii_case("id") {
                    return false;
                }
                let value = child(node, "attribute_value").or_else(|| {
                    child(node, "quoted_attribute_value").and_then(|n| child(n, "attribute_value"))
                });
                ("id", value, String::new())
            }
            "start_tag" | "self_closing_tag" => {
                let tag = child(node, "tag_name").filter(|n| raw(*n, src).contains('-'));
                ("tag", tag, String::new())
            }
            _ => return true,
        },
        Language::Css => match node.kind() {
            "id_name" => ("selector", Some(node), String::new()),
            "class_name" => ("class", Some(node), String::new()),
            "property_name" if raw(node, src).starts_with("--") => {
                ("variable", Some(node), String::new())
            }
            "keyframes_name" => ("animation", Some(node), String::new()),
            _ => return true,
        },
        Language::Sql => {
            let kind = match node.kind() {
                "create_table" => "table",
                "create_view" | "create_materialized_view" => "view",
                "create_function" => "function",
                "create_procedure" => "procedure",
                "create_type" => "type",
                "create_schema" => "schema",
                "create_index" => "index",
                "column_definition" => "column",
                _ => return true,
            };
            let object = child(node, "object_reference");
            let (name, parent) = match kind {
                "schema" => (child(node, "identifier"), None),
                "index" => (field(node, "column"), object.and_then(|n| field(n, "name"))),
                "column" => (
                    field(node, "name"),
                    ancestor(node, &["create_table"])
                        .and_then(|t| child(t, "object_reference"))
                        .and_then(|n| field(n, "name")),
                ),
                _ => (
                    object.and_then(|n| field(n, "name")),
                    object.and_then(|n| field(n, "schema")),
                ),
            };
            (
                kind,
                name,
                parent.map(|n| limited(raw(n, src))).unwrap_or_default(),
            )
        }
        _ => return false,
    };
    if let Some(name) = name {
        unit.emit(name, name, kind, owner, true);
    }
    matches!(kind, "table" | "tag")
}

pub(super) fn html_reference<'a>(
    node: Node<'_>,
    src: &'a str,
    byte: usize,
) -> Option<(&'a str, &'static str)> {
    let attr = ancestor(node, &["attribute"])?;
    let name = raw(child(attr, "attribute_name")?, src);
    let value = raw(node, src);
    if name.eq_ignore_ascii_case("class") {
        let at = byte.checked_sub(node.start_byte())?;
        let left = value
            .get(..at)?
            .rsplit_once(char::is_whitespace)
            .map_or(0, |(_, word)| at - word.len());
        let right = value
            .get(at..)?
            .find(char::is_whitespace)
            .map_or(value.len(), |p| at + p);
        return (left < right).then(|| (&value[left..right], "class"));
    }
    if name.eq_ignore_ascii_case("href") {
        return Some((value.strip_prefix('#')?, "id"));
    }
    if name.eq_ignore_ascii_case("for") || name.eq_ignore_ascii_case("id") {
        return Some((value, "id"));
    }
    None
}
