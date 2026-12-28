//! До успешного сброса результата читатели видят предыдущий снимок.
//! В Linux при аварийной остановке во время разбора анонимный файл
//! освобождается ядром, даже если процесс не смог выполнить Drop.
use crate::Result;
use cap_std::fs::{Dir, File, OpenOptions};
#[cfg(target_os = "linux")]
use std::io::Seek;
use std::io::{self, BufWriter, Write};
use std::time::{SystemTime, UNIX_EPOCH};

fn create(dir: &Dir, name: &str) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.create_new(true).read(true).write(true);
    #[cfg(unix)]
    {
        use cap_fs_ext::OpenOptionsExt;
        options.mode(0o600);
    }
    dir.open_with(name, &options)
}

#[cfg(target_os = "linux")]
fn temporary(dir: &Dir, name: &str) -> io::Result<File> {
    use std::os::fd::{AsRawFd, FromRawFd};
    // SAFETY: открытый каталог и строка "." действительны до возврата openat.
    let fd = unsafe {
        libc::openat(
            dir.as_raw_fd(),
            c".".as_ptr(),
            libc::O_TMPFILE | libc::O_RDWR | libc::O_CLOEXEC,
            0o600u32,
        )
    };
    if fd >= 0 {
        // SAFETY: получен новый открытый дескриптор, передаём его одному File.
        return Ok(unsafe { File::from_raw_fd(fd) });
    }
    // Не все файловые системы поддерживают O_TMPFILE. Удаляем временное
    // имя до разбора и после успеха скопируем готовые данные по дескриптору.
    let file = create(dir, name)?;
    dir.remove_file(name)?;
    Ok(file)
}

#[cfg(target_os = "linux")]
fn link(dir: &Dir, file: &File, name: &str) -> io::Result<bool> {
    use std::{ffi::CString, os::fd::AsRawFd};
    let name = CString::new(name)?;
    // SAFETY: fd и строка живы до конца вызова. Передаётся только имя
    // временного файла, сгенерированное этим процессом, без компонентов пути.
    let result = unsafe {
        libc::linkat(
            file.as_raw_fd(),
            c"".as_ptr(),
            dir.as_raw_fd(),
            name.as_ptr(),
            libc::AT_EMPTY_PATH,
        )
    };
    if result == 0 {
        return Ok(true);
    }

    // На ядрах без поддержки AT_EMPTY_PATH для обычного пользователя
    // связываем тот же анонимный файл через дескриптор в procfs. Это
    // позволяет избежать копирования всего индекса и второго fsync.
    let path = CString::new(format!("/proc/self/fd/{}", file.as_raw_fd()))?;
    // SAFETY: дескриптор остаётся открытым, обе строки действительны.
    // Ссылка разрешается только для источника из /proc/self/fd. Имя
    // назначения в каталоге кеша должно отсутствовать.
    let result = unsafe {
        libc::linkat(
            libc::AT_FDCWD,
            path.as_ptr(),
            dir.as_raw_fd(),
            name.as_ptr(),
            libc::AT_SYMLINK_FOLLOW,
        )
    };
    Ok(result == 0)
}

pub(crate) fn replace(
    dir: &Dir,
    destination: &str,
    write: impl FnOnce(&mut BufWriter<File>) -> Result<()>,
) -> Result<()> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
    let name = format!(".pending-{}-{now}", std::process::id());
    #[cfg(target_os = "linux")]
    let file = temporary(dir, &name)?;
    #[cfg(not(target_os = "linux"))]
    let file = create(dir, &name)?;
    let mut named = !cfg!(target_os = "linux");
    let result = (|| -> Result<()> {
        let mut writer = BufWriter::new(file);
        write(&mut writer)?;
        writer.flush()?;
        writer.get_ref().sync_all()?;
        #[cfg(target_os = "linux")]
        if !link(dir, writer.get_ref(), &name)? {
            let mut final_file = create(dir, &name)?;
            named = true;
            writer.get_mut().rewind()?;
            io::copy(writer.get_mut(), &mut final_file)?;
            final_file.sync_all()?;
        }
        named = true;
        drop(writer);
        dir.rename(&name, dir, destination)?;
        Ok(())
    })();
    if named && result.is_err() {
        let _ = dir.remove_file(name);
    }
    result
}
