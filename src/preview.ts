import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

import { resolveImages } from './images';

/** Renders markdown to a detached fragment with images already made loadable. */
export async function renderToFragment(
  markdown: string,
  docPath: string | null,
): Promise<DocumentFragment> {
  const html = await invoke<string>('render_markdown', { markdown });
  const template = document.createElement('template');
  template.innerHTML = html;
  await resolveImages(template.content, docPath);
  return template.content;
}

interface Anchor {
  line: number;
  element: HTMLElement;
}

/** The live preview pane of split mode. */
export class Preview {
  private anchors: Anchor[] = [];
  private sequence = 0;
  private timer: number | undefined;

  constructor(
    private readonly pane: HTMLElement,
    private readonly content: HTMLElement,
    private readonly onRendered: () => void,
  ) {
    content.addEventListener('click', (event) => {
      const link = (event.target as HTMLElement).closest('a');
      if (!link) return;
      // Never let the webview navigate away from the editor.
      event.preventDefault();
      const href = link.getAttribute('href') ?? '';
      if (/^(https?:|mailto:)/i.test(href)) void openUrl(href);
    });
  }

  get scrollElement(): HTMLElement {
    return this.pane;
  }

  /** Schedules a render; rapid calls are coalesced. */
  update(markdown: string, docPath: string | null, immediate = false): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.render(markdown, docPath), immediate ? 0 : 120);
  }

  private async render(markdown: string, docPath: string | null): Promise<void> {
    const sequence = ++this.sequence;
    let fragment: DocumentFragment;
    try {
      fragment = await renderToFragment(markdown, docPath);
    } catch (error) {
      console.error('Preview failed', error);
      return;
    }
    // A newer render was requested while this one was in flight.
    if (sequence !== this.sequence) return;
    this.content.replaceChildren(fragment);
    this.anchors = Array.from(this.content.querySelectorAll<HTMLElement>('[data-sourcepos]'))
      .map((element) => ({
        line: Number.parseInt(element.dataset.sourcepos ?? '', 10),
        element,
      }))
      .filter((anchor) => Number.isFinite(anchor.line))
      .sort((a, b) => a.line - b.line);
    this.onRendered();
  }

  private offsetOf(element: HTMLElement): number {
    return (
      element.getBoundingClientRect().top -
      this.pane.getBoundingClientRect().top +
      this.pane.scrollTop
    );
  }

  /** Scrolls so that the given (fractional, 1-based) source line is at the top. */
  scrollToLine(line: number): void {
    const { anchors } = this;
    if (!anchors.length) return;
    if (line <= 1) {
      this.pane.scrollTop = 0;
      return;
    }
    let index = 0;
    while (index + 1 < anchors.length && anchors[index + 1].line <= line) index++;
    const current = anchors[index];
    const next = anchors.slice(index + 1).find((a) => a.line > current.line);
    const top = this.offsetOf(current.element);
    if (!next) {
      this.pane.scrollTop = top;
      return;
    }
    const fraction = Math.max(0, (line - current.line) / (next.line - current.line));
    this.pane.scrollTop = top + fraction * (this.offsetOf(next.element) - top);
  }

  /** The (fractional) source line currently at the top of the pane. */
  topLine(): number {
    const { anchors } = this;
    if (!anchors.length) return 1;
    const scrollTop = this.pane.scrollTop;
    let index = 0;
    while (index + 1 < anchors.length && this.offsetOf(anchors[index + 1].element) <= scrollTop)
      index++;
    const current = anchors[index];
    const next = anchors.slice(index + 1).find((a) => a.line > current.line);
    if (!next) return current.line;
    const top = this.offsetOf(current.element);
    const span = this.offsetOf(next.element) - top;
    const fraction = span > 0 ? Math.min(Math.max((scrollTop - top) / span, 0), 1) : 0;
    return current.line + fraction * (next.line - current.line);
  }
}
