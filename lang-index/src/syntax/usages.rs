use super::*;
use std::collections::HashMap;

// Имена свойств могут передаваться как значения, например obj.save и
// Store::save. У свободной функции дополнительно проверяем роль в дереве:
// одноимённый параметр, строка и комментарий сами по себе не являются вызовами.
pub(super) fn reference(id: Node<'_>, member: bool) -> bool {
    let Some(parent) = id.parent() else {
        return false;
    };
    member
        || match parent.kind() {
            "call" | "call_expression" | "function_call_expression" | "invocation_expression" => {
                field(parent, "function")
                    .or_else(|| field(parent, "method"))
                    .or_else(|| parent.named_child(0))
                    == Some(id)
            }
            "method_invocation"
            | "member_call_expression"
            | "function_call"
            | "jsx_self_closing_element"
            | "jsx_opening_element" => field(parent, "name") == Some(id),
            "generic_function" => field(parent, "function") == Some(id),
            "assignment" | "assignment_expression" => field(parent, "right") == Some(id),
            "variable_declarator" | "let_declaration" => field(parent, "value") == Some(id),
            "argument_list" | "arguments" | "return_statement" | "command_name" => true,
            _ => false,
        }
}

// Для длинных строк ограничиваем и чтение, и выдачу. Фрагмент виден
// только при поиске использований и в снимок объявлений не записывается.
fn snippet(text: &str, id: Node<'_>) -> String {
    let left = text.ceil_char_boundary(id.start_byte().saturating_sub(100));
    let right = text.floor_char_boundary((id.end_byte() + 180).min(text.len()));
    let before = text[left..id.start_byte()]
        .rsplit('\n')
        .next()
        .unwrap_or("");
    let after = text[id.end_byte()..right].split('\n').next().unwrap_or("");
    text[id.start_byte() - before.len()..id.end_byte() + after.len()]
        .trim()
        .to_owned()
}

fn scope(node: Node<'_>) -> bool {
    matches!(
        node.kind(),
        "block"
            | "statement_block"
            | "class_body"
            | "compound_statement"
            | "function_definition"
            | "function_declaration"
            | "function_item"
            | "method_declaration"
            | "method_definition"
            | "method"
            | "constructor_declaration"
            | "arrow_function"
            | "lambda_expression"
    )
}

impl Analyzer {
    pub(crate) fn usages(
        &mut self,
        path: &str,
        text: &str,
        name: &str,
        mut visit: impl FnMut(Target, Symbol) -> bool,
    ) -> Result<()> {
        let (unit, tree) = self.analyze(path, text, false)?;
        let root = tree.root_node();
        let imports = target::imports(root, &unit);
        let mut cursor = root.walk();
        let (mut byte, mut start) = (0, 0);
        // При повторяющихся вызовах не обходим тело функции от начала
        // для каждого имени. Из блока выходим с прежними типами переменных.
        let mut local = HashMap::new();
        let mut scopes = Vec::new();
        loop {
            let id = cursor.node();
            if scope(id) {
                scopes.push(HashMap::new());
            }
            target::bind_node(&unit, id, |key, value| {
                if let Some(changes) = scopes.last_mut() {
                    changes
                        .entry(key.clone())
                        .or_insert_with(|| local.get(&key).cloned());
                }
                local.insert(key, value);
            });
            if cursor.goto_first_child() {
                continue;
            }
            let token = raw(id, text);
            if id.is_named()
                && (matches!(id.kind(), "identifier" | "name" | "word")
                    || id.kind().ends_with("_identifier"))
                && token.len() <= 512
                && (token == name
                    || imports
                        .get(token)
                        .is_some_and(|(original, _)| original == name))
            {
                start += text[byte..id.start_byte()].encode_utf16().count();
                byte = id.start_byte();
                if let Some(reference) =
                    target::resolve(&unit, id, byte, start, Some(&local), &imports)
                    && reference.callable
                    && reference.declaration.is_none()
                    && reference.name == name
                    && !visit(
                        reference,
                        Symbol {
                            name: token.to_owned(),
                            kind: "usage".into(),
                            line: id.start_position().row + 1,
                            start,
                            end: start + token.encode_utf16().count(),
                            signature: snippet(text, id),
                            ..Default::default()
                        },
                    )
                {
                    return Ok(());
                }
            }
            loop {
                if scope(cursor.node())
                    && let Some(changes) = scopes.pop()
                {
                    for (key, previous) in changes {
                        if let Some(value) = previous {
                            local.insert(key, value);
                        } else {
                            local.remove(&key);
                        }
                    }
                }
                if cursor.goto_next_sibling() {
                    break;
                }
                if !cursor.goto_parent() {
                    return Ok(());
                }
            }
        }
    }
}
