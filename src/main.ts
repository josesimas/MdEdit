import '@milkdown/crepe/theme/common/style.css';
import './styles.css';

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { confirm, message, open, save } from '@tauri-apps/plugin-dialog';

import { askForLink } from './dialogs';
import { chooseFonts } from './font-dialog';
import { applyFonts, loadFonts } from './fonts';
import { displayUrl, importImage, saveImageData } from './images';
import { basename, extension, IMAGE_EXTENSIONS, MARKDOWN_EXTENSIONS, stem } from './paths';
import { Preview, renderToFragment } from './preview';
import { SourceEditor } from './source-editor';
import { Toolbar, type ToolbarAction } from './toolbar';
import type { EditorSurface, FormatCommand, Mode } from './types';
import { WysiwygEditor } from './wysiwyg-editor';

const APP_NAME = 'MdEdit';
const SAVE = 'Save';
const DONT_SAVE = "Don't Save";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const splitView = $('split-view');
const wysiwygView = $('wysiwyg-view');
const sourcePane = $('source-pane');
const previewPane = $('preview-pane');
const printRoot = $('print-root');
const statusMessage = $('status-message');
const statusPosition = $('status-position');
const statusCounts = $('status-counts');

const appWindow = getCurrentWindow();
const isWindows = /Windows/i.test(navigator.userAgent);

// ---- Document state ------------------------------------------------------------------------

const doc = {
  /** Where the document is saved, or null for a new document. */
  path: null as string | null,
  /** Current markdown, always with "\n" line endings. */
  text: '',
  /** Markdown as last saved or loaded. */
  savedText: '',
  /** Whether the file on disk uses CRLF line endings (restored on save). */
  crlf: false,
};

let mode: Mode = 'split';
/** Markdown the WYSIWYG editor reported right after loading, before any edit. */
let wysiwygBaseline: string | null = null;
/** Whether the user changed the document while in WYSIWYG mode. */
let wysiwygTouched = false;
/** Which pane's scrolling the other one follows. */
let scrollDriver: 'source' | 'preview' = 'source';

const isDirty = () => doc.text !== doc.savedText;
const docName = () => (doc.path ? basename(doc.path) : 'Untitled');

// ---- Editors -------------------------------------------------------------------------------

const preview = new Preview(previewPane, $('preview'), () => {
  if (scrollDriver === 'source') preview.scrollToLine(source.topLine());
});

const source = new SourceEditor({
  parent: sourcePane,
  onChange(text) {
    doc.text = text;
    preview.update(text, doc.path);
    scheduleRefresh();
  },
  onSelectionChange: () => scheduleRefresh(),
  onScroll() {
    if (mode === 'split' && scrollDriver === 'source') preview.scrollToLine(source.topLine());
  },
});

const wysiwyg = new WysiwygEditor({
  root: $('wysiwyg-root'),
  onChange(markdown) {
    // Loading may report the document once; that is not an edit.
    if (!wysiwygTouched && markdown === wysiwygBaseline) return;
    wysiwygTouched = true;
    doc.text = markdown;
    scheduleRefresh();
  },
  onSelectionChange: () => scheduleRefresh(),
  resolveImage: (url) => displayUrl(url, doc.path),
  uploadImage: (file) => storeImageFile(file),
});

/** Fonts of the WYSIWYG editor, chosen by the user. */
let fonts = loadFonts();
applyFonts(fonts);

const surface = (): EditorSurface => (mode === 'split' ? source : wysiwyg);

/** Pulls the latest markdown out of the WYSIWYG editor (its change events are debounced). */
function syncFromWysiwyg(): void {
  if (mode !== 'wysiwyg') return;
  const markdown = wysiwyg.getMarkdown();
  if (markdown === null) return;
  if (wysiwygTouched || markdown !== wysiwygBaseline) {
    wysiwygTouched = true;
    doc.text = markdown;
  }
}

// ---- Toolbar, title and status bar ---------------------------------------------------------

const toolbar = new Toolbar(
  $('toolbar'),
  (action) => void runAction(action).catch(showError),
  (next) => void setMode(next).catch(showError),
);

let refreshQueued = false;
function scheduleRefresh(): void {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    refresh();
  });
}

