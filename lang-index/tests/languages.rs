use std::path::Path;
use stroka_index::{Buffer, Hit, Kind, Request, query};

// Метка курсора задаётся в исходнике, протокол редактора использует UTF-16.
fn navigate(kind: Kind, path: &str, input: &str, overlays: &[(&str, &str)]) -> Vec<Hit> {
    let offset = input.split('§').next().unwrap().encode_utf16().count();
    let text = input.replace('§', "");
    let result = query(
        &Path::new(env!("CARGO_MANIFEST_DIR"))
            .canonicalize()
            .unwrap(),
        Request {
            kind,
            path: path.into(),
            text: text.clone(),
            offset,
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
    for hit in &result.items {
        let src = if hit.path == path {
            &text
        } else {
            overlays
                .iter()
                .find(|(file, _)| *file == hit.path)
                .unwrap()
                .1
        };
        let utf16: Vec<_> = src.encode_utf16().collect();
        let symbol = &hit.symbol;
        assert_eq!(
            String::from_utf16(&utf16[symbol.start..symbol.end]).unwrap(),
            symbol.name,
            "{path}"
        );
    }
    result.items
}

#[test]
fn definitions_in_scripts_and_web() {
    for (path, input, target, src, name) in [
        (
            "client.py",
            "# 😀\nfrom pkg.data import load as get\nge§t()",
            "pkg/data.py",
            "def load(): pass",
            "load",
        ),
        (
            "caller.rb",
            "Gree§ter.new",
            "greeter.rb",
            "class Greeter\n def hello; end\nend",
            "Greeter",
        ),
        (
            "call.php",
            "<?php $obj->cl§ose();",
            "driver.php",
            "<?php class Driver { public function close() {} }",
            "close",
        ),
        (
            "main.lua",
            "File:sa§ve(1)",
            "file.lua",
            "function File:save(x) return x end",
            "save",
        ),
        (
            "caller.lua",
            "lo§ad()",
            "worker.lua",
            "local load = function() end",
            "load",
        ),
        (
            "user.sh",
            "in§stall_app",
            "fn.bash",
            "install_app() { echo ok; }",
            "install_app",
        ),
        (
            "caller.tsx",
            "import {Title as Header} from './widget'; const el = <He§ader/>;",
            "widget.ts",
            "export function Title() { }",
            "Title",
        ),
        (
            "page.jsx",
            "const v=<Ti§tle/>",
            "component.tsx",
            "export const Title=()=> <h1/>",
            "Title",
        ),
        (
            "read.sql",
            "SELECT * FROM public.cl§ients",
            "schema.sql",
            "CREATE TABLE public.Clients (id int);",
            "Clients",
        ),
        (
            "read.sql",
            "SELECT am§ount FROM orders",
            "schema.sql",
            "CREATE TABLE orders (id int, amount int);",
            "amount",
        ),
        (
            "index.html",
            "<div class=\"first btn-pri§mary last\">🙂</div>",
            "theme.css",
            ".btn-primary { color: red }",
            "btn-primary",
        ),
        (
            "index.html",
            "<a href=\"#pa§nel\">go</a>",
            "main.htm",
            "<article id=\"panel\"></article>",
            "panel",
        ),
        (
            "index.css",
            "#pa§nel {color: red}",
            "main.htm",
            "<article id=\"panel\"></article>",
            "panel",
        ),
        (
            "theme.css",
            "p { color: var(--acc§ent); }",
            "base.css",
            ":root { --accent: red; }",
            "--accent",
        ),
        (
            "app.c",
            "int main(){return fo§o();}",
            "foo.h",
            "int foo();",
            "foo",
        ),
    ] {
        let hits = navigate(
            Kind::Definition,
            path,
            input,
            &[(target, src), ("wrong.go", "package main\nfunc load(){}")],
        );
        assert_eq!(hits.len(), 1, "{path} {input} => {name}");
        assert_eq!(hits[0].symbol.name, name);
        assert_eq!(hits[0].path, target);
    }
}

#[test]
fn explicit_bases_across_buffers() {
    for (path, contract, impl_path, implementation) in [
        (
            "store.ts",
            "interface Store { sa§ve(x: number): void }",
            "use.tsx",
            "class Local implements Store {save(x: number) {}}",
        ),
        (
            "store.php",
            "<?php interface Store { public function sa§ve(); }",
            "local.php",
            "<?php class Local implements Store {public function save(){}}",
        ),
        (
            "store.py",
            "class Store:\n def sa§ve(self): pass",
            "local.py",
            "class Local(Store):\n def save(self): pass",
        ),
    ] {
        let overlays = [(impl_path, implementation)];
        if path != "store.py" {
            let arrows = navigate(Kind::Interfaces, path, contract, &overlays);
            assert_eq!(arrows.len(), 2, "{path}");
            assert_eq!(arrows[1].symbol.owner, "Store");
        }
        let types = navigate(
            Kind::Implementation,
            path,
            &contract.replace('§', "").replace("Store", "St§ore"),
            &overlays,
        );
        assert_eq!(types.len(), 1, "{path}");
        assert_eq!(types[0].symbol.name, "Local");
        let methods = navigate(Kind::Implementation, path, contract, &overlays);
        assert!(
            methods
                .iter()
                .any(|m| m.path == impl_path && m.symbol.owner == "Local"),
            "{path}"
        );
    }
}

#[test]
fn imported_symbol_wins_over_namesake() {
    for (path, input, file, other, src) in [
        (
            "app.tsx",
            "import {Panel} from './widgets'; const v = <Pa§nel/>",
            "widgets.ts",
            "extra.ts",
            "export class Panel {}",
        ),
        (
            "app.py",
            "from core.data import load\nlo§ad()",
            "core/data.py",
            "other.py",
            "def load(): pass",
        ),
    ] {
        let hits = navigate(Kind::Definition, path, input, &[(other, src), (file, src)]);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, file);
    }
}

#[test]
fn data_is_not_a_symbol() {
    for (path, input) in [
        ("index.html", "<input value=\"se§cret\">"),
        ("read.sql", "SELECT 'se§cret'"),
        ("a.py", "# se§cret\na = 42"),
        ("a.sh", "echo se§cret"),
        ("a.ts", "const x='se§cret'"),
    ] {
        let hits = navigate(Kind::Definition, path, input, &[]);
        assert!(hits.is_empty());
    }
    for (path, text) in [
        ("index.html", "<input id=\"field\" value=\"secret\">"),
        ("main.css", ".item {--bg:secret}"),
        ("schema.sql", "CREATE VIEW names AS SELECT 'secret'"),
        ("main.sh", "token='secret'"),
        ("main.py", "value = 'secret'"),
    ] {
        let items = navigate(Kind::Outline, path, text, &[]);
        assert!(!items.is_empty(), "{path}");
        assert!(items.iter().all(|i| !i.symbol.signature.contains("secret")));
    }
}
