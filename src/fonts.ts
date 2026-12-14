/** Font choices for the WYSIWYG editor: family and size for text and for code. */

export interface FontSettings {
  /** Font family for text; empty means the built-in default. */
  textFont: string;
  /** Text size in pixels. */
  textSize: number;
  /** Font family for inline code and code blocks; empty means the built-in default. */
  codeFont: string;
  /** Code size in pixels. */
  codeSize: number;
}

export const DEFAULT_FONTS: FontSettings = { textFont: '', textSize: 16, codeFont: '', codeSize: 14 };

export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 48;

const STORAGE_KEY = 'wysiwygFonts';

const TEXT_CANDIDATES = [
  'Arial', 'Aptos', 'Avenir Next', 'Baskerville', 'Bookman Old Style', 'Calibri', 'Cambria',
  'Candara', 'Cantarell', 'Century Gothic', 'Charter', 'Comic Sans MS', 'Constantia', 'Corbel',
  'DejaVu Sans', 'DejaVu Serif', 'Franklin Gothic Medium', 'Garamond', 'Geneva', 'Georgia',
  'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Hoefler Text', 'Inter', 'Liberation Sans',
  'Liberation Serif', 'Lucida Grande', 'Lucida Sans Unicode', 'Noto Sans', 'Noto Serif',
  'Open Sans', 'Optima', 'Palatino', 'Palatino Linotype', 'Roboto', 'San Francisco',
  'Segoe UI', 'Sitka Text', 'Source Sans 3', 'Source Serif 4', 'Tahoma', 'Times New Roman',
  'Trebuchet MS', 'Ubuntu', 'Verdana',
];

const CODE_CANDIDATES = [
  'Andale Mono', 'Cascadia Code', 'Cascadia Mono', 'Consolas', 'Courier New', 'DejaVu Sans Mono',
  'Fira Code', 'Fira Mono', 'Hack', 'IBM Plex Mono', 'Inconsolata', 'JetBrains Mono',
  'Liberation Mono', 'Lucida Console', 'Menlo', 'Monaco', 'Noto Sans Mono', 'Roboto Mono',
  'SF Mono', 'Source Code Pro', 'Ubuntu Mono',
];

function clampSize(value: unknown, fallback: number): number {
  const size = Number(value);
  if (!Number.isFinite(size)) return fallback;
  return Math.min(Math.max(Math.round(size), MIN_FONT_SIZE), MAX_FONT_SIZE);
}

/** Font names end up inside a CSS string, so drop anything that could break out of it. */
function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.replace(/["\;{}<>\n\r]/g, '').trim().slice(0, 100) : '';
}

export function normalizeFonts(value: Partial<FontSettings> | null | undefined): FontSettings {
  return {
    textFont: cleanName(value?.textFont),
    textSize: clampSize(value?.textSize, DEFAULT_FONTS.textSize),
    codeFont: cleanName(value?.codeFont),
    codeSize: clampSize(value?.codeSize, DEFAULT_FONTS.codeSize),
  };
}

export function loadFonts(): FontSettings {
  try {
    return normalizeFonts(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_FONTS };
  }
}

export function saveFonts(settings: FontSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeFonts(settings)));
}

/** Applies the settings through CSS variables that the WYSIWYG styles read. */
export function applyFonts(settings: FontSettings): void {
  const { textFont, textSize, codeFont, codeSize } = normalizeFonts(settings);
  const style = document.documentElement.style;
  const set = (name: string, value: string | null) =>
    value === null ? style.removeProperty(name) : style.setProperty(name, value);
  set('--wys-font-text', textFont ? `"${textFont}", var(--font-doc)` : null);
  set('--wys-font-code', codeFont ? `"${codeFont}", var(--font-mono)` : null);
  set('--wys-size-text', `${textSize}px`);
  set('--wys-size-code', `${codeSize}px`);
  // Inline code scales with the surrounding text (inside headings, for example).
  set('--wys-code-scale', String(codeSize / textSize));
}

let measureContext: CanvasRenderingContext2D | null = null;

/** Whether a font is installed: text set in it measures differently from the fallbacks. */
function isInstalled(name: string): boolean {
  measureContext ??= document.createElement('canvas').getContext('2d');
  const context = measureContext;
  if (!context) return true;
  const sample = 'mmmmmmmmmmlliWQ@0O 1234567890';
  return ['monospace', 'serif', 'sans-serif'].some((fallback) => {
    context.font = `72px ${fallback}`;
    const base = context.measureText(sample).width;
    context.font = `72px "${name}", ${fallback}`;
    return context.measureText(sample).width !== base;
  });
}

let installed: { text: string[]; code: string[] } | null = null;

/** The well-known fonts that are installed on this machine. */
export function installedFonts(): { text: string[]; code: string[] } {
  installed ??= {
    text: TEXT_CANDIDATES.filter(isInstalled),
    code: CODE_CANDIDATES.filter(isInstalled),
  };
  return installed;
}
