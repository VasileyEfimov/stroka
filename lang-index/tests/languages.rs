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
fn usages_match_the_receiver_in_each_language() {
    for (ext, source) in [
        (
            "java",
            "class A {void §save(){}} class B {void save(){} void f(A a){a.save(); this.save();}}",
        ),
        (
            "go",
            "package p\ntype A struct{};func (a A) §save(){};type B struct{};func (b B) save(){};func f(b B){ var a = &A{}; a.save();b.save()}",
        ),
        (
            "js",
            "class A {§save(){}} class B {save(){}} let a=new A();a.save(); let b=new B();b.save(); save()",
        ),
        (
            "ts",
            "class A {§save(){}} class B{save(){}} function f(a:A,b:B){a.save();b.save();}",
        ),
        (
            "py",
            "class A:\n def §save(self):pass\nclass B:\n def save(self):pass\na=A()\na.save()\nB().save()\nsave()",
        ),
        (
            "rs",
            "struct A; impl A{fn §save(&self){}} struct B; impl B{fn save(&self){}} fn run(a:&A, b:B){a.save();b.save();}",
        ),
        (
            "cpp",
            "class A{public:void §save(){} };class B{public:void save(){} };int main(){A a;B b;a.save();b.save();}",
        ),
        (
            "cs",
            "class A{public void §save(){} }class B{public void save(){} void f(A a, B b){a.save();b.save();}}",
        ),
        (
            "php",
            "<?php class A {function §save(){}} class B{function save(){} } $a=new A();$a->save();$b=new B();$b->save();",
        ),
        (
            "kt",
            "class A { fun §save(){}\n }\nclass B { fun save(){}\n }\nfun f(a:A,b:B) { a.save(); b.save() }",
        ),
        (
            "swift",
            "class A { func §save(){} }\nclass B { func save(){} }\nfunc f(a:A,b:B) { a.save(); b.save() }",
        ),
        (
            "dart",
            "class A { void §save(){} } class B{ void save(){} } void f(A a,B b){ a.save(); b.save(); }",
        ),
        (
            "lua",
            "function A:§save() end function B:save() end A:save() B:save()",
        ),
        (
            "rb",
            "class A\n def §save; end\nend; class B\n def save; end\nend\nA.new.save\nB.new.save",
        ),
    ] {
        let file = format!("caller.{ext}");
        let items = navigate(Kind::Usages, &file, source, &[]);
        assert_eq!(items.len(), 1, "{file}");
        let usage = &items[0].symbol;
        assert_eq!(usage.kind, "usage");
        assert_eq!(usage.owner, "A");
        let text = source.replace('§', "");
        assert_eq!(
            usage.start,
            text.match_indices("save").nth(2).unwrap().0,
            "{file}"
        );
        let mut call = text;
        call.insert(usage.start, '§');
        let again = navigate(Kind::Usages, &file, &call, &[]);
        assert_eq!(again.len(), 1, "{file}");
        assert_eq!(again[0].symbol.start, usage.start);
    }
}

#[test]
fn usages_from_alias_callback_and_method_reference() {
    for (path, code, target, declaration) in [
        (
            "app.tsx",
            "import {save as send} from './api'; send();",
            "api.ts",
            "export function §save(){}",
        ),
        (
            "app.py",
            "from api import save as send\nsend()",
            "api.py",
            "def §save(): pass",
        ),
    ] {
        let items = navigate(Kind::Usages, target, declaration, &[(path, code)]);
        assert_eq!(items.len(), 1, "{path}");
        assert_eq!(items[0].symbol.name, "send");
        assert_eq!(items[0].symbol.start, code.rfind("send").unwrap());
    }
    let rows = navigate(
        Kind::Usages,
        "x.js",
        "function §save(){}\nrun(save);\nfunction callback(save){save();}",
        &[],
    );
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].symbol.signature, "run(save);");
    let rows = navigate(
        Kind::Usages,
        "X.java",
        "class X {void §save(){} Runnable f = this::save;}",
        &[],
    );
    assert_eq!(rows.len(), 1);
    for (path, code) in [
        ("a.sh", "§save() { :; }\nsave\n# save\necho 'save'"),
        ("a.c", "void §save(){}\nint main(){save();}"),
    ] {
        let items = navigate(Kind::Usages, path, code, &[]);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].symbol.line, 2);
    }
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

#[test]
fn parent_methods_and_abstract_types_in_related_languages() {
    for (path, contract, implementation) in [
        (
            "App.ts",
            "abstract class Parent { abstract go(x: string): void; }",
            "class Child extends Parent {go(x: string) {}}",
        ),
        (
            "App.php",
            "<?php abstract class ParentType { abstract function go(); }",
            "<?php class Child extends ParentType { function go(){} }",
        ),
        (
            "App.py",
            "from abc import ABC, abstractmethod\nclass Parent(ABC):\n @abstractmethod\n def go(self): pass",
            "class Child(Parent):\n def go(self): pass",
        ),
    ] {
        let parent = if path.ends_with(".php") {
            "ParentType"
        } else {
            "Parent"
        };
        let filename = path.replace("App", "Base");
        for (marker, expected) in [("Child", parent), ("go", "go")] {
            let src = implementation.replacen(marker, &format!("§{marker}"), 1);
            let hits = navigate(Kind::Parent, path, &src, &[(&filename, contract)]);
            assert_eq!(hits.len(), 1, "{path} {marker}");
            assert_eq!(hits[0].symbol.name, expected);
        }
        let arrows = navigate(Kind::Interfaces, &filename, contract, &[]);
        assert!(
            arrows
                .iter()
                .any(|a| a.symbol.name == parent && a.symbol.direction == "down"),
            "{path}"
        );
        assert!(
            arrows
                .iter()
                .any(|a| a.symbol.name == "go" && a.symbol.direction == "down"),
            "{path}"
        );
        let hits = navigate(
            Kind::Implementation,
            &filename,
            &contract.replacen("go", "§go", 1),
            &[(path, implementation)],
        );
        assert_eq!(hits.len(), 1, "{path}");
        assert_eq!(hits[0].symbol.owner, "Child");
    }
}