let shownTitle = '';
function refresh(): void {
  toolbar.setActive(surface().activeFormats());

  const title = `${isDirty() ? '● ' : ''}${docName()} — ${APP_NAME}`;
  if (title !== shownTitle) {
    shownTitle = title;
    document.title = title;
    void appWindow.setTitle(title);
  }

  const words = doc.text.trim() ? doc.text.trim().split(/\s+/).length : 0;
  statusCounts.textContent = `${words.toLocaleString()} words · ${doc.text.length.toLocaleString()} characters`;
  if (mode === 'split') {
    const { line, column } = source.cursorPosition();
    statusPosition.textContent = `Ln ${line}, Col ${column}`;
  } else {
    statusPosition.textContent = '';
  }
}

let statusTimer: number | undefined;
function flash(text: string): void {
  statusMessage.textContent = text;
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => (statusMessage.textContent = ''), 6000);
}

function showError(error: unknown): void {
  console.error(error);
  const text = error instanceof Error ? error.message : String(error);
  void message(text, { title: APP_NAME, kind: 'error' });
}

// ---- Modes ---------------------------------------------------------------------------------

async function loadWysiwyg(): Promise<void> {
  wysiwygBaseline = null;
  wysiwygTouched = false;
  await wysiwyg.load(doc.text);
  wysiwygBaseline = wysiwyg.getMarkdown();
}

async function setMode(next: Mode): Promise<void> {
  if (next === mode) return;
  if (next === 'wysiwyg') {
    splitView.hidden = true;
    wysiwygView.hidden = false;
    mode = next;
    await loadWysiwyg();
    wysiwyg.focus();
  } else {
    syncFromWysiwyg();
    mode = next;
    // Untouched documents keep their exact source text; edited ones take the new markdown.
    if (wysiwygTouched) source.replaceText(doc.text);
    await wysiwyg.destroy();
    wysiwygView.hidden = true;
    splitView.hidden = false;
    source.refresh();
    preview.update(doc.text, doc.path, true);
    source.focus();
  }
  localStorage.setItem('mode', mode);
  toolbar.setMode(mode);
  scheduleRefresh();
}

// ---- Files ---------------------------------------------------------------------------------

async function setDocument(path: string | null, raw: string): Promise<void> {
  doc.path = path;
  doc.crlf = /\r\n/.test(raw);
  doc.text = doc.savedText = raw.replace(/\r\n?/g, '\n');
  source.load(doc.text);
  preview.update(doc.text, doc.path, true);
  if (mode === 'wysiwyg') await loadWysiwyg();
  scheduleRefresh();
  surface().focus();
}

/** Offers to save unsaved changes. Resolves to false if the user cancels. */
async function confirmDiscard(): Promise<boolean> {
  syncFromWysiwyg();
  if (!isDirty()) return true;
  const answer = await message(`Do you want to save the changes to ${docName()}?`, {
    title: APP_NAME,
    kind: 'warning',
    buttons: { yes: SAVE, no: DONT_SAVE, cancel: 'Cancel' },
  });
  if (answer === SAVE || answer === 'Yes') return saveDocument();
  return answer === DONT_SAVE || answer === 'No';
}

async function newDocument(): Promise<void> {
  if (await confirmDiscard()) await setDocument(null, '');
}

async function openPath(path: string): Promise<void> {
  const contents = await invoke<string>('read_file', { path });
  await setDocument(path, contents);
}

