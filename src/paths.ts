/** Small path helpers that work with both Windows and POSIX separators. */

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function dirname(path: string): string {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (i < 0) return '';
  // Keep the separator for roots such as "/" or "C:\".
  return i === 0 || path[i - 1] === ':' ? path.slice(0, i + 1) : path.slice(0, i);
}

export function stem(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

export function extension(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function isAbsolute(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('/') || path.startsWith('\\\\');
}

/** Joins `relative` onto `base`, resolving `.` and `..` segments. */
export function resolve(base: string, relative: string): string {
  const sep = base.includes('\\') ? '\\' : '/';
  const parts = base.split(/[\\/]/);
  // A trailing separator on the base leaves an empty last part.
  if (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
  for (const segment of relative.split(/[\\/]/)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length > 1) parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join(sep);
}

/** Converts a `file://` URL to a file system path. */
export function fileUrlToPath(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'file:') return null;
    let path = decodeURIComponent(parsed.pathname);
    if (/^\/[a-zA-Z]:/.test(path)) path = path.slice(1);
    if (parsed.host) path = `//${parsed.host}${path}`;
    return path;
  } catch {
    return null;
  }
}

export const IMAGE_EXTENSIONS = [
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico', 'tif', 'tiff',
];

export const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd', 'txt'];
