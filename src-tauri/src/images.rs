//! Bringing images into a document: copying them next to the markdown file
//! and producing the URL that goes into the markdown.

use std::fs;
use std::path::{Component, Path, PathBuf};

use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};

pub const IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "ico", "tif", "tiff",
];

/// Folder, next to the document, that imported images are copied into.
pub const IMAGE_DIR: &str = "images";

/// Characters that must be escaped inside a markdown link destination.
const URL_UNSAFE: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'<')
    .add(b'>')
    .add(b'`')
    .add(b'(')
    .add(b')')
    .add(b'[')
    .add(b']')
    .add(b'#')
    .add(b'?')
    .add(b'%')
    .add(b'{')
    .add(b'}');

pub fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| IMAGE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn encode_segments<'a>(segments: impl Iterator<Item = &'a str>) -> String {
    segments
        .map(|s| utf8_percent_encode(s, URL_UNSAFE).to_string())
        .collect::<Vec<_>>()
        .join("/")
}

/// `file://` URL for an absolute path.
pub fn file_url(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let text = text.trim_start_matches("//?/");
    let encoded = encode_segments(text.split('/'));
    if encoded.starts_with('/') {
        format!("file://{encoded}")
    } else {
        format!("file:///{encoded}")
    }
}

/// URL of `path` relative to `base`, if `path` is inside `base`.
fn relative_url(path: &Path, base: &Path) -> Option<String> {
    let rest = path.strip_prefix(base).ok()?;
    let mut segments = Vec::new();
    for component in rest.components() {
        match component {
            Component::Normal(s) => segments.push(s.to_str()?),
            _ => return None,
        }
    }
    Some(encode_segments(segments.into_iter()))
}

/// Picks a file name inside `dir` for `name`. Reuses an existing file with
/// identical `contents`, otherwise appends a numeric suffix until it is free.
fn free_target(dir: &Path, name: &str, contents: &[u8]) -> (PathBuf, bool) {
    let name_path = Path::new(name);
    let stem = name_path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("image");
    let ext = name_path.extension().and_then(|s| s.to_str()).unwrap_or("png");
    let mut n = 0;
    loop {
        let candidate = if n == 0 {
            dir.join(format!("{stem}.{ext}"))
        } else {
            dir.join(format!("{stem}-{n}.{ext}"))
        };
        if !candidate.exists() {
            return (candidate, false);
        }
        if fs::read(&candidate).map(|c| c == contents).unwrap_or(false) {
            return (candidate, true);
        }
        n += 1;
    }
}

/// Removes anything path-like from a file name supplied by the frontend.
fn sanitize_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_string();
    if cleaned.is_empty() {
        "image.png".into()
    } else {
        cleaned
    }
}

/// Stores image `contents` in the `images` folder next to `doc` and returns
/// the relative URL to use in the markdown.
pub fn store_bytes(doc: &Path, name: &str, contents: &[u8]) -> Result<String, String> {
    let name = sanitize_name(name);
    if !is_image(Path::new(&name)) {
        return Err(format!("“{name}” is not a supported image type"));
    }
    let doc_dir = doc.parent().ok_or("The document has no parent folder")?;
    let dir = doc_dir.join(IMAGE_DIR);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let (target, exists) = free_target(&dir, &name, contents);
    if !exists {
        fs::write(&target, contents)
            .map_err(|e| format!("Could not write {}: {e}", target.display()))?;
    }
    relative_url(&target, doc_dir).ok_or_else(|| "Could not build the image path".to_string())
}

/// Makes the image at `source` usable from the document at `doc`.
///
/// * Unsaved document: the image stays where it is and is linked by `file://` URL.
/// * Image already inside the document's folder: linked by relative path.
/// * Otherwise: copied into the `images` folder next to the document.
pub fn import(source: &Path, doc: Option<&Path>) -> Result<String, String> {
    if !is_image(source) {
        return Err(format!("{} is not a supported image type", source.display()));
    }
    if !source.is_file() {
        return Err(format!("{} does not exist", source.display()));
    }
    let Some(doc) = doc else {
        return Ok(file_url(source));
    };
    let doc_dir = doc.parent().ok_or("The document has no parent folder")?;
    if let Some(url) = relative_url(source, doc_dir) {
        return Ok(url);
    }
    let contents =
        fs::read(source).map_err(|e| format!("Could not read {}: {e}", source.display()))?;
    let name = source.file_name().and_then(|n| n.to_str()).unwrap_or("image.png");
    store_bytes(doc, name, &contents)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsaved_document_links_by_file_url() {
        let dir = tempfile::tempdir().unwrap();
        let img = dir.path().join("my pic.png");
        fs::write(&img, b"x").unwrap();
        let url = import(&img, None).unwrap();
        assert!(url.starts_with("file:///"));
        assert!(url.ends_with("my%20pic.png"));
        assert!(!url.contains('\\'));
    }

    #[test]
    fn image_inside_document_folder_is_linked_relatively() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("art")).unwrap();
        let img = dir.path().join("art").join("a (1).png");
        fs::write(&img, b"x").unwrap();
        let doc = dir.path().join("doc.md");
        assert_eq!(import(&img, Some(&doc)).unwrap(), "art/a%20%281%29.png");
        assert!(!dir.path().join(IMAGE_DIR).exists());
    }

    #[test]
    fn outside_image_is_copied_and_deduplicated() {
        let docs = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let doc = docs.path().join("doc.md");
        let img = other.path().join("pic.png");
        fs::write(&img, b"one").unwrap();

        assert_eq!(import(&img, Some(&doc)).unwrap(), "images/pic.png");
        // Same content again reuses the copy.
        assert_eq!(import(&img, Some(&doc)).unwrap(), "images/pic.png");
        // Different content under the same name gets a new file.
        fs::write(&img, b"two").unwrap();
        assert_eq!(import(&img, Some(&doc)).unwrap(), "images/pic-1.png");
        assert_eq!(fs::read(docs.path().join("images/pic.png")).unwrap(), b"one");
        assert_eq!(fs::read(docs.path().join("images/pic-1.png")).unwrap(), b"two");
    }

    #[test]
    fn rejects_non_images() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("notes.txt");
        fs::write(&file, b"x").unwrap();
        assert!(import(&file, None).is_err());
        assert!(store_bytes(&dir.path().join("d.md"), "evil.exe", b"x").is_err());
    }

    #[test]
    fn stored_names_cannot_escape_the_image_folder() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("doc.md");
        let url = store_bytes(&doc, "../../up.png", b"x").unwrap();
        assert_eq!(url, "images/up.png");
        assert!(dir.path().join("images/up.png").is_file());
    }
}
