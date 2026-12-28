mod limits;

use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};
use std::path::PathBuf;
use std::process::ExitCode;
use stroka_index::{Request, Result};

#[derive(Deserialize)]
struct Input {
    root: PathBuf,
    request: Option<Request>,
}

fn line(value: impl Serialize) -> Result<()> {
    let mut out = io::stdout().lock();
    serde_json::to_writer(&mut out, &value)?;
    out.write_all(b"\n")?;
    out.flush()?;
    Ok(())
}

fn run() -> Result<()> {
    limits::apply()?;
    let mut args = std::env::args().skip(1);
    let command = args.next().unwrap_or_default();
    if !matches!(command.as_str(), "index" | "query") || args.next().is_some() {
        return Err("нужна команда index или query".into());
    }
    // Запас нужен для JSON с экранированными символами.
    let mut input = io::stdin().lock().take(100 * 1024 * 1024);
    let Input { root, request } =
        serde_json::from_reader(&mut input).map_err(|_| "неверный запрос к индексу")?;
    if input.limit() == 0 {
        return Err("слишком большой запрос к индексу".into());
    }
    match command.as_str() {
        "index" => line(stroka_index::index(&root, line)?),
        _ => {
            let req: Request = request.ok_or("нет параметров навигации")?;
            line(stroka_index::query(&root, req)?)
        }
    }
}

fn main() -> ExitCode {
    if let Err(error) = run() {
        eprintln!("{error}");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
