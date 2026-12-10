import {
  applyFonts,
  DEFAULT_FONTS,
  installedFonts,
  normalizeFonts,
  saveFonts,
  type FontSettings,
} from './fonts';

const OTHER = '\u0000other';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** A font picker: a list of installed fonts plus a free-text field for any other font. */
class FontPicker {
  private readonly select: HTMLSelectElement;
  private readonly custom: HTMLInputElement;

  constructor(prefix: string, private readonly fonts: string[], onChange: () => void) {
    this.select = $(`${prefix}-font`);
    this.custom = $(`${prefix}-font-custom`);
    this.select.replaceChildren(
      new Option('Default', ''),
      ...fonts.map((font) => new Option(font, font)),
      new Option('Other…', OTHER),
    );
    this.select.addEventListener('change', () => {
      this.custom.hidden = this.select.value !== OTHER;
      if (!this.custom.hidden) this.custom.focus();
      onChange();
    });
    this.custom.addEventListener('input', onChange);
  }

  get value(): string {
    return this.select.value === OTHER ? this.custom.value.trim() : this.select.value;
  }

  set value(font: string) {
    const listed = font === '' || this.fonts.includes(font);
    this.select.value = listed ? font : OTHER;
    this.custom.value = listed ? '' : font;
    this.custom.hidden = listed;
  }
}

/**
 * Lets the user choose the WYSIWYG fonts. Changes apply live while the dialog is open;
 * resolves to the saved settings, or to `current` unchanged when cancelled.
 */
export function chooseFonts(current: FontSettings): Promise<FontSettings> {
  const dialog = $<HTMLDialogElement>('font-dialog');
  const form = dialog.querySelector('form')!;
  const textSize = $<HTMLInputElement>('font-text-size');
  const codeSize = $<HTMLInputElement>('font-code-size');
  const available = installedFonts();

  const read = (): FontSettings =>
    normalizeFonts({
      textFont: text.value,
      textSize: textSize.value === '' ? undefined : Number(textSize.value),
      codeFont: code.value,
      codeSize: codeSize.value === '' ? undefined : Number(codeSize.value),
    });
  const preview = () => applyFonts(read());
  const show = (settings: FontSettings) => {
    text.value = settings.textFont;
    code.value = settings.codeFont;
    textSize.value = String(settings.textSize);
    codeSize.value = String(settings.codeSize);
  };

  const text = new FontPicker('font-text', available.text, preview);
  const code = new FontPicker('font-code', available.code, preview);
  show(current);

  return new Promise((resolve) => {
    let result: FontSettings | null = null;
    const controller = new AbortController();
    const { signal } = controller;

    textSize.addEventListener('input', preview, { signal });
    codeSize.addEventListener('input', preview, { signal });
    $('font-reset').addEventListener(
      'click',
      () => {
        show(DEFAULT_FONTS);
        preview();
      },
      { signal },
    );
    $('font-cancel').addEventListener('click', () => dialog.close(), { signal });
    form.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        result = read();
        dialog.close();
      },
      { signal },
    );
    dialog.addEventListener(
      'close',
      () => {
        controller.abort();
        const settings = result ?? current;
        applyFonts(settings);
        if (result) saveFonts(result);
        resolve(settings);
      },
      { signal },
    );
    dialog.showModal();
  });
}