async function openDocument(): Promise<void> {
  if (!(await confirmDiscard())) return;
  const path = await open({
    multiple: false,
    filters: [
      { name: 'Markdown', extensions: MARKDOWN_EXTENSIONS },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (path) await openPath(path);
}

async function writeTo(path: string): Promise<void> {
  syncFromWysiwyg();
  const text = doc.text;
  await invoke('write_file', { path, contents: doc.crlf ? text.replace(/\n/g, '\r\n') : text });
  const moved = doc.path !== path;
  doc.path = path;
  doc.savedText = text;
  // Relative image paths resolve against the document's folder, which may be new.
  if (moved && mode === 'split') preview.update(doc.text, doc.path, true);
  flash(`Saved ${basename(path)}`);
  scheduleRefresh();
}

async function saveDocumentAs(): Promise<boolean> {
  const path = await save({
    defaultPath: doc.path ?? 'Untitled.md',
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }],
  });
  if (!path) return false;
  await writeTo(path);
  return true;
}

async function saveDocument(): Promise<boolean> {
  if (!doc.path) return saveDocumentAs();
  await writeTo(doc.path);
  return true;
}

// ---- Images --------------------------------------------------------------------------------

/** Inserts image files from disk at the cursor. */
async function insertImagePaths(paths: string[]): Promise<void> {
  for (const path of paths) {
    const url = await importImage(path, doc.path);
    surface().insertImage(url, stem(path));
  }
  if (paths.length && !doc.path) {
    flash('Image linked by its full path. Save the document first to copy images next to it.');
  }
}

async function pickImages(): Promise<void> {
  const paths = await open({
    multiple: true,
    filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }],
  });
  if (paths?.length) await insertImagePaths(paths);
  else surface().focus();
}

/** Stores image data (pasted, or picked inside the editor) next to the document. */
async function storeImageFile(file: File): Promise<string> {
  if (!doc.path) {
    const ok = await confirm('Save the document first so the image can be stored next to it.', {
      title: APP_NAME,
      okLabel: 'Save…',
    });
    if (!ok || !(await saveDocumentAs()) || !doc.path) throw new Error('The image was not added.');
  }
  return saveImageData(file, doc.path);
}

async function insertImageFiles(files: File[]): Promise<void> {
  for (const file of files) {
    const url = await storeImageFile(file);
    surface().insertImage(url, file.name && file.name !== 'image.png' ? stem(file.name) : 'image');
  }
}

// Pasting a copied image (a screenshot, for example) stores it and inserts it.
$('workspace').addEventListener(
  'paste',
  (event) => {
    const data = event.clipboardData;
    if (!data || data.getData('text/plain')) return;
    const files = Array.from(data.files).filter((file) => file.type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    void insertImageFiles(files).catch(showError);
  },
  true,
);

// ---- Printing and PDF export ---------------------------------------------------------------

/** Fills the print-only container with the rendered document and waits for its images. */
async function preparePrint(): Promise<void> {
  syncFromWysiwyg();
  printRoot.replaceChildren(await renderToFragment(doc.text, doc.path));
  await Promise.all(
    Array.from(printRoot.querySelectorAll('img')).map((img) =>
      img.complete
        ? null
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          }),
    ),
  );
  await document.fonts.ready;
}

/** US Letter where it is the standard paper size, A4 everywhere else. */
function paperSize(): 'letter' | 'a4' {
  const region = new Intl.Locale(navigator.language).maximize().region ?? '';
  return ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR', 'GT', 'PA', 'DO'].includes(region)
    ? 'letter'
    : 'a4';
}

