//! Извлекаем лямбду только при наличии целевого типа в синтаксическом дереве.
//! Привязка типа к единственному абстрактному методу выполняется при переходе.
use super::*;

// Поиск в ближайшей области видимости ограничен, чтобы файл с тысячами
// присваиваний не заставлял перечитывать все предыдущие объявления.
const LOOKUP_LIMIT: usize = 256;

struct Local<'tree> {
    scope: Node<'tree>,
    name: Node<'tree>,
    ty: Node<'tree>,
}

fn declares(node: Node<'_>, name: &str, src: &str) -> bool {
    node.children_by_field_name("declarator", &mut node.walk())
        .filter_map(|v| field(v, "name"))
        .any(|id| raw(id, src) == name)
}

fn assigned_type<'a>(assign: Node<'a>, src: &str, locals: &[Local<'a>]) -> Option<Node<'a>> {
    let left = field(assign, "left")?;
    let explicit = left.kind() == "field_access";
    let name = match left.kind() {
        "identifier" => raw(left, src),
        "field_access" if field(left, "object")?.kind() == "this" => {
            raw(field(left, "field")?, src)
        }
        _ => return None,
    };
    if !explicit && locals.len() >= LOOKUP_LIMIT {
        return None;
    }
    let local = locals
        .iter()
        .rev()
        .find(|var| !explicit && raw(var.name, src) == name);
    for scope in std::iter::successors(assign.parent(), Node::parent).take(64) {
        if let Some(var) = local
            && var.scope == scope
        {
            return Some(var.ty);
        }
        match scope.kind() {
            "class_body" | "interface_body" | "enum_body_declarations" => {
                let found = scope
                    .named_children(&mut scope.walk())
                    .take(LOOKUP_LIMIT)
                    .find(|n| n.kind() == "field_declaration" && declares(*n, name, src))?;
                return field(found, "type");
            }
            "method_declaration" | "constructor_declaration" | "lambda_expression" if !explicit => {
                let params = field(scope, "parameters")?;
                if params.kind() == "identifier" && raw(params, src) == name {
                    return None;
                }
                for p in params.named_children(&mut params.walk()) {
                    if raw(field(p, "name").unwrap_or(p), src) == name {
                        return field(p, "type");
                    }
                }
            }
            _ => (),
        }
    }
    None
}

// Внешний получатель и несколько перегрузок с одной арностью потребовали
// бы вывода типов. В таких случаях стрелка не должна вести к чужому методу.
fn argument_type<'a>(args: Node<'a>, arg: Node<'a>, unit: &Unit<'_>) -> Option<Node<'a>> {
    let call = args.parent()?;
    if call.kind() != "method_invocation" {
        return None;
    }
    let src = unit.text;
    if let Some(obj) = field(call, "object")
        && obj.kind() != "this"
        && raw(obj, src) != unit.owner(call)
    {
        return None;
    }
    let name = raw(field(call, "name")?, src);
    let list = ancestor(
        call,
        &["class_body", "interface_body", "enum_body_declarations"],
    )?;
    if list.named_child_count() > LOOKUP_LIMIT || args.named_child_count() > 64 {
        return None;
    }
    let mut cursor = args.walk();
    let mut arguments = args.named_children(&mut cursor).filter(|n| !n.is_extra());
    let index = arguments.position(|n| n == arg)?;
    let count = index + 1 + arguments.count();
    let mut found = None;
    for method in list
        .named_children(&mut list.walk())
        .filter(|n| n.kind() == "method_declaration")
    {
        if raw(field(method, "name")?, src) != name {
            continue;
        }
        let params = field(method, "parameters")?;
        if has(params, "spread_parameter") {
            return None;
        }
        let mut cursor = params.walk();
        let mut formal = params
            .named_children(&mut cursor)
            .filter(|n| n.kind() == "formal_parameter");
        if let Some(param) = formal.nth(index)
            && index + 1 + formal.count() == count
        {
            if found.is_some() {
                return None;
            }
            found = Some(field(param, "type")?);
        }
    }
    found
}

fn target_type<'a>(mut expr: Node<'a>, unit: &Unit<'_>, locals: &[Local<'a>]) -> Option<Node<'a>> {
    for _ in 0..32 {
        let parent = expr.parent()?;
        match parent.kind() {
            "parenthesized_expression" | "ternary_expression" => expr = parent,
            "variable_declarator" => return field(parent.parent()?, "type"),
            "cast_expression" => return field(parent, "type"),
            "return_statement" => {
                let method = ancestor(parent, &["method_declaration", "lambda_expression"])?;
                return field(method, "type");
            }
            "assignment_expression" => return assigned_type(parent, unit.text, locals),
            "argument_list" => return argument_type(parent, expr, unit),
            _ => return None,
        }
    }
    None
}

fn emit<'a>(unit: &mut Unit<'_>, node: Node<'a>, locals: &[Local<'a>]) -> Option<()> {
    let arrow = child(node, "->")?;
    let params = field(node, "parameters")?;
    let mut names = Vec::new();
    if params.kind() == "identifier" {
        names.push(raw(params, unit.text));
    } else {
        for p in params
            .named_children(&mut params.walk())
            .filter(|n| !n.is_extra())
        {
            if names.len() >= 64 {
                return None;
            }
            let name = if p.kind() == "identifier" {
                p
            } else {
                field(p, "name")?
            };
            names.push(raw(name, unit.text));
        }
    }
    let ty = target_type(node, unit, locals)?;
    if !matches!(
        ty.kind(),
        "type_identifier" | "scoped_type_identifier" | "generic_type"
    ) || raw(ty, unit.text) == "var"
    {
        return None;
    }
    let owner = reference(unit, ty);
    if owner.len() > 512 || owner.is_empty() || arrow.is_missing() {
        return None;
    }
    // Не сохраняем выражение, аннотации параметров и текст комментариев.
    // Имена оставляем только для различения строк в окне выбора.
    let signature = compact(&format!("{} ({}) ->", owner, names.join(", ")));
    let item = unit.emit(arrow, arrow, "lambda", owner, true)?;
    item.params = Some(vec![String::new(); names.len()]);
    item.symbol.signature = signature;
    Some(())
}

pub(super) fn collect(unit: &mut Unit<'_>, body: Node<'_>) {
    if !raw(body, unit.text).contains("->") {
        return;
    }
    // У тел без лямбд остаётся быстрый путь. Сами выражения распознаются
    // только грамматикой Java, включая многострочные вложенные блоки.
    let mut cursor = body.walk();
    let mut locals = Vec::<Local>::new();
    loop {
        let node = cursor.node();
        // Запоминаем локальные объявления в пределах их блока. Присваивание
        // видит их и после сотен операторов, без прохода по предыдущим строкам.
        while locals
            .last()
            .is_some_and(|var| var.scope.end_byte() <= node.start_byte())
        {
            locals.pop();
        }
        if node.kind() == "local_variable_declaration"
            && let Some(scope) = node.parent()
            && let Some(ty) = field(node, "type")
        {
            for name in node
                .children_by_field_name("declarator", &mut node.walk())
                .filter_map(|v| field(v, "name"))
                .take(LOOKUP_LIMIT - locals.len())
            {
                locals.push(Local { scope, name, ty });
            }
        }
        if node.kind() == "lambda_expression" {
            emit(unit, node, &locals);
            if unit.truncated || unit.symbols.entries.len() > MAX_SYMBOLS {
                return;
            }
        }
        if cursor.goto_first_child() {
            continue;
        }
        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() {
                return;
            }
        }
    }
}
