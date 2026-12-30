//! Starting programs of the user's computer. An AppImage brings libraries, and tells its own
//! process through the environment where they are. Git or Python would take the wrong ones.

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

/// What the start script of the AppImage sets besides paths into it.
const SET_BY_APPIMAGE: [&str; 5] = ["APPDIR", "APPIMAGE", "ARGV0", "OWD", "GTK_THEME"];

/// What has to change in the environment; `None` means it has to go.
fn changes(appdir: &Path, vars: impl Iterator<Item = (OsString, OsString)>) -> Vec<(OsString, Option<OsString>)> {
    vars.filter_map(|(name, value)| {
        if SET_BY_APPIMAGE.iter().any(|v| name == *v) {
            return Some((name, None));
        }
        let all: Vec<PathBuf> = std::env::split_paths(&value).collect();
        let own: Vec<&PathBuf> = all.iter().filter(|p| !p.starts_with(appdir)).collect();
        if own.len() == all.len() {
            return None;
        }
        let left = own.iter().any(|p| !p.as_os_str().is_empty()).then(|| std::env::join_paths(&own).ok()).flatten();
        Some((name, left))
    })
    .collect()
}

/// Where the files of the AppImage are, if this is one.
fn appdir() -> Option<PathBuf> {
    // The variable alone could come from another AppImage that started this app.
    std::env::var_os("APPDIR").map(PathBuf::from).filter(|d| !d.as_os_str().is_empty() && std::env::current_exe().is_ok_and(|exe| exe.starts_with(d)))
}

/// The path as meant where the app was started. An AppImage has gone to another folder since.
pub fn from_start(path: PathBuf) -> PathBuf {
    match std::env::var_os("OWD").filter(|_| appdir().is_some()) {
        Some(folder) => Path::new(&folder).join(path),
        None => path,
    }
}

/// `Command::new` with the environment the user has outside the app.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut cmd = Command::new(program);
    if let Some(appdir) = appdir() {
        for (name, value) in changes(&appdir, std::env::vars_os()) {
            match value {
                Some(value) => cmd.env(name, value),
                None => cmd.env_remove(name),
            };
        }
    }
    cmd
}

/// Show a folder or an address in the program the user has for it.
pub fn open(target: impl AsRef<OsStr>) -> std::io::Result<()> {
    let mut child = command("xdg-open").arg(target).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// The same for a file, and an error if there is no program for it. That is known only once the
/// starter ends, but some stay for as long as the program is open.
pub fn open_file(path: &Path) -> Result<(), String> {
    let failed = || format!("No program on this computer opens {}.", path.file_name().unwrap_or_default().to_string_lossy());
    let mut child = command("xdg-open").arg(path).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_| failed())?;
    for _ in 0..20 {
        if let Ok(Some(status)) = child.try_wait() {
            return if status.success() { Ok(()) } else { Err(failed()) };
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_what_the_appimage_added_goes() {
        let vars = [
            ("HOME", "/home/a"),
            ("PATH", "/tmp/.mount_x/usr/bin:/usr/bin:/bin"),
            ("LD_LIBRARY_PATH", "/tmp/.mount_x/usr/lib:"),
            ("GIO_EXTRA_MODULES", "/tmp/.mount_x/usr/lib/gio"),
            ("GTK_THEME", "Adwaita:light"),
            ("GDK_BACKEND", "wayland"),
            ("APPDIR", "/tmp/.mount_x"),
        ];
        let found = changes(Path::new("/tmp/.mount_x"), vars.into_iter().map(|(k, v)| (k.into(), v.into())));
        let expected: Vec<(OsString, Option<OsString>)> = vec![
            ("PATH".into(), Some("/usr/bin:/bin".into())),
            ("LD_LIBRARY_PATH".into(), None),
            ("GIO_EXTRA_MODULES".into(), None),
            ("GTK_THEME".into(), None),
            ("APPDIR".into(), None),
        ];
        assert_eq!(found, expected);
    }
}