async function exportPdf(): Promise<void> {
  let path = '';
  if (isWindows) {
    const base = doc.path ? doc.path.replace(/\.[^.\\/]+$/, '') : 'Untitled';
    const chosen = await save({
      defaultPath: `${base}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (!chosen) return;
    path = chosen;
  }
  await exportPdfTo(path);
}

/** Writes the PDF to `path`, or opens the print dialog where direct export is unavailable. */
async function exportPdfTo(path: string): Promise<void> {
  flash('Exporting PDF…');
  await preparePrint();
  try {
    const written = await invoke<boolean>('export_pdf', { path, paper: paperSize() });
    flash(written ? `Exported ${basename(path)}` : 'Choose “Save as PDF” in the print dialog.');
  } finally {
    if (isWindows) printRoot.replaceChildren();
  }
}

async function printDocument(): Promise<void> {
  await preparePrint();
  await invoke('print_document');
}

// ---- Actions -------------------------------------------------------------------------------

async function linkAction(): Promise<void> {
  const editor = surface();
  const context = editor.linkContext();
  if (context.inLink) {
    editor.removeLink();
    return;
  }
  const selected = context.selectedText.trim();
  const isUrl = /^(https?:\/\/|www\.)\S+$/i.test(selected);
  const link = await askForLink({ text: isUrl ? '' : selected, url: isUrl ? selected : '' });
  if (link) editor.insertLink(link.text, link.url);
  else editor.focus();
}

async function runAction(action: ToolbarAction | string): Promise<void> {
  switch (action) {
    case 'new':
      return newDocument();
    case 'open':
      return openDocument();
    case 'save':
      return void (await saveDocument());
    case 'save_as':
      return void (await saveDocumentAs());
    case 'export_pdf':
      return exportPdf();
    case 'print':
      return printDocument();
    case 'insert_image':
    case 'image':
      return pickImages();
    case 'link':
      return linkAction();
    case 'fonts':
      fonts = await chooseFonts(fonts);
      surface().focus();
      return;
    case 'mode_split':
      return setMode('split');
    case 'mode_wysiwyg':
      return setMode('wysiwyg');
    case 'quit':
      return appWindow.close();
    default:
      surface().exec(action as FormatCommand);
      scheduleRefresh();
  }
}

// ---- Wiring --------------------------------------------------------------------------------

void listen<string>('menu', (event) => void runAction(event.payload).catch(showError));

void listen<string>('open-file', async (event) => {
  if (await confirmDiscard()) await openPath(event.payload).catch(showError);
});

void appWindow.onCloseRequested(async (event) => {
  if (!(await confirmDiscard())) event.preventDefault();
});

// Files dropped on the window: markdown opens, images are inserted.
void getCurrentWebview().onDragDropEvent((event) => {
  if (event.payload.type !== 'drop') return;
  const paths = event.payload.paths;
  const images = paths.filter((p) => IMAGE_EXTENSIONS.includes(extension(p)));
  const docFile = paths.find((p) => !IMAGE_EXTENSIONS.includes(extension(p)));
  void (async () => {
    if (images.length) await insertImagePaths(images);
    else if (docFile && (await confirmDiscard())) await openPath(docFile);
  })().catch(showError);
});

window.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
    if (document.querySelector('dialog[open]')) return;
    event.preventDefault();
    void linkAction().catch(showError);
  }
});

// Whichever pane the user is interacting with drives the other one's scroll position.
for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const) {
  sourcePane.addEventListener(type, () => (scrollDriver = 'source'), { passive: true });
  previewPane.addEventListener(type, () => (scrollDriver = 'preview'), { passive: true });
}
previewPane.addEventListener(
  'scroll',
  () => {
    if (mode === 'split' && scrollDriver === 'preview') source.scrollToLine(preview.topLine());
  },
  { passive: true },
);

// Draggable divider between source and preview.
{
  const divider = $('divider');
  const apply = (fraction: number) =>
    splitView.style.setProperty('--split', `${Math.min(Math.max(fraction, 0.15), 0.85) * 100}%`);
  const stored = Number(localStorage.getItem('split'));
  if (stored > 0) apply(stored);
  divider.addEventListener('pointerdown', (event) => {
    divider.setPointerCapture(event.pointerId);
    document.body.classList.add('resizing');
    const move = (e: PointerEvent) => {
      const rect = splitView.getBoundingClientRect();
      const fraction = (e.clientX - rect.left) / rect.width;
      apply(fraction);
      localStorage.setItem('split', String(Math.min(Math.max(fraction, 0.15), 0.85)));
    };
    const up = () => {
      document.body.classList.remove('resizing');
      divider.removeEventListener('pointermove', move);
      divider.removeEventListener('pointerup', up);
      divider.removeEventListener('pointercancel', up);
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', up);
    divider.addEventListener('pointercancel', up);
  });
  divider.addEventListener('dblclick', () => {
    apply(0.5);
    localStorage.removeItem('split');
  });
}

// ---- Start-up ------------------------------------------------------------------------------

async function start(): Promise<void> {
  toolbar.setMode(mode);
  const initial = await invoke<string | null>('initial_file');
  if (initial) await openPath(initial);
  else await setDocument(null, '');
  if (localStorage.getItem('mode') === 'wysiwyg') await setMode('wysiwyg');
}

void start().catch(showError);

// Handy for poking at the app from the dev tools console; not present in release builds.
if (import.meta.env.DEV) {
  Object.assign(window, { mdedit: { doc, source, wysiwyg, preview, runAction, setMode, openPath, exportPdfTo } });
}
