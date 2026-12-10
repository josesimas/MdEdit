import { convertFileSrc, invoke } from '@tauri-apps/api/core';

import { dirname, fileUrlToPath, isAbsolute, resolve } from './paths';

/** Paths already cleared for loading through the asset protocol → their normalised form. */
const allowed = new Map<string, string>();

/** File system path that an image URL in a document refers to, if it is a local file. */
export function localImagePath(src: string, docPath: string | null): string | null {
  if (/^file:/i.test(src)) return fileUrlToPath(src);
  // Any other scheme (but not a Windows drive letter) is not a local file.
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^[a-zA-Z]:[\\/]/.test(src)) return null;
  let path = src.replace(/[?#].*$/, '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // Not percent-encoded; use as written.
  }
  if (!path) return null;
  if (isAbsolute(path)) return path;
  return docPath ? resolve(dirname(docPath), path) : null;
}

/**
 * Turns an image URL as written in the markdown into one the webview can load.
 * Remote URLs pass through; local files are served through Tauri's asset protocol.
 */
export async function displayUrl(src: string, docPath: string | null): Promise<string> {
  const path = localImagePath(src, docPath);
  if (!path) return src;
  let normalised = allowed.get(path);
  if (normalised === undefined) {
    try {
      normalised = await invoke<string>('allow_image', { path });
      allowed.set(path, normalised);
    } catch {
      return src;
    }
  }
  return convertFileSrc(normalised);
}

/** Rewrites every image in `root` to a loadable URL, keeping the original in `data-src`. */
export async function resolveImages(root: ParentNode, docPath: string | null): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src) return;
      img.dataset.src = src;
      img.setAttribute('src', await displayUrl(src, docPath));
    }),
  );
}

/** Makes an image file on disk part of the document and returns its markdown URL. */
export function importImage(source: string, docPath: string | null): Promise<string> {
  return invoke<string>('import_image', { source, doc: docPath });
}

/** Stores image data (pasted or picked in the editor) next to the document. */
export async function saveImageData(file: File, docPath: string): Promise<string> {
  const subtype = file.type.split('/')[1]?.replace('svg+xml', 'svg').replace('jpeg', 'jpg') || 'png';
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const name = file.name && file.name !== 'image.png' ? file.name : `pasted-${stamp}.${subtype}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  return invoke<string>('save_image', bytes, {
    headers: {
      'x-doc-path': encodeURIComponent(docPath),
      'x-file-name': encodeURIComponent(name),
    },
  });
}
