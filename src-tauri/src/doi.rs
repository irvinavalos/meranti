//! Looks up publications at doi.org. Only when the user asks, and only the DOI is sent.

use std::time::Duration;

use ureq::Error;

const MOST: u64 = 200_000;

/// The address of a DOI; `None` if it isn't one.
fn address(doi: &str) -> Option<String> {
    let (prefix, rest) = doi.split_once('/')?;
    let is_prefix = prefix.strip_prefix("10.").is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit() || b == b'.'));
    if !is_prefix || rest.is_empty() || doi.len() > 500 {
        return None;
    }
    let mut url = format!("https://doi.org/{prefix}/");
    for b in rest.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~/:;()".contains(&b) {
            url.push(b as char);
        } else {
            url += &format!("%{b:02X}");
        }
    }
    Some(url)
}

fn fetch(doi: &str) -> Result<String, String> {
    let url = address(doi).ok_or("This isn't a DOI. One looks like 10.1093/comjnl/27.2.97.")?;
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).https_only(true).user_agent("Underleaf").build().into();
    let mut response = agent.get(&url).header("Accept", "application/x-bibtex").call().map_err(|e| match e {
        Error::StatusCode(404) => format!("There is nothing with the DOI {doi}."),
        Error::StatusCode(406) => format!("There is no BibTeX entry for {doi}."),
        Error::StatusCode(code) => format!("doi.org couldn't answer just now ({code}). Try again later."),
        e => format!("Looking up a DOI needs a connection, and doi.org couldn't be reached. {e}"),
    })?;
    let text = response.body_mut().with_config().limit(MOST).read_to_string().map_err(|e| format!("The answer of doi.org can't be read. {e}"))?;
    let text = text.trim();
    if text.starts_with('@') { Ok(text.into()) } else { Err(format!("There is no BibTeX entry for {doi}.")) }
}

/// The BibTeX entry of a publication, as its publisher registered it.
#[tauri::command(async)]
pub fn look_up_doi(doi: String) -> Result<String, String> {
    fetch(&doi)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_goes_to_doi_org() {
        assert_eq!(address("10.1002/(SICI)1<2::A>3.0;2-#?x").unwrap(), "https://doi.org/10.1002/(SICI)1%3C2::A%3E3.0;2-%23%3Fx");
        for bad in ["", "10.1000", "10./x", "11.1/x", "evil.com/10.1/x", "10.a/x", "10.1/"] {
            assert!(address(bad).is_none(), "{bad}");
        }
    }

    #[test]
    #[ignore = "needs a connection"]
    fn finds_publications() {
        assert!(fetch("10.1093/comjnl/27.2.97").unwrap().contains("Literate Programming"));
        assert!(fetch("10.48550/arXiv.1706.03762").unwrap().contains("Vaswani"));
        assert!(fetch("10.1000/doesnotexist").unwrap_err().contains("nothing"));
    }
}
