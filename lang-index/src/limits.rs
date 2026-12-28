#[cfg(target_os = "linux")]
pub(crate) fn apply() -> stroka_index::Result<()> {
    use std::{env, io};
    let memory = match env::var("STROKA_INDEX_MEMORY_MIB") {
        Err(env::VarError::NotPresent) => Some(256),
        Ok(value) => value
            .parse::<u64>()
            .ok()
            .filter(|n| (64..=4096).contains(n)),
        Err(_) => None,
    }
    .ok_or("STROKA_INDEX_MEMORY_MIB должен быть целым числом от 64 до 4096")?;
    // Пределы действуют только на этот процесс. Ограничения, унаследованные
    // от родителя, можно ужесточить, но нельзя поднимать.
    for (resource, bytes, name) in [
        (libc::RLIMIT_CORE, 0, "размер дампа"),
        (
            libc::RLIMIT_AS,
            memory * 1024 * 1024,
            "адресное пространство",
        ),
    ] {
        let mut lim = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        // SAFETY: указатели ссылаются на инициализированную структуру rlimit,
        // доступную в течение синхронного системного вызова.
        if unsafe { libc::getrlimit(resource, &mut lim) } != 0 {
            return Err(format!(
                "не удалось прочитать ограничение «{name}»: {}",
                io::Error::last_os_error()
            )
            .into());
        }
        let limit = libc::rlim_t::try_from(bytes)?;
        lim.rlim_cur = lim.rlim_cur.min(limit);
        lim.rlim_max = lim.rlim_max.min(limit);
        // SAFETY: оба поля заданы, нижняя граница не превышает верхнюю.
        if unsafe { libc::setrlimit(resource, &lim) } != 0 {
            return Err(format!(
                "не удалось ограничить {name}: {}",
                io::Error::last_os_error()
            )
            .into());
        }
    }
    Ok(())
}

#[cfg(not(target_os = "linux"))]
pub(crate) fn apply() -> stroka_index::Result<()> {
    Ok(())
}
