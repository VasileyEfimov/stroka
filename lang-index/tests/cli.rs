use serde_json::{Value, json};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};

struct Project(PathBuf);

impl Project {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!(
                ".пространство {}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn file(&self, name: &str, text: &str) {
        let path = self.0.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn output(&self, command: &str, request: Value, memory: &str) -> Output {
        let mut child = Command::new(env!("CARGO_BIN_EXE_stroka-index"))
            .arg(command)
            .env("STROKA_INDEX_MEMORY_MIB", memory)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let data = json!({"root":self.0,"request":request});
        let sent = child
            .stdin
            .take()
            .unwrap()
            .write_all(data.to_string().as_bytes());
        let output = child.wait_with_output().unwrap();
        // Недопустимый лимит отклоняется до чтения stdin. Быстрый процесс
        // успевает закрыть канал ещё до записи запроса родителем.
        if let Err(error) = sent {
            assert_eq!(error.kind(), std::io::ErrorKind::BrokenPipe);
            assert!(!output.status.success());
            assert!(String::from_utf8_lossy(&output.stderr).contains("STROKA_INDEX_MEMORY_MIB"));
        }
        output
    }

    fn run(&self, command: &str, req: Value) -> Vec<Value> {
        let out = self.output(command, req, "256");
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert!(out.stderr.is_empty());
        String::from_utf8(out.stdout)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    fn query(&self, req: Value) -> Value {
        let result = self.run("query", req);
        assert_eq!(result.len(), 1);
        result.into_iter().next().unwrap()
    }

    fn index(&self) -> Vec<Value> {
        self.run("index", Value::Null)
    }

    fn snapshot(&self, key: &str) -> PathBuf {
        self.0.join(format!(".stroka/index/symbols-{key}.jsonl"))
    }
}

impl Drop for Project {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn request(kind: &str, path: &str, text: &str, marker: &str) -> Value {
    let pos = text.rfind(marker).unwrap() + marker.len();
    let offset = text[..pos].replace("\r\n", "\n").encode_utf16().count();
    json!({"kind":kind,"path":path,"text":text,"offset":offset})
}

#[test]
fn usage_query_reads_current_buffers_and_files_without_declarations() {
    let p = Project::new();
    let function = "export function save(){}";
    let edited = "// 😀\nimport {save} from './store';\nsave();\nsave();";
    p.file("store.ts", function);
    p.file("use.tsx", "save();");
    p.file("blank.ts", "save();");
    p.file("side.js", "// 😀\r\nsave();\r\n/* save() */\n'save()';");
    p.file("other.py", "save()");
    p.file("node_modules/lib.js", "save()");
    p.index();
    // У старого снимка нет фильтра имён. Файлы без объявлений остаются
    // кандидатами, а сам запрос не изменяет снимок на диске.
    let original = fs::read_to_string(p.snapshot("js")).unwrap();
    let (meta, data) = original.split_once('\n').unwrap();
    let mut meta: Value = serde_json::from_str(meta).unwrap();
    assert_eq!(meta["count"], 0);
    assert!(meta.as_object_mut().unwrap().remove("names").is_some());
    let old = format!("{meta}\n{data}");
    fs::write(p.snapshot("js"), &old).unwrap();
    let mut q = request("usages", "store.ts", function, "save");
    q["overlays"] = json!([{"path":"use.tsx","text":edited},{"path":"blank.ts","text":""}]);
    let result = p.query(q);
    let items = result["items"].as_array().unwrap();
    assert_eq!(items.len(), 3);
    assert_eq!(items[0]["path"], "use.tsx");
    assert_eq!(items[0]["line"], 3);
    assert_eq!(items[1]["line"], 4);
    assert_eq!(items[2]["path"], "side.js");
    assert_eq!(items[2]["start"], "// 😀\n".encode_utf16().count());
    assert_eq!(items[2]["signature"], "save();");
    assert_eq!(fs::read_to_string(p.snapshot("js")).unwrap(), old);
    assert!(
        p.query(request("usages", "use.tsx", "// save()", "save"))["items"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn usage_query_resolves_overloads_and_packages_from_either_end() {
    let p = Project::new();
    let decl = "package demo; class Store {void save(String s){} void save(int i){} }";
    let calls = "package test; import demo.Store; class Calls { void use(Store s){\n s.save(1);\n s.save(\"A\");\n s.save(2);\n } }";
    p.file("demo/Store.java", decl);
    p.file(
        "other/Store.java",
        "package other; class Store {void save(int i){} void go(){ save(3); }}",
    );
    p.file("test/Calls.java", calls);
    p.index();
    let from_decl = p.query(request("usages", "demo/Store.java", decl, "save"));
    let from_call = p.query(request("usages", "test/Calls.java", calls, "save"));
    assert_eq!(from_decl, from_call);
    let items = from_decl["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[0]["line"], 2);
    assert_eq!(items[1]["line"], 4);
}

#[test]
fn usage_list_limits_results_only_after_filtering() {
    let p = Project::new();
    for count in [200, 201] {
        let source = format!(
            "class A {{void save(){{}}}} class B {{void save(){{}} void f(A a){{{}{}}}}}",
            "save();".repeat(500),
            "a.save();".repeat(count)
        );
        let result = p.query(json!({"kind":"usages","path":"Test.java","text":source,"offset":source.find("save").unwrap()}));
        assert_eq!(result["items"].as_array().unwrap().len(), 200);
        assert_eq!(result["truncated"], count > 200);
        assert!(result["items"][0]["start"].as_u64().unwrap() > 3500);
    }
    let source = format!(
        "class Storage {{void save(){{}} void f(){{{}\nsave(); // Последний\n}}}}",
        "save();\n".repeat(200)
    );
    let mut q = json!({"kind":"usages","path":"Test.java","text":source,"offset":source.find("save").unwrap()});
    for filter in ["storage", "test.JAVA", "Save"] {
        q["query"] = json!(filter);
        assert_eq!(p.query(q.clone())["truncated"], true);
    }
    q["query"] = json!("  ПОСЛЕДНИЙ ");
    let filtered = p.query(q);
    assert_eq!(filtered["truncated"], false);
    assert_eq!(filtered["items"].as_array().unwrap().len(), 1);
    assert_eq!(filtered["items"][0]["line"], 202);
}

#[test]
fn incremental_update_and_removal() {
    let p = Project::new();
    p.file("папка с пробелами/Класс.java", "class Класс { int x; }");
    p.file(
        "app.js",
        "export function boot() { return 'НЕ ДОЛЖНО ПОПАСТЬ В КЕШ' }",
    );
    p.file("main.go", "package main\r\nfunc Go(){}");
    for folder in [
        ".git",
        ".stroka",
        ".codex",
        "node_modules",
        "target",
        "vendor",
        "build",
        "out",
        "dist",
        ".venv",
        "venv",
        "__pycache__",
        ".tox",
        ".nox",
        ".pytest_cache",
        ".mypy_cache",
        ".ruff_cache",
        ".cache",
        ".next",
        ".nuxt",
        ".dart_tool",
        ".build",
        ".swiftpm",
        "CMakeFiles",
        "cmake-build-release",
        "Корзина",
    ] {
        p.file(&format!("{folder}/skip.js"), "function hidden() {}");
    }
    let cold = p.index();
    assert_eq!(cold[0], json!({"processed":0,"total":3}));
    assert_eq!(
        cold.last().unwrap(),
        &json!({"parsed":3,"files":3,"symbols":4,"skipped":0,"reused":0})
    );
    let original = fs::read_to_string(p.snapshot("js")).unwrap();
    assert!(!original.contains("НЕ ДОЛЖНО ПОПАСТЬ"));
    assert_eq!(
        fs::read_to_string(p.0.join(".stroka/index/.gitignore")).unwrap(),
        "*\n"
    );
    assert!(!p.0.join(".gitignore").exists());
    let saved = fs::metadata(p.snapshot("js")).unwrap().modified().unwrap();
    p.file("x.txt", "не исходник");
    let warm = p.index();
    assert_eq!(
        warm,
        vec![json!({"parsed":0,"files":3,"symbols":4,"skipped":0,"reused":3})]
    );
    assert_eq!(
        saved,
        fs::metadata(p.snapshot("js")).unwrap().modified().unwrap()
    );
    assert_eq!(
        p.query(json!({"kind":"search","query":"КЛАСС"}))["items"][0]["path"],
        "папка с пробелами/Класс.java"
    );
    p.file("main.go", "package main\nfunc NewGo(){}");
    fs::remove_file(p.0.join("app.js")).unwrap();
    let delta = p.index();
    assert_eq!(delta[0], json!({"processed":0,"total":2}));
    assert_eq!(delta.last().unwrap()["reused"], 1);
    assert_eq!(delta.last().unwrap()["parsed"], 1);
    let all = p.query(json!({"kind":"search"}));
    assert_eq!(all["items"].as_array().unwrap().len(), 3);
    assert!(all.to_string().contains("NewGo"));
    assert!(!all.to_string().contains("boot"));
    assert!(!p.snapshot("js").exists());
    fs::write(p.snapshot("go"), b"broken").unwrap();
    let repaired = p.index();
    assert_eq!(repaired[0], json!({"processed":0,"total":1}));
    assert_eq!(repaired.last().unwrap()["parsed"], 1);
    assert_eq!(repaired.last().unwrap()["reused"], 1);
    assert_eq!(p.index().last().unwrap()["reused"], 2);
}

#[test]
fn absent_languages_leave_no_snapshot_and_unknown_files_survive() {
    let p = Project::new();
    p.file("README.md", "Только текст");
    let empty = vec![json!({"parsed":0,"files":0,"symbols":0,"skipped":0,"reused":0})];
    assert_eq!(p.index(), empty);
    assert!(!p.0.join(".stroka").exists());
    for key in ["v1", "other"] {
        p.file(
            &format!(".stroka/index/symbols-{key}.jsonl"),
            "старые данные",
        );
    }
    p.file("cmake-build-demo.mjs", "export function demo() {}");
    p.index();
    let cache = p.0.join(".stroka/index");
    assert_eq!(fs::read_dir(&cache).unwrap().count(), 3);
    assert!(p.snapshot("js").is_file());
    assert_eq!(
        p.query(json!({"kind":"search"}))["items"][0]["name"],
        "demo"
    );
    fs::remove_file(p.0.join("cmake-build-demo.mjs")).unwrap();
    let delta = p.index();
    assert_eq!(delta[0], json!({"processed":0,"total":1}));
    assert_eq!(delta.last(), empty.last());
    assert_eq!(p.index(), empty);
    assert_eq!(p.query(json!({"kind":"search"}))["items"], json!([]));
    assert_eq!(fs::read_dir(cache).unwrap().count(), 2);
    for key in ["v1", "other"] {
        assert_eq!(
            fs::read_to_string(p.snapshot(key)).unwrap(),
            "старые данные"
        );
    }
}

#[test]
fn update_copies_records_only_in_the_changed_language() {
    use std::time::{Duration, UNIX_EPOCH};
    let p = Project::new();
    p.file("app.js", "function app() {}");
    p.file("other.cjs", "function other() {}");
    p.file("lib.go", "package lib\nfunc Go(){}");
    p.index();
    let go = p.snapshot("go");
    let js = p.snapshot("js");
    assert!(!fs::read_to_string(&go).unwrap().contains("app.js"));
    let before = fs::read_to_string(&js).unwrap();
    assert!(!before.contains("lib.go"));
    // Собственная дата различает сохранённый и переписанный снимок даже
    // при грубой точности времени на файловой системе тестового каталога.
    fs::File::options()
        .write(true)
        .open(&go)
        .unwrap()
        .set_modified(UNIX_EPOCH + Duration::from_secs(1_000_000_000))
        .unwrap();
    let saved = fs::metadata(&go).unwrap().modified().unwrap();
    p.file("app.js", "function updated() {}");
    let delta = p.index();
    assert_eq!(delta[0], json!({"processed":0,"total":1}));
    assert_eq!(delta.last().unwrap()["reused"], 2);
    assert_eq!(fs::metadata(&go).unwrap().modified().unwrap(), saved);
    let after = fs::read_to_string(js).unwrap();
    assert!(after.contains("updated"));
    assert_eq!(before.lines().count(), 4);
    assert!(before.lines().skip(2).eq(after.lines().skip(2)));
}

#[test]
fn unrelated_lookup_ignores_damaged_snapshot_and_repair_checks_paths() {
    let p = Project::new();
    p.file("lib.js", "export function invoke() {}");
    p.file("lib.go", "package lib\nfunc Go(){}");
    p.index();
    let go = p.snapshot("go");
    let original = fs::read_to_string(&go).unwrap();
    for damaged in [
        fs::read_to_string(p.snapshot("js")).unwrap(),
        original.replace("lib.go", "../lib.go"),
        original.replace("lib.go", ".venv/lib.go"),
        format!("{original}{original}"),
        original[..original.len() - 1].to_owned(),
    ] {
        fs::write(&go, damaged).unwrap();
        let response = p.query(request("definition", "caller.js", "invoke()", "invoke"));
        assert_eq!(response["items"][0]["path"], "lib.js");
        let delta = p.index();
        assert_eq!(delta[0], json!({"processed":0,"total":1}));
        assert_eq!(delta.last().unwrap()["parsed"], 1);
        assert_eq!(delta.last().unwrap()["reused"], 1);
        assert_eq!(fs::read_to_string(&go).unwrap(), original);
    }
}

#[test]
fn js_import_overlay_and_position() {
    let p = Project::new();
    p.file("lib/calc.mjs", "export const run = name=>name;");
    p.file("other.cjs", "function run(){}");
    p.index();
    let source = "// 😀\r\nimport {run as start} from './lib/calc.mjs';\r\nstart()";
    let mut req = request("definition", "main.js", source, "start");
    let response = p.query(req.clone());
    assert_eq!(response["items"].as_array().unwrap().len(), 1);
    assert_eq!(response["items"][0]["path"], "lib/calc.mjs");
    let updated = "// 😀\r\nexport const run = (параметр) => 4;";
    req["overlays"] = json!([{"path":"lib/calc.mjs","text":updated}]);
    let response = p.query(req);
    let hit = &response["items"][0];
    assert_eq!(hit["line"], 2);
    assert_eq!(hit["start"], "// 😀\nexport const ".encode_utf16().count());
    assert_eq!(hit["end"], hit["start"].as_u64().unwrap() + 3);
    assert_eq!(hit["signature"], "run(параметр)");
    assert!(
        !fs::read_to_string(p.snapshot("js"))
            .unwrap()
            .contains("параметр")
    );
    let replacements =
        p.query(json!({"kind":"search","overlays":[{"path":"lib/calc.mjs","text":""}]}));
    assert_eq!(replacements["items"].as_array().unwrap().len(), 1);
}

#[test]
fn java_receiver_overload_and_concrete_implementation() {
    let p = Project::new();
    p.file(
        "Sink.java",
        "interface Sink { void save(int x); void save(String value); }",
    );
    p.file("Orders.java","class Orders implements Sink { public void save(int x) {} public void save(String value) {} }");
    p.file(
        "Users.java",
        "class Users { public void save(String value) {} }",
    );
    p.index();
    let source = "class Demo { Sink orders; Users users; void run() { orders.save(\"order\"); } }";
    for (kind, owner) in [("definition", "Sink"), ("implementation", "Orders")] {
        let response = p.query(request(kind, "Demo.java", source, "save"));
        assert_eq!(response["items"].as_array().unwrap().len(), 1, "{response}");
        let item = &response["items"][0];
        assert_eq!(item["owner"], owner);
        assert!(item["signature"].as_str().unwrap().contains("String"));
    }
    let response = p.query(request("implementation", "Demo.java", source, "Sink"));
    assert_eq!(response["items"][0]["name"], "Orders");
}

#[test]
fn go_implicit_implementations_and_receiver() {
    let p = Project::new();
    p.file(
        "driver.go",
        "package repo\ntype Local struct{}\nfunc (r *Local) Dirty(s string) bool {return true}",
    );
    p.file(
        "other.go",
        "package repo\ntype Other struct{}\nfunc (r Other) Dirty(i int) bool {return true}",
    );
    p.index();
    let source = "package service\ntype Client interface {Dirty(s string) bool}\ntype Git struct {client Client}\nfunc(g *Git) Status(){g.client.Dirty(\"file\")}";
    let def = p.query(request("definition", "git.go", source, "Dirty"));
    assert_eq!(def["items"][0]["owner"], "Client");
    let hits = p.query(request("implementation", "git.go", source, "Dirty"));
    assert_eq!(hits["items"].as_array().unwrap().len(), 1);
    assert_eq!(hits["items"][0]["owner"], "Local");
    let at = source.find("Client").unwrap();
    let hits = p.query(json!({"kind":"implementation","path":"git.go","text":source,"offset":at}));
    assert_eq!(hits["items"][0]["name"], "Local");
}

#[test]
fn outline_ignores_comments_and_limits_output() {
    let p = Project::new();
    let js = "// function fake(){}\nclass View extends Base { x=1; show(){} }\nfunction real(){ return 'class Nope{}' }";
    let response = p.query(json!({"kind":"outline","path":"app.js","text":js}));
    assert_eq!(response["items"].as_array().unwrap().len(), 4);
    assert_eq!(response["items"][2]["owner"], "View");
    assert!(
        p.query(request("definition", "app.js", js, "fake"))["items"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(!p.snapshot("js").exists());
    let many = (0..205)
        .map(|id| format!("function fn{id}(){{}}\n"))
        .collect::<String>();
    let response = p.query(json!({"kind":"outline","path":"app.js","text":many}));
    assert_eq!(response["items"].as_array().unwrap().len(), 200);
    assert_eq!(response["truncated"], true);
}

#[test]
fn invalid_inputs_empty_and_binary_files() {
    let p = Project::new();
    p.file("binary.js", "\0function hidden(){}");
    p.file("empty.go", "");
    p.file(".stroka/index/.gitignore", "custom\n");
    let r = p.index();
    assert_eq!(r.last().unwrap()["skipped"], 1);
    assert_eq!(p.index().len(), 1);
    assert_eq!(
        fs::read_to_string(p.0.join(".stroka/index/.gitignore")).unwrap(),
        "custom\n"
    );
    for path in [
        "x/../y.js",
        "/etc/f.js",
        "C:/other.js",
        "../x.js",
        ".stroka/secret.js",
        ".git/hidden.js",
        "foo\\bad.js",
    ] {
        let out = p.output("query", json!({"kind":"outline","path":path}), "256");
        assert!(!out.status.success() && out.stdout.is_empty(), "{path}");
    }
    assert!(!p.output("unexpected", Value::Null, "256").status.success());
}

#[cfg(unix)]
#[test]
fn links_cannot_escape_or_redirect_storage() {
    use std::os::unix::fs::symlink;
    let outside = Project::new();
    outside.file("external.js", "function secret(){}");
    for path in [".stroka", ".stroka/index", ".stroka/index/symbols-js.jsonl"] {
        let p = Project::new();
        let dest = p.0.join(path);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        symlink(&outside.0, &dest).unwrap();
        assert!(
            !p.output("index", Value::Null, "256").status.success(),
            "{path}"
        );
    }
    assert_eq!(fs::read_dir(&outside.0).unwrap().count(), 1);
    let p = Project::new();
    symlink(&outside.0, p.0.join("external")).unwrap();
    symlink(outside.0.join("external.js"), p.0.join("secret.js")).unwrap();
    assert_eq!(p.index().last().unwrap()["files"], 0);
}

#[cfg(target_os = "linux")]
#[test]
fn hard_limit_keeps_last_snapshot() {
    let p = Project::new();
    p.file("first.js", "function works(){}");
    p.index();
    let valid = fs::read(p.snapshot("js")).unwrap();
    for invalid in ["63", "4097", "none"] {
        let out = p.output("index", Value::Null, invalid);
        assert!(!out.status.success());
        assert!(String::from_utf8_lossy(&out.stderr).contains("STROKA_INDEX_MEMORY_MIB"));
    }
    // Короткие конструкции дают особенно много узлов на каждый мегабайт.
    p.file("many.js", &"x();".repeat(1_000_000));
    let out = p.output("index", Value::Null, "64");
    assert!(!out.status.success());
    assert_eq!(fs::read(p.snapshot("js")).unwrap(), valid);
    assert_eq!(
        fs::read_dir(p.snapshot("js").parent().unwrap())
            .unwrap()
            .count(),
        2
    );
}

#[test]
fn go_implementation_requires_all_methods_in_same_package() {
    let p = Project::new();
    p.file(
        "api/store.go",
        "package api\ntype Store interface { Open(name string) (int,error); Close() error }",
    );
    p.file(
        "db/impl.go",
        "package db\ntype Database struct{}\ntype Broken struct{}",
    );
    p.file("db/open.go", "package db\nfunc (d Database) Open(name string) (n int, err error) { return }\nfunc (b Broken) Open(name string) (string,error) { return \"\",nil }");
    p.file("db/close.go", "package db\nfunc (d *Database) Close() error { return nil }\nfunc (b *Broken) Close() error { return nil }");
    p.file("else/db/impl.go", "package db\ntype Database struct{}");
    p.index();
    let source = "package main\nimport s \"example.org/demo/api\"\nvar files s.Store";
    let mut req = request("implementation", "cmd/main.go", source, "Store");
    let hits = p.query(req.clone());
    assert_eq!(hits["items"].as_array().unwrap().len(), 1, "{hits}");
    assert_eq!(hits["items"][0]["path"], "db/impl.go");
    assert_eq!(hits["items"][0]["name"], "Database");
    req["overlays"] = json!([{"path":"db/close.go","text":""}]);
    assert!(p.query(req)["items"].as_array().unwrap().is_empty());
}

#[test]
fn interfaces_list_only_current_declarations_without_cache() {
    let p = Project::new();
    for key in ["java", "go", "js"] {
        p.file(&format!(".stroka/index/symbols-{key}.jsonl"), "broken");
    }
    let java = "// 😀\r\ninterface Shape { int N = 1; int area(); default int sides(){return 4;} class Inner { int extra() {return 1;} static void util() {} private void hidden() {} } }\nclass Rect implements Shape { public int area(){return 2;} }";
    let go = "package demo\ntype Shape interface { Area() int; Sides() int }\ntype Rect struct{}\nfunc(Rect) Area() int { return 1 }";
    for (path, text, names) in [
        (
            "Shape.java",
            java,
            vec!["Shape", "area", "sides", "Rect", "area"],
        ),
        ("demo.go", go, vec!["Shape", "Area", "Sides"]),
        ("demo.js", "class Shape { area(){} }", vec![]),
    ] {
        let response = p.query(json!({"kind":"interfaces","path":path,"text":text,"overlays":[{"path":"other.go","text":go}]}));
        let items = response["items"].as_array().unwrap();
        assert_eq!(items.len(), names.len(), "{response}");
        for (i, (hit, name)) in items.iter().zip(names).enumerate() {
            assert_eq!(hit["path"], path);
            assert_eq!(hit["name"], name);
            assert_eq!(hit["direction"], if i < 3 { "down" } else { "up" });
            assert_eq!(
                hit["kind"],
                match i {
                    0 => "interface",
                    3 => "class",
                    _ => "method",
                }
            );
            assert_eq!(
                hit["owner"],
                match i {
                    0 | 3 => "",
                    4 => "Rect",
                    _ => "Shape",
                }
            );
            let byte = if i == 4 {
                text.rfind(name)
            } else {
                text.find(name)
            }
            .unwrap();
            let expected = text[..byte].replace("\r\n", "\n").encode_utf16().count();
            assert_eq!(hit["start"], expected);
            assert_eq!(hit["end"], expected + name.encode_utf16().count());
        }
    }
}

#[test]
fn interfaces_have_their_own_limit_and_skip_overlong_identifiers() {
    let p = Project::new();
    let mut go = format!("package p\ntype I interface {{\n{}()\n", "Д".repeat(300));
    for n in 0..250 {
        go.push_str(&format!("Read{n}()\n"));
    }
    go.push('}');
    let response = p.query(json!({"kind":"interfaces","path":"api.go","text":go}));
    assert_eq!(response["truncated"], true);
    assert_eq!(response["items"].as_array().unwrap().len(), 251);
    assert_eq!(response["items"][250]["name"], "Read249");
}

#[test]
fn go_interface_method_excludes_partial_and_wrong_signatures() {
    let p = Project::new();
    let source = "package api\ntype Reader interface { Read(data *string) error }\ntype Store interface { Reader; Close() error }";
    p.file("api/store.go", source);
    p.file("db/open.go", "package db\ntype File struct{}\ntype Memory struct{}\ntype Wrong struct{}\ntype Incomplete struct{}\nfunc (File) Read(data *string) error { return nil }\nfunc (*Memory) Read(data *string) error { return nil }\nfunc (Wrong) Read(data string) error { return nil }");
    let close = "package db\nfunc (*File) Close() error {return nil}\nfunc (Memory) Close() error {return nil}\nfunc (Incomplete) Close() error {return nil}\nfunc (Wrong) Close() error {return nil}";
    p.file("db/close.go", close);
    p.index();
    for marker in ["Store", "Close"] {
        let req = request("implementation", "api/store.go", source, marker);
        let response = p.query(req.clone());
        let items = response["items"].as_array().unwrap();
        assert_eq!(items.len(), 2, "{response}");
        let property = if marker == "Store" { "name" } else { "owner" };
        assert_eq!(items[0][property], "File");
        assert_eq!(items[1][property], "Memory");
        let mut req = req;
        req["overlays"] = json!([{"path":"db/close.go","text":close.replace("func (Memory) Close()", "func (Memory) Finish()")}]);
        let single = p.query(req);
        assert_eq!(single["items"].as_array().unwrap().len(), 1, "{single}");
        assert_eq!(single["items"][0][property], "File");
    }
}

#[test]
fn java_interface_overrides_and_inheritance_across_packages() {
    let p = Project::new();
    let source =
        "package api; public interface Repo { int save(int n); boolean save(String key); }";
    p.file("api/Repo.java", source);
    p.file(
        "api/Child.java",
        "package api; interface Child extends Repo {}",
    );
    p.file("app/Base.java","package app; import api.Child; abstract class Base implements Child { public abstract boolean save(String key); }");
    p.file("app/Files.java","package app; class Files extends Base { @Override public boolean save(String key){return true;} public int save(int n){return n;} }");
    p.file("app/Memory.java","package app; import api.Repo; class Memory implements Repo { public boolean save(String s) {return true;} public int save(int n){return n;} public boolean save(String k, int v) {return false;} }");
    p.file("other/Repo.java","package other; interface Repo { boolean save(String key); } class Other implements Repo { public boolean save(String key){return false;} }");
    p.index();
    for marker in ["Repo", "save"] {
        let response = p.query(request("implementation", "api/Repo.java", source, marker));
        let items = response["items"].as_array().unwrap();
        assert_eq!(items.len(), 2, "{response}");
        let property = if marker == "Repo" { "name" } else { "owner" };
        assert_eq!(items[0][property], "Files");
        assert_eq!(items[1][property], "Memory");
        if marker == "save" {
            for item in items {
                assert!(item["signature"].as_str().unwrap().contains("String"));
            }
        }
    }
}

#[test]
fn related_snapshots_resolve_references_and_respect_newer_buffers() {
    let p = Project::new();
    for (path, src) in [
        (
            "catalog.sql",
            r#"CREATE TABLE "Items" (id int); CREATE TABLE Things(id int);"#,
        ),
        ("ui.ts", "export interface View { render(): void }"),
        (
            "component.tsx",
            "export class Box implements View { render() { return <section/>; } }",
        ),
        ("site.css", ".card { color: red }"),
        ("card.py", "class Box: pass"),
        ("api.h", "int invoke(void);"),
        ("service.rs", "pub trait Service { fn run(&self); }"),
        ("impl.rs", "impl Service for Local { fn run(&self) {} }"),
        ("types.rs", "pub struct Local;"),
    ] {
        p.file(path, src)
    }
    let status = p.index().pop().unwrap();
    assert_eq!(status["parsed"], 9);
    for (path, src, marker, expected) in [
        ("app.jsx", "const v=<Box/>", "Box", "component.tsx"),
        (
            "main.htm",
            "<div class='small card'></div>",
            "card",
            "site.css",
        ),
        ("app.c", "int main(){return invoke();}", "invoke", "api.h"),
        ("list.sql", "select * from THINGS", "THINGS", "catalog.sql"),
        (
            "list.sql",
            r#"select * from "Items""#,
            "Items",
            "catalog.sql",
        ),
    ] {
        let reply = p.query(request("definition", path, src, marker));
        assert_eq!(reply["items"][0]["path"], expected, "{path} {marker}");
    }
    for (path, src, marker, expected) in [
        (
            "ui.ts",
            "export interface View { render(): void }",
            "render",
            "component.tsx",
        ),
        (
            "service.rs",
            "pub trait Service { fn run(&self); }",
            "Service",
            "types.rs",
        ),
        (
            "service.rs",
            "pub trait Service { fn run(&self); }",
            "run",
            "impl.rs",
        ),
    ] {
        let reply = p.query(request("implementation", path, src, marker));
        assert_eq!(reply["items"][0]["path"], expected, "{path} {marker}");
    }
    let mut req = request("definition", "app.jsx", "const v=<Box/>", "Box");
    req["overlays"] = json!([{"path":"component.tsx","text":"class Renamed {}"}]);
    assert_eq!(p.query(req)["items"], json!([]));
}

#[test]
fn java_parents_are_nearest_per_branch_with_typed_overloads() {
    let p = Project::new();
    let contract = "package api; public interface Store<T> { void save(T x); void save(int x); }";
    let mid = "package repo; import api.Store; public abstract class Base<V> implements Store<V> { public abstract void save(V x); private void skip(){} static void util(){} }";
    let leaf = "package app; import repo.Base; import api.Log; class Disk extends Base<java.lang.String> implements Log { @Override public void save(String s){} public void skip(){} public void util(){} public void save(int x){} }";
    p.file("api/Store.java", contract);
    p.file("repo/Base.java", mid);
    p.file(
        "api/Log.java",
        "package api; public interface Log {void save(String x);}",
    );
    p.file("app/Disk.java", leaf);
    p.file(
        "other/Store.java",
        "package other; public interface Store { void save(String x); }",
    );
    p.index();
    for (name, expected) in [
        ("Disk", vec!["Base", "Log"]),
        ("save", vec!["Base", "Log"]),
        ("skip", vec![]),
        ("util", vec![]),
    ] {
        let at = leaf.find(name).unwrap();
        let reply =
            p.query(json!({"kind":"parent","path":"app/Disk.java","text":leaf,"offset":at}));
        let field = if name == "Disk" { "name" } else { "owner" };
        let names: Vec<_> = reply["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i[field].as_str().unwrap())
            .collect();
        assert_eq!(names, expected, "{name}: {reply}");
    }
    let reply = p.query(request("parent", "app/Disk.java", leaf, "save"));
    let items = reply["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["path"], "api/Store.java");
    assert_eq!(items[0]["signature"], "void save(int x)");
    let stmt = json!({"kind":"implementation","path":"api/Store.java","text":contract,"offset":contract.find("save").unwrap()});
    let reply = p.query(stmt);
    assert_eq!(reply["items"].as_array().unwrap().len(), 1, "{reply}");
    assert!(
        reply["items"][0]["signature"]
            .as_str()
            .unwrap()
            .contains("save(String s)")
    );
    let arrows = p.query(json!({"kind":"interfaces","path":"repo/Base.java","text":mid}));
    let items = arrows["items"].as_array().unwrap();
    assert_eq!(items.len(), 2, "{arrows}");
    assert!(items.iter().all(|i| i["direction"] == "both"));
    for marker in ["Base", "save"] {
        let up = p.query(request("parent", "repo/Base.java", mid, marker));
        assert_eq!(up["items"].as_array().unwrap().len(), 1, "{up}");
        assert_eq!(up["items"][0]["path"], "api/Store.java");
        let down = p.query(request("implementation", "repo/Base.java", mid, marker));
        assert_eq!(down["items"].as_array().unwrap().len(), 1, "{down}");
        assert_eq!(down["items"][0]["path"], "app/Disk.java");
    }
}

#[test]
fn parent_uses_updated_buffers_and_stops_at_cycles() {
    let p = Project::new();
    let leaf = "class Leaf extends Base { public void call(){} }";
    p.file("Base.java", "abstract class Base { abstract void call(); }");
    p.file("First.java", "interface First { void call(); }");
    p.file("Second.java", "interface Second extends First {}");
    p.index();
    let mut q = request("parent", "Leaf.java", leaf, "call");
    assert_eq!(p.query(q.clone())["items"][0]["path"], "Base.java");
    q["overlays"] =
        json!([{"path":"Base.java","text":"abstract class Base implements First, Second {}"}]);
    let paths = p.query(q.clone());
    assert_eq!(paths["items"].as_array().unwrap().len(), 1, "{paths}");
    assert_eq!(paths["items"][0]["path"], "First.java");
    q["overlays"] = json!([{"path":"Base.java","text":"class Base extends Leaf {}"}]);
    assert_eq!(p.query(q)["items"], json!([]));
}

#[test]
fn java_lambda_inherited_contract_and_shadowing() {
    let p = Project::new();
    let parent = "interface Task { boolean equals(Object other); int run(String arg); default void show(){} }";
    let usage = "class App { Job job = x -> x.length(); }";
    p.file("Task.java", parent);
    p.file("Job.java", "interface Job extends Task {}");
    p.file("App.java", usage);
    p.index();
    let outline = p.query(json!({"kind":"outline","path":"App.java","text":usage,"query":"Job"}));
    // Имя поля job тоже совпадает с запросом без учёта регистра.
    assert_eq!(outline["items"].as_array().unwrap().len(), 2);
    assert_eq!(outline["items"][0]["kind"], "field");
    assert_eq!(outline["items"][1]["kind"], "lambda");
    assert_eq!(outline["items"][1]["name"], "->");
    let mut up = request("definition", "App.java", usage, "->");
    let found = p.query(up.clone());
    assert_eq!(found["items"][0]["name"], "run", "{found}");
    for name in ["Task", "run", "show"] {
        let reply = p.query(request("implementation", "Task.java", parent, name));
        let items = reply["items"].as_array().unwrap();
        if name == "show" {
            assert!(items.is_empty(), "{reply}");
            continue;
        }
        assert_eq!(items.len(), 1, "{reply}");
        assert_eq!(items[0]["name"], "->");
    }
    up["overlays"] =
        json!([{"path":"Job.java","text":"interface Job extends Task { int other(String arg); }"}]);
    assert_eq!(p.query(up)["items"], json!([]));
}

#[test]
fn reindex_changed_formats_only() {
    let p = Project::new();
    for (name, src) in [
        ("Test.java", "class Test {}"),
        ("model.py", "class Model: pass"),
        ("lib.go", "package app"),
    ] {
        p.file(name, src);
    }
    p.index();
    for key in ["java", "py"] {
        let path = p.snapshot(key);
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.contains("\"version\":3"));
        fs::write(path, text.replace("\"version\":3", "\"version\":2")).unwrap();
    }
    let updated = p.index().pop().unwrap();
    assert_eq!(updated["parsed"], 2);
    assert_eq!(updated["reused"], 1);
    assert_eq!(p.index().pop().unwrap()["reused"], 3);
}
