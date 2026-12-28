//! Анализ одного пространства. Чтение снимка и запросы редактора не меняют файлы.
mod atomic;
mod cache;
mod matching;
mod model;
mod query;
mod syntax;
mod update;
mod workspace;

pub use model::{Buffer, Hit, Kind, Progress, Request, Response, Status, Symbol};
use std::path::Path;

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

/// Сверяет снимок с диском. События приходят только при изменениях исходников.
pub fn index(path: &Path, progress: impl FnMut(Progress) -> Result<()>) -> Result<Status> {
    update::run(&workspace::open(path)?, progress)
}

/// Использует несохранённые документы только в пределах одного запроса.
pub fn query(path: &Path, request: Request) -> Result<Response> {
    query::run(&workspace::open(path)?, request)
}
