use std::path::Path;
use stroka_index::{Hit, Kind, Request, query};

// Все проверки используют содержимое редактора до построения снимка.
fn symbols(path: &str, text: &str, kind: Kind, byte: usize) -> Vec<Hit> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .canonicalize()
        .unwrap();
    let offset = text[..byte].encode_utf16().count();
    let result = query(
        &root,
        Request {
            path: path.into(),
            text: text.into(),
            kind,
            offset,
            query: String::new(),
            overlays: None,
        },
    )
    .unwrap();
    assert!(!result.truncated);
    let units: Vec<_> = text.encode_utf16().collect();
    for hit in &result.items {
        let s = &hit.symbol;
        assert_eq!(
            String::from_utf16(&units[s.start..s.end]).unwrap(),
            s.name,
            "{path}"
        );
    }
    result.items
}

#[test]
fn contracts_fields_and_implementations() {
    for (path, code) in [
        (
            "store.rs",
            "trait Store<T> { fn save(&self, x: T); }\nmod model { pub struct Local<T> { count: T } }\nimpl<T> crate::Store<T> for model::Local<T> { fn save(&self, x: T) {} }",
        ),
        (
            "store.hpp",
            "class Store { public: virtual void save() = 0; };\nstruct Local: public Store { int count; void save() override; };\nvoid Local::save() {}",
        ),
        (
            "store.cs",
            "namespace Demo;\ninterface Store<T> { void save(T x); }\nabstract class Base : Store<int> { public abstract void save(int x); }\nclass Local : Base { int count {get;set;} public override void save(int x) {} }",
        ),
        (
            "store.kt",
            "package demo\ninterface Store<T> {\n fun save(x: T)\n}\nabstract class Base : Store<Int>\nclass Local(val count: Int) : Base() {\n override fun save(x: Int) {}\n}",
        ),
        (
            "store.swift",
            "protocol Store { func save() }\nstruct Local { var count: Int }\nextension Local: Store { func save() {} }",
        ),
        (
            "store.dart",
            "abstract interface class Store<T> { void save(T x); }\nclass Local implements Store<int> { int count = 0; @override void save(int x) {} }",
        ),
    ] {
        let text = format!("// Тест 😀\n{code}");
        let outline = symbols(path, &text, Kind::Outline, 0);
        assert!(
            outline.iter().any(|h| h.symbol.kind == "field"
                && h.symbol.name == "count"
                && h.symbol.owner == "Local"),
            "{path}"
        );
        let arrows = symbols(path, &text, Kind::Interfaces, 0);
        assert!(
            arrows
                .iter()
                .any(|a| a.symbol.name == "Local" && a.symbol.direction == "up"),
            "{path}"
        );
        assert!(
            arrows.iter().any(|a| a.symbol.owner == "Local"
                && a.symbol.name == "save"
                && a.symbol.direction == "up"),
            "{path}"
        );
        assert_eq!(arrows[0].symbol.direction, "down");
        assert_eq!(arrows[1].symbol.direction, "down");
        if matches!(path, "store.cs" | "store.kt") {
            assert!(
                arrows
                    .iter()
                    .any(|a| a.symbol.name == "Base" && a.symbol.direction == "both"),
                "{path}"
            );
        }
        assert_eq!(arrows[0].symbol.kind, "interface", "{path}");
        assert_eq!(arrows[0].symbol.name, "Store", "{path}");
        assert_eq!(arrows[1].symbol.owner, "Store", "{path}");
        assert_eq!(arrows[1].symbol.name, "save", "{path}");
        let types = symbols(
            path,
            &text,
            Kind::Implementation,
            text.find("Store").unwrap(),
        );
        assert_eq!(types.len(), 1, "{path}");
        assert_eq!(types[0].symbol.name, "Local", "{path}");
        assert!(
            matches!(types[0].symbol.kind.as_str(), "class" | "struct"),
            "{path}"
        );
        let methods = symbols(
            path,
            &text,
            Kind::Implementation,
            text.find("save").unwrap(),
        );
        assert_eq!(methods.len(), 1, "{path}");
        assert_eq!(methods[0].symbol.owner, "Local", "{path}");
        assert_eq!(methods[0].symbol.name, "save", "{path}");
        assert!(methods[0].symbol.start > arrows[1].symbol.start, "{path}");
    }
}

#[test]
fn kotlin_single_line_interface_preserves_following_class_and_offsets() {
    for suffix in ["", " ", " /* } */ "] {
        let text = format!(
            "interface Store {{ fun save(x: String = \"😀 }}\"){suffix}}}\nclass Local : Store {{ override fun save(x: String) {{}} }}"
        );
        let hits = symbols(
            "demo.kt",
            &text,
            Kind::Implementation,
            text.find("save").unwrap(),
        );
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].symbol.owner, "Local");
        assert_eq!(hits[0].symbol.line, 2);
        assert_eq!(
            hits[0].symbol.start,
            text[..text.rfind("save").unwrap()].encode_utf16().count()
        );
    }
}

#[test]
fn c_declarators_keep_source_order_and_skip_locals() {
    let src = "#define MAX 3\ntypedef struct { int size, *data; int (*call)(int); } Item;\nchar *read(Item *item) { int inner; return 0; }";
    let items = symbols("item.c", src, Kind::Outline, 0);
    let found: Vec<_> = items
        .iter()
        .map(|h| {
            (
                h.symbol.name.as_str(),
                h.symbol.kind.as_str(),
                h.symbol.owner.as_str(),
            )
        })
        .collect();
    assert_eq!(
        found,
        [
            ("MAX", "macro", ""),
            ("size", "field", "Item"),
            ("data", "field", "Item"),
            ("call", "field", "Item"),
            ("Item", "type", ""),
            ("read", "function", ""),
        ]
    );
}

#[test]
fn calls_resolve_to_declarations() {
    for (path, text) in [
        (
            "lib.rs",
            "fn produce() -> i32 { 1 }\nfn main() { let x = produce(); }",
        ),
        (
            "lib.cpp",
            "int produce() { return 1; }\nint main() { return produce(); }",
        ),
        (
            "lib.c",
            "int produce(void) { return 1; }\nint main(void) { return produce(); }",
        ),
        (
            "lib.cs",
            "class A { int produce() => 1;\nint get() => produce(); }",
        ),
        ("lib.kt", "fun produce(): Int = 1\nfun get() = produce()"),
        (
            "lib.swift",
            "func produce() -> Int { 1 }\nlet value = produce()",
        ),
        ("lib.dart", "int produce() => 1;\nint get() => produce();"),
    ] {
        let hits = symbols(path, text, Kind::Definition, text.rfind("produce").unwrap());
        assert_eq!(hits.len(), 1, "{path}");
        assert_eq!(hits[0].symbol.name, "produce", "{path}");
        assert_eq!(hits[0].symbol.line, 1, "{path}");
    }
}
