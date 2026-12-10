mod images;
mod markdown;
mod pdf;

use std::fs;
use std::path::{Path, PathBuf};

use tauri::ipc::{InvokeBody, Request};
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[tauri::command]
fn render_markdown(markdown: String) -> String {
    markdown::render(&markdown)
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Could not open {path}: {e}"))
}

#[tauri::command]
fn write_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| format!("Could not save {path}: {e}"))
}

/// Makes an image file on disk usable from the document and returns the URL
/// to put in the markdown.
#[tauri::command]
fn import_image(source: String, doc: Option<String>) -> Result<String, String> {
    images::import(Path::new(&source), doc.as_deref().map(Path::new))
}

fn header(request: &Request<'_>, name: &str) -> Result<String, String> {
    let raw = request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("Missing {name} header"))?;
    Ok(percent_encoding::percent_decode_str(raw)
        .decode_utf8_lossy()
        .into_owned())
}

/// Stores pasted or dropped image data next to the document. The image bytes
/// are the raw request body; the document path and file name travel as
/// percent-encoded headers.
#[tauri::command]
fn save_image(request: Request<'_>) -> Result<String, String> {
    let doc = header(&request, "x-doc-path")?;
    let name = header(&request, "x-file-name")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary image data".into());
    };
    images::store_bytes(Path::new(&doc), &name, bytes)
}

/// Lets the webview load one image file through the asset protocol.
/// Only files with an image extension are ever allowed.
#[tauri::command]
fn allow_image(app: AppHandle, path: String) -> Result<String, String> {
    // Rebuilding from components gives the separators the platform expects.
    let path: PathBuf = PathBuf::from(path).components().collect();
    if !images::is_image(&path) {
        return Err("Not an image file".into());
    }
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// A file passed on the command line (for example via "Open with").
#[tauri::command]
fn initial_file() -> Option<String> {
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
}

/// Writes the current print layout of the window to a PDF file.
/// Returns `false` when the platform cannot write the file directly and the
/// system print dialog (which offers "Save as PDF") was opened instead.
#[tauri::command]
async fn export_pdf(window: WebviewWindow, path: String, paper: String) -> Result<bool, String> {
    pdf::export(&window, Path::new(&path), pdf::Paper::parse(&paper)).await
}

#[tauri::command]
fn print_document(window: WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

fn build_menu(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, label: &str, accel: Option<&str>| {
        let mut builder = MenuItemBuilder::with_id(id, label);
        if let Some(accel) = accel {
            builder = builder.accelerator(accel);
        }
        builder.build(app)
    };

    let mut file = SubmenuBuilder::new(app, "File")
        .item(&item("new", "New", Some("CmdOrCtrl+N"))?)
        .item(&item("open", "Open…", Some("CmdOrCtrl+O"))?)
        .separator()
        .item(&item("save", "Save", Some("CmdOrCtrl+S"))?)
        .item(&item("save_as", "Save As…", Some("CmdOrCtrl+Shift+S"))?)
        .separator()
        .item(&item("insert_image", "Insert Image…", Some("CmdOrCtrl+Shift+I"))?)
        .separator()
        .item(&item("export_pdf", "Export as PDF…", Some("CmdOrCtrl+E"))?)
        .item(&item("print", "Print…", Some("CmdOrCtrl+P"))?);
    if !cfg!(target_os = "macos") {
        file = file.separator().item(&item("quit", "Exit", None)?);
    }
    let file = file.build()?;

    let mut edit = SubmenuBuilder::new(app, "Edit");
    if cfg!(target_os = "macos") {
        edit = edit.undo().redo().separator();
    }
    let edit = edit.cut().copy().paste().separator().select_all().build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item("mode_split", "Markdown with Preview", Some("CmdOrCtrl+1"))?)
        .item(&item("mode_wysiwyg", "WYSIWYG", Some("CmdOrCtrl+2"))?)
        .separator()
        .item(&item("fonts", "WYSIWYG Fonts…", None)?)
        .build()?;

    #[allow(unused_mut)]
    let mut menu = MenuBuilder::new(app);
    #[cfg(target_os = "macos")]
    {
        let app_menu = SubmenuBuilder::new(app, "MdEdit")
            .about(None)
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .item(&item("quit", "Quit MdEdit", Some("CmdOrCtrl+Q"))?)
            .build()?;
        menu = menu.item(&app_menu);
    }
    let menu = menu.items(&[&file, &edit, &view]).build()?;
    app.set_menu(menu)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            build_menu(app.handle())?;
            Ok(())
        })
        // Every menu entry is handled by the frontend, which owns the document.
        .on_menu_event(|app, event| {
            let _ = app.emit("menu", event.id().0.as_str());
        })
        .invoke_handler(tauri::generate_handler![
            render_markdown,
            read_file,
            write_file,
            import_image,
            save_image,
            allow_image,
            initial_file,
            export_pdf,
            print_document,
        ])
        .build(tauri::generate_context!())
        .expect("error while building MdEdit");

    app.run(|_app, _event| {
        // macOS delivers "Open with" requests as an event rather than an argument.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = _event {
            if let Some(path) = urls.iter().find_map(|u| u.to_file_path().ok()) {
                let _ = _app.emit("open-file", path.to_string_lossy().into_owned());
            }
        }
    });
}
