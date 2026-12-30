//! Asks GitHub for the newest release. Only when the user asks, and nothing about them is sent.

use std::time::Duration;

use serde::Serialize;
use tauri::AppHandle;

use crate::outside;

/// GitHub sends this address on to the page of the newest release, whose name ends in its tag.
const LATEST: &str = "https://github.com/irvinavalos/meranti/releases/latest";

#[derive(Serialize, Debug, PartialEq)]
pub struct Update {
    /// The newest release.
    version: String,
    /// Whether it is newer than this app.
    newer: bool,
}

/// `v1.2.3` or `1.2.3`.
fn numbers(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.strip_prefix('v').unwrap_or(version).split('.').map(|n| n.parse().ok());
    let all = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(all)
}

fn check(address: &str, current: &str, proxy: Option<ureq::Proxy>) -> Result<Update, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        // Where it leads is the answer; the page itself isn't needed.
        .max_redirects(0)
        .max_redirects_will_error(false)
        .user_agent("Meranti")
        .proxy(proxy)
        .build()
        .into();
    let response = agent.get(address).call().map_err(|e| match e {
        ureq::Error::StatusCode(code) => format!("GitHub couldn't tell ({code}). Try again later, or look at the release page."),
        e => format!("Checking for updates needs a connection, and GitHub couldn't be reached. {e}"),
    })?;
    let page = response.headers().get("location").and_then(|l| l.to_str().ok()).unwrap_or_default();
    let tag = page.rsplit_once("/releases/tag/").map_or("", |(_, tag)| tag);
    let latest = numbers(tag).ok_or("GitHub's answer didn't name a version. The release page has the newest one.")?;
    let [a, b, c] = latest;
    Ok(Update { version: format!("{a}.{b}.{c}"), newer: numbers(current).is_some_and(|current| latest > current) })
}

#[tauri::command(async)]
pub fn check_for_updates(app: AppHandle) -> Result<Update, String> {
    check(LATEST, &app.package_info().version.to_string(), ureq::Proxy::try_from_env())
}

/// The page of the newest release, in the browser.
#[tauri::command(async)]
pub fn open_releases() -> Result<(), String> {
    outside::open(LATEST).map_err(|_| format!("Couldn't open a browser. The releases are at {LATEST}"))
}

/// The manual of this version, in the browser.
#[tauri::command(async)]
pub fn open_manual(app: AppHandle) -> Result<(), String> {
    let address = format!("https://github.com/irvinavalos/meranti/blob/v{}/docs/guide.md", app.package_info().version);
    outside::open(&address).map_err(|_| format!("Couldn't open a browser. The manual is at {address}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    /// What `check` makes of an answer, and what it had sent.
    fn answered(answer: &'static str, current: &str) -> (Result<Update, String>, String) {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/releases/latest", server.local_addr().unwrap());
        let asked = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = Vec::new();
            let mut some = [0; 1024];
            while !request.ends_with(b"\r\n\r\n") {
                let n = stream.read(&mut some).unwrap();
                request.extend_from_slice(&some[..n]);
            }
            write!(stream, "HTTP/1.1 {answer}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            String::from_utf8(request).unwrap()
        });
        (check(&address, current, None), asked.join().unwrap())
    }

    #[test]
    fn compares_with_the_newest_release() {
        let latest = "302 Found\r\nLocation: https://github.com/irvinavalos/meranti/releases/tag/v0.10.0";
        for (current, newer) in [("0.9.9", true), ("0.10.0", false), ("0.10.1", false), ("1.0.0", false)] {
            assert_eq!(answered(latest, current).0, Ok(Update { version: "0.10.0".into(), newer }), "{current}");
        }
    }

    #[test]
    fn sends_nothing_about_the_user() {
        let (_, request) = answered("302 Found\r\nLocation: /releases/tag/v1.0.0", "0.1.0");
        let mut names: Vec<_> = request.lines().skip(1).filter_map(|l| Some(l.split_once(':')?.0.to_lowercase())).collect();
        names.sort();
        assert_eq!(names, ["accept", "accept-encoding", "host", "user-agent"], "{request}");
        assert!(request.to_lowercase().contains("user-agent: meranti\r\n") && !request.contains("0.1.0"), "{request}");
    }

    #[test]
    fn says_when_there_is_no_answer() {
        assert!(answered("503 Unavailable", "0.1.0").0.unwrap_err().contains("503"));
        for odd in ["200 OK", "302 Found\r\nLocation: /releases", "302 Found\r\nLocation: /releases/tag/nightly"] {
            assert!(answered(odd, "0.1.0").0.unwrap_err().contains("didn't name a version"), "{odd}");
        }
        assert!(check("http://127.0.0.1:1/", "0.1.0", None).unwrap_err().contains("needs a connection"));
    }

    #[test]
    #[ignore = "needs a connection"]
    fn finds_the_releases() {
        assert!(check(LATEST, "0.0.1", ureq::Proxy::try_from_env()).unwrap().newer);
    }
}
