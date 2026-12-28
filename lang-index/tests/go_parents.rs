use std::path::Path;
use stroka_index::{Buffer, Hit, Kind, Request, query};

// Все типы приходят с черновиками. При отрисовке они ещё не известны,
// а по щелчку участвуют наравне с сохранёнными объявлениями.
fn navigate(kind: Kind, src: &str, marker: &str, overlays: &[(&str, &str)]) -> Vec<Hit> {
    let offset = src[..src.find(marker).unwrap()].encode_utf16().count();
    let result = query(
        &Path::new(env!("CARGO_MANIFEST_DIR"))
            .canonicalize()
            .unwrap(),
        Request {
            path: "db/store.go".into(),
            text: src.into(),
            offset,
            kind,
            query: String::new(),
            overlays: Some(
                overlays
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
    assert!(!result.truncated);
    result.items
}

#[test]
fn markers_require_full_local_contract() {
    let source = r#"package db
// 😀
type Repo interface { Reader; Save(string) error }
type Reader interface { Read() int }
type Full struct{}
type Partial int
type Other struct{}
func (*Full) Read() int {return 1}
func (Full) Save(name string) error {return nil}
func (Full) Extra(){}
func (Partial) Save(name string) error {return nil}
func (Other) Read() bool {return true}
"#;
    let items = navigate(Kind::Interfaces, source, "", &[]);
    let up: Vec<_> = items
        .iter()
        .filter(|hit| hit.symbol.direction == "up")
        .map(|hit| hit.symbol.name.as_str())
        .collect();
    assert_eq!(up, ["Full", "Read", "Save"]);
    for hit in items {
        let s = hit.symbol;
        assert_eq!(
            s.name,
            String::from_utf16(&source.encode_utf16().collect::<Vec<_>>()[s.start..s.end]).unwrap()
        );
    }
}

#[test]
fn only_explicit_assertions_suggest_external_contracts() {
    let src = r#"package db
type Store struct{}
type Reader struct{}
type Stub struct{}
type Wrong struct{}
type Inert struct{}
type Empty struct{}
var _ api.Repository = (*Store)(nil)
var (
    _ api.Repository = Reader{}
    _ api.Repository = &Stub{}
)
var _ Wrong = Wrong{}
// var _ api.Repository = &Empty{}
var value = "var _ api.Repository = &Inert{}"
"#;
    let items = navigate(Kind::Interfaces, src, "", &[]);
    assert_eq!(
        items
            .iter()
            .map(|h| h.symbol.name.as_str())
            .collect::<Vec<_>>(),
        ["Store", "Reader", "Stub"]
    );
    assert!(items.iter().all(|h| h.symbol.direction == "up"));
    assert!(navigate(Kind::Parent, src, "Store", &[]).is_empty());
}

#[test]
fn receiver_and_embedded_contracts_may_span_files() {
    let src = "package db\ntype Store struct{}\nfunc (*Store) Save(k string) error { return nil }";
    let mut buffers = [
        (
            "db/read.go",
            "package db\nfunc (Store) Read() int {return 1}",
        ),
        (
            "api/repo.go",
            "package api\ntype Repo interface { Reader; Save(string) error }",
        ),
        (
            "api/read.go",
            "package api\ntype Reader interface { Read() int }",
        ),
        (
            "api/wrong.go",
            "package api\ntype Wrong interface { Save(int) error }\ntype Any interface {}\ntype Broken interface {Missing; Save(string) error}",
        ),
        (
            "other/conflict.go",
            "package api\ntype Reader interface {Read() string}",
        ),
        (
            "else/read.go",
            "package db\nfunc (Store) Read() int {return 1}",
        ),
    ];
    let types = navigate(Kind::Parent, src, "Store", &buffers);
    assert_eq!(
        types
            .iter()
            .map(|h| h.symbol.name.as_str())
            .collect::<Vec<_>>(),
        ["Reader", "Repo"]
    );
    let methods = navigate(Kind::Parent, src, "Save", &buffers);
    assert_eq!(methods.len(), 1);
    assert_eq!(methods[0].path, "api/repo.go");
    assert_eq!(methods[0].symbol.name, "Save");
    assert_eq!(methods[0].symbol.owner, "Repo");
    buffers[0].1 = "package db_test\nfunc (Store) Read() int {return 1}";
    assert!(navigate(Kind::Parent, src, "Save", &buffers).is_empty());
}

#[test]
fn private_method_contract_stays_in_package() {
    let src = "package db\ntype Store int\nfunc (Store) hide(){}";
    let buffers = [
        (
            "db/contract.go",
            "package db\ntype Local interface { hide() }",
        ),
        (
            "api/contract.go",
            "package api\ntype Remote interface { hide() }",
        ),
    ];
    let hits = navigate(Kind::Parent, src, "hide", &buffers);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].symbol.owner, "Local");
}
