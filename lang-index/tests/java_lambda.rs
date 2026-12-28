use std::fs;
use std::path::Path;
use stroka_index::{Buffer, Hit, Kind, Request, index, query};

fn navigate(
    root: &Path,
    kind: Kind,
    path: &str,
    src: &str,
    offset: usize,
    buffers: &[(&str, &str)],
) -> Vec<Hit> {
    let reply = query(
        root,
        Request {
            kind,
            path: path.into(),
            text: src.into(),
            offset,
            query: String::new(),
            overlays: Some(
                buffers
                    .iter()
                    .map(|(path, text)| Buffer {
                        path: (*path).into(),
                        text: (*text).into(),
                    })
                    .collect(),
            ),
        },
    )
    .unwrap();
    assert!(!reply.truncated);
    reply.items
}

fn root() -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .canonicalize()
        .unwrap()
}

const INTERFACE: &str = r#"package api;
@FunctionalInterface
interface Action<T> {
    T apply(T input);
    static boolean test() { return false; }
    default void debug() {}
    private void helper() {}
}"#;

#[test]
fn explicit_targets_work_in_both_directions_before_indexing() {
    let text = r#"package impl;
import api.Action;
class Client {
    // Кириллица и символ вне BMP 😀
    Action<Integer> first = n -> n,
                    next = (Integer other) -> { return other; };
    Action<Integer> make(Action<Integer> arg){
        Action<Integer> local;
        local = n -> n;
        this.first = n -> n;
        arg = n -> n;
        var cast = (api.Action<Integer>) (n -> n);
        use(42, n -> n);
        return (n -> n);
    }
    void use(int n, Action<Integer> callback) {}
}"#;
    let doc = root();
    let client = "impl/Client.java";
    let api = "api/Action.java";
    let arrows = navigate(&doc, Kind::Interfaces, client, text, 0, &[]);
    let offsets: Vec<_> = text
        .match_indices("->")
        .map(|(p, _)| text[..p].encode_utf16().count())
        .collect();
    assert_eq!(offsets.len(), 8);
    assert_eq!(arrows.len(), offsets.len());
    for (item, &start) in arrows.iter().zip(&offsets) {
        let s = &item.symbol;
        assert_eq!(s.kind, "lambda");
        assert_eq!(s.direction, "up");
        assert_eq!(s.owner, "api.Action");
        assert_eq!(s.name, "->");
        assert_eq!((s.start, s.end), (start, start + 2));
        for (kind, pos) in [(Kind::Parent, start), (Kind::Definition, start + 1)] {
            let hits = navigate(
                &doc,
                kind,
                client,
                text,
                pos,
                &[
                    (api, INTERFACE),
                    (
                        "other/Action.java",
                        "package other; interface Action { int ignored(int i); }",
                    ),
                ],
            );
            assert_eq!(hits.len(), 1, "{}", s.signature);
            assert_eq!(hits[0].path, api);
            assert_eq!(hits[0].symbol.name, "apply");
        }
    }
    for name in ["Action<", "apply"] {
        let hits = navigate(
            &doc,
            Kind::Implementation,
            api,
            INTERFACE,
            INTERFACE.find(name).unwrap(),
            &[(client, text)],
        );
        assert_eq!(
            hits.iter().map(|h| h.symbol.start).collect::<Vec<_>>(),
            offsets
        );
    }
}

#[test]
fn untyped_ambiguous_and_unrelated_arrows_have_no_target() {
    let source = r#"class C {
    void send(Action a){}
    void send(Other a){}
    void run(){
        send(x -> x);
        other.send(x -> x);
        missing(x -> x);
        var missing = x -> x;
        String s = "action -> value";
        // action -> value
        switch (1) { case 1 -> run(); }
    }
}"#;
    let doc = root();
    let hits = navigate(&doc, Kind::Interfaces, "C.java", source, 0, &[]);
    assert!(hits.is_empty());
    let lambda = "class C { Action a = x -> x; }";
    for invalid in [
        "interface Action { int f(int a); int g(int a); }",
        "interface Action { int f(); }",
        "abstract class Action { abstract int f(int a); }",
    ] {
        let hits = navigate(
            &doc,
            Kind::Parent,
            "C.java",
            lambda,
            lambda.find("->").unwrap(),
            &[("Action.java", invalid)],
        );
        assert!(hits.is_empty(), "{invalid}");
    }
}

#[test]
fn reassignment_uses_current_scope_even_after_many_statements() {
    let src = format!(
        "class C {{
            Job task;
            void configure() {{
                {{
                    Pair task;
                    {}
                    task = (a,b) -> a + b;
                    this.task = () -> run();
                }}
                task = () -> run();
            }}
        }}",
        "step();".repeat(300)
    );
    let hits = navigate(&root(), Kind::Interfaces, "C.java", &src, 0, &[]);
    let owners: Vec<_> = hits.iter().map(|hit| hit.symbol.owner.as_str()).collect();
    assert_eq!(owners, ["Pair", "Job", "Job"]);
}

#[test]
fn indexed_lambda_preserves_arity_and_hides_body() {
    let root = root()
        .join("target")
        .join(format!(".java-lambda-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let api = "interface Job { void run(); }";
    let source = "class Tasks { Job work = () -> print(\"secret-body\"); }";
    fs::write(root.join("Job.java"), api).unwrap();
    fs::write(root.join("Tasks.java"), source).unwrap();
    index(&root, |_| Ok(())).unwrap();
    let snapshot = fs::read_to_string(root.join(".stroka/index/symbols-java.jsonl")).unwrap();
    assert!(!snapshot.contains("secret-body"));
    let result = navigate(
        &root,
        Kind::Parent,
        "Tasks.java",
        source,
        source.find("->").unwrap(),
        &[],
    );
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].symbol.name, "run");
    let offset = api.find("run").unwrap();
    let result = navigate(&root, Kind::Implementation, "Job.java", api, offset, &[]);
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].path, "Tasks.java");
    assert_eq!(result[0].symbol.name, "->");
    let changed = navigate(
        &root,
        Kind::Implementation,
        "Job.java",
        api,
        offset,
        &[("Tasks.java", "class Tasks {}")],
    );
    assert!(changed.is_empty());
    fs::remove_dir_all(&root).unwrap();
}
