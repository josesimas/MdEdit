# MdEdit

A WYSIWYG markdown editor written in Rust and using Tauri for cross platform. To be run in Windows, MacOS and Linux. Simple editor with the option to compose the markdown directly in text with a viewer side by side or to edit the markdown as if it was a Word document. Includes a tool bar across the top with icons for formatting the selected text.

## Features

- **Two editing modes**, switchable from the toolbar or the View menu:
  - **Markdown** – the markdown source on the left and a live preview on the right, with a draggable divider and synchronised scrolling.
  - **WYSIWYG** – edit the formatted document directly, like a word processor.
- **Formatting toolbar** that works on the selection in both modes: bold, italic, strikethrough, inline code, headings 1–3, bulleted, numbered and task lists, quotes, code blocks, links, images, tables and horizontal rules, plus undo and redo.
- **Images** – insert from the toolbar, drop image files on the window, or paste an image from the clipboard. Images are copied into an `images` folder next to the document and linked with a relative path.
- **Fonts** – choose the font and size used in WYSIWYG mode, separately for text and for code, from the toolbar or the View menu.
- **Export to PDF** and printing.
- New / Open / Save / Save As with native dialogs, a prompt for unsaved changes, and opening `.md` files dropped on the window or passed on the command line.
- GitHub-flavoured markdown: tables, task lists, strikethrough, autolinks and footnotes.
- Light and dark themes that follow the operating system.

### Keyboard shortcuts

| Action | Shortcut (`Cmd` instead of `Ctrl` on macOS) |
| --- | --- |
| New / Open / Save / Save As | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` |
| Export as PDF / Print | `Ctrl+E` / `Ctrl+P` |
| Insert image | `Ctrl+Shift+I` |
| Bold / Italic / Link | `Ctrl+B` / `Ctrl+I` / `Ctrl+K` |
| Markdown mode / WYSIWYG mode | `Ctrl+1` / `Ctrl+2` |

### Notes

- Switching to WYSIWYG mode keeps the original markdown text of everything you do not edit. Blocks you change are rewritten in a standard markdown style.
- In a document that has not been saved yet, images picked from disk are linked by their full path. Save the document first to have them copied next to it.
- PDF export writes the file directly on Windows. On macOS and Linux it opens the system print dialog, where you can choose "Save as PDF".

## Building

Prerequisites:

- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Node.js](https://nodejs.org/) 20 or newer
- The [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform (WebView2 on Windows, Xcode command line tools on macOS, WebKitGTK and friends on Linux)

```sh
npm install

# Run in development mode with hot reload
npm run tauri dev

# Build a release binary and installers for the current platform
npm run tauri build
```

The release binary is written to `src-tauri/target/release/`, and installers to `src-tauri/target/release/bundle/`.

Run the Rust tests with:

```sh
cd src-tauri
cargo test
```

## Project layout

| Path | Contents |
| --- | --- |
| `src-tauri/src/lib.rs` | Application entry point: commands, native menu |
| `src-tauri/src/markdown.rs` | Markdown → sanitised HTML (comrak + ammonia) for the preview and PDF |
| `src-tauri/src/images.rs` | Copying images next to the document |
| `src-tauri/src/pdf.rs` | PDF export |
| `src/main.ts` | Frontend wiring: document state, files, modes |
| `src/source-editor.ts` | Markdown source editor (CodeMirror) |
| `src/wysiwyg-editor.ts` | WYSIWYG editor (Milkdown) |
| `src/preview.ts` | Live preview and scroll synchronisation |
| `src/toolbar.ts` | Toolbar |
| `src/fonts.ts`, `src/font-dialog.ts` | WYSIWYG font settings |

## License

[GPL-3.0](LICENSE)
