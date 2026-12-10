import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorSelection, EditorState, type ChangeSpec } from '@codemirror/state';
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
import { drawSelection, EditorView, highlightActiveLine, keymap, placeholder } from '@codemirror/view';

import type { ActiveFormat, EditorSurface, FormatCommand, LinkContext } from './types';

export interface SourceEditorOptions {
  parent: HTMLElement;
  onChange(text: string): void;
  onSelectionChange(): void;
  onScroll(): void;
}

type LineKind = 'h1' | 'h2' | 'h3' | 'bullet' | 'ordered' | 'task';

const LINE_PREFIX = /^(\s*)(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/;

function kindOfPrefix(prefix: string | undefined): LineKind | 'other' | null {
  if (!prefix) return null;
  if (/^#\s/.test(prefix)) return 'h1';
  if (/^##\s/.test(prefix)) return 'h2';
  if (/^###\s/.test(prefix)) return 'h3';
  if (/^[-*+]\s+\[/.test(prefix)) return 'task';
  if (/^[-*+]\s/.test(prefix)) return 'bullet';
  if (/^\d/.test(prefix)) return 'ordered';
  return 'other';
}

function prefixFor(kind: LineKind, index: number): string {
  switch (kind) {
    case 'h1':
      return '# ';
    case 'h2':
      return '## ';
    case 'h3':
      return '### ';
    case 'bullet':
      return '- ';
    case 'task':
      return '- [ ] ';
    case 'ordered':
      return `${index + 1}. `;
  }
}

const TABLE_TEMPLATE = '| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |';

/** The plain-markdown editor used in split mode, built on CodeMirror. */
export class SourceEditor implements EditorSurface {
  readonly view: EditorView;
  private readonly highlight = new Compartment();
  private readonly dark = window.matchMedia('(prefers-color-scheme: dark)');
  private silent = false;

  constructor(private readonly options: SourceEditorOptions) {
    this.view = new EditorView({
      parent: options.parent,
      state: this.createState(''),
    });
    this.view.scrollDOM.addEventListener('scroll', () => options.onScroll(), { passive: true });
    this.dark.addEventListener('change', () => {
      this.view.dispatch({ effects: this.highlight.reconfigure(this.highlightExtension()) });
    });
  }

  private highlightExtension() {
    return syntaxHighlighting(this.dark.matches ? oneDarkHighlightStyle : defaultHighlightStyle);
  }

  private createState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        history(),
        drawSelection(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        placeholder('Write some markdown…'),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        this.highlight.of(this.highlightExtension()),
        keymap.of([
          { key: 'Mod-b', run: () => (this.exec('bold'), true) },
          { key: 'Mod-i', run: () => (this.exec('italic'), true) },
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !this.silent) this.options.onChange(update.state.doc.toString());
          if (update.docChanged || update.selectionSet) this.options.onSelectionChange();
        }),
      ],
    });
  }

  getText(): string {
    return this.view.state.doc.toString();
  }

  /** Loads a different document, discarding the undo history. */
  load(text: string): void {
    this.view.setState(this.createState(text));
    this.view.scrollDOM.scrollTop = 0;
  }

  /** Replaces the text of the current document as one undoable step, without notifying. */
  replaceText(text: string): void {
    if (text === this.getText()) return;
    this.silent = true;
    try {
      this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: text } });
    } finally {
      this.silent = false;
    }
  }

  focus(): void {
    this.view.focus();
  }

  /** Call after the editor becomes visible again so it can re-measure itself. */
  refresh(): void {
    this.view.requestMeasure();
  }

  cursorPosition(): { line: number; column: number } {
    const head = this.view.state.selection.main.head;
    const line = this.view.state.doc.lineAt(head);
    return { line: line.number, column: head - line.from + 1 };
  }

  // ---- Scrolling, in fractional 1-based source lines -------------------------------------

  topLine(): number {
    const view = this.view;
    const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop);
    const line = view.state.doc.lineAt(block.from).number;
    const within = block.height > 0 ? (view.scrollDOM.scrollTop - block.top) / block.height : 0;
    return line + Math.min(Math.max(within, 0), 1);
  }

  scrollToLine(line: number): void {
    const view = this.view;
    const number = Math.min(Math.max(Math.floor(line), 1), view.state.doc.lines);
    const block = view.lineBlockAt(view.state.doc.line(number).from);
    view.scrollDOM.scrollTop = block.top + (line - number) * block.height;
  }

  get scrollElement(): HTMLElement {
    return this.view.scrollDOM;
  }

  // ---- Formatting ------------------------------------------------------------------------

  exec(command: FormatCommand): void {
    switch (command) {
      case 'bold':
        this.toggleInline('**');
        break;
      case 'italic':
        this.toggleInline('*');
        break;
      case 'strike':
        this.toggleInline('~~');
        break;
      case 'code':
        this.toggleInline('`');
        break;
      case 'h1':
      case 'h2':
      case 'h3':
      case 'bullet':
      case 'ordered':
      case 'task':
        this.toggleLinePrefix(command);
        break;
      case 'quote':
        this.toggleQuote();
        break;
      case 'codeblock':
        this.toggleCodeBlock();
        break;
      case 'table':
        this.insertBlock(TABLE_TEMPLATE, 2, 2);
        break;
      case 'hr':
        this.insertBlock('---');
        break;
      case 'undo':
        undo(this.view);
        break;
      case 'redo':
        redo(this.view);
        break;
    }
    this.view.focus();
  }

  /** Length of the run of `char` immediately before (dir -1) or after (dir 1) `pos`. */
  private runLength(pos: number, dir: 1 | -1, char: string): number {
    const doc = this.view.state.doc;
    let n = 0;
    while (n < 3) {
      const at = dir === 1 ? pos + n : pos - n - 1;
      if (at < 0 || at >= doc.length || doc.sliceString(at, at + 1) !== char) break;
      n++;
    }
    return n;
  }

  private toggleInline(marker: string): void {
    const { state } = this.view;
    const len = marker.length;
    const char = marker[0];
    this.view.dispatch(
      state.changeByRange((range) => {
        const { from, to } = range;
        const run = Math.min(this.runLength(from, -1, char), this.runLength(to, 1, char));
        // "*" is ambiguous with "**": a run of exactly two is bold only.
        const wrapped = marker === '*' ? run === 1 || run === 3 : run >= len;
        if (wrapped) {
          return {
            changes: [
              { from: from - len, to: from },
              { from: to, to: to + len },
            ],
            range: EditorSelection.range(from - len, to - len),
          };
        }
        const text = state.sliceDoc(from, to);
        const inner =
          text.length >= 2 * len + 1 &&
          text.startsWith(marker) &&
          text.endsWith(marker) &&
          !(marker === '*' && text.startsWith('**') && !text.startsWith('***'));
        if (inner) {
          return {
            changes: { from, to, insert: text.slice(len, -len) },
            range: EditorSelection.range(from, to - 2 * len),
          };
        }
        return {
          changes: [
            { from, insert: marker },
            { from: to, insert: marker },
          ],
          range: EditorSelection.range(from + len, to + len),
        };
      }),
      { userEvent: 'input', scrollIntoView: true },
    );
  }

  /** The lines touched by the main selection. */
  private selectedLines() {
    const { state } = this.view;
    const { from, to } = state.selection.main;
    const first = state.doc.lineAt(from).number;
    const last = state.doc.lineAt(to).number;
    const lines = [];
    for (let n = first; n <= last; n++) lines.push(state.doc.line(n));
    return lines;
  }

  private dispatchLineChanges(changes: ChangeSpec[]): void {
    const { state } = this.view;
    const wasEmpty = state.selection.main.empty;
    const head = state.selection.main.head;
    const changeSet = state.changes(changes);
    const transaction: Parameters<EditorView['dispatch']>[0] = {
      changes: changeSet,
      userEvent: 'input',
      scrollIntoView: true,
    };
    if (wasEmpty) {
      // Keep a bare cursor after any prefix that was inserted at its position.
      transaction.selection = EditorSelection.cursor(changeSet.mapPos(head, 1));
    }
    this.view.dispatch(transaction);
  }

  private toggleLinePrefix(kind: LineKind): void {
    const all = this.selectedLines();
    const nonBlank = all.filter((line) => line.text.trim() !== '');
    const lines = nonBlank.length ? nonBlank : all;
    const parsed = lines.map((line) => {
      const match = LINE_PREFIX.exec(line.text)!;
      return { line, indent: match[1], prefix: match[2] ?? '' };
    });
    const alreadySet = parsed.every((p) => kindOfPrefix(p.prefix) === kind);
    const changes = parsed.map((p, index) => ({
      from: p.line.from + p.indent.length,
      to: p.line.from + p.indent.length + p.prefix.length,
      insert: alreadySet ? '' : prefixFor(kind, index),
    }));
    this.dispatchLineChanges(changes);
  }

  private toggleQuote(): void {
    const lines = this.selectedLines();
    const quoted = lines.every((line) => /^\s*>/.test(line.text) || line.text.trim() === '');
    const anyText = lines.some((line) => line.text.trim() !== '');
    const changes = lines.map((line) => {
      if (quoted && anyText) {
        const match = /^(\s*)>\s?/.exec(line.text);
        return match
          ? { from: line.from + match[1].length, to: line.from + match[0].length, insert: '' }
          : { from: line.from, insert: '' };
      }
      return { from: line.from, insert: '> ' };
    });
    this.dispatchLineChanges(changes);
  }

  private toggleCodeBlock(): void {
    const { state } = this.view;
    const lines = this.selectedLines();
    const first = lines[0];
    const last = lines[lines.length - 1];
    const isFence = (n: number) =>
      n >= 1 && n <= state.doc.lines && /^\s*(```|~~~)/.test(state.doc.line(n).text);

    if (isFence(first.number - 1) && isFence(last.number + 1)) {
      const open = state.doc.line(first.number - 1);
      const close = state.doc.line(last.number + 1);
      this.view.dispatch({
        changes: [
          { from: open.from, to: first.from },
          { from: last.to, to: close.to },
        ],
        userEvent: 'delete',
      });
      return;
    }
    if (state.selection.main.empty && first.text.trim() === '') {
      this.insertBlock('```\n\n```', 1, 0);
      return;
    }
    this.view.dispatch({
      changes: [
        { from: first.from, insert: '```\n' },
        { from: last.to, insert: '\n```' },
      ],
      userEvent: 'input',
    });
  }

  /**
   * Inserts `text` as its own block, separated from surrounding content by blank lines.
   * The cursor ends at (`cursorLine`, `cursorColumn`) within the block, or after it.
   */
  private insertBlock(text: string, cursorLine?: number, cursorColumn = 0): void {
    const { state } = this.view;
    const main = state.selection.main;
    const line = state.doc.lineAt(main.to);
    const blank = line.text.trim() === '';
    const at = blank ? line.from : line.to;
    const end = blank ? line.to : line.to;

    const prevBlank = line.number === 1 || state.doc.line(line.number - 1).text.trim() === '';
    const nextBlank =
      line.number === state.doc.lines || state.doc.line(line.number + 1).text.trim() === '';
    const before = blank ? (prevBlank ? '' : '\n') : '\n\n';
    const after = nextBlank ? '\n' : '\n\n';

    const start = at + before.length;
    let cursor = start + text.length + 1;
    if (cursorLine !== undefined) {
      const blockLines = text.split('\n');
      cursor = start + cursorColumn;
      for (let i = 0; i < cursorLine; i++) cursor += blockLines[i].length + 1;
    }
    const insert = before + text + after;
    this.view.dispatch({
      changes: { from: at, to: end, insert },
      selection: EditorSelection.cursor(Math.min(cursor, at + insert.length)),
      userEvent: 'input',
      scrollIntoView: true,
    });
  }

  /** Syntax nodes enclosing the selection, innermost first. */
  private enclosingNodes(): string[] {
    const { state } = this.view;
    const { from, empty } = state.selection.main;
    const names: string[] = [];
    for (
      let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(
        state,
      ).resolveInner(from, empty ? -1 : 1);
      node;
      node = node.parent
    ) {
      names.push(node.name);
    }
    return names;
  }

  activeFormats(): Set<ActiveFormat> {
    const active = new Set<ActiveFormat>();
    let listSeen = false;
    for (const name of this.enclosingNodes()) {
      if (name === 'StrongEmphasis') active.add('bold');
      else if (name === 'Emphasis') active.add('italic');
      else if (name === 'Strikethrough') active.add('strike');
      else if (name === 'InlineCode') active.add('code');
      else if (name === 'Link' || name === 'Autolink' || name === 'URL') active.add('link');
      else if (name === 'ATXHeading1' || name === 'SetextHeading1') active.add('h1');
      else if (name === 'ATXHeading2' || name === 'SetextHeading2') active.add('h2');
      else if (name === 'ATXHeading3') active.add('h3');
      else if (name === 'Blockquote') active.add('quote');
      else if (name === 'FencedCode' || name === 'CodeBlock') active.add('codeblock');
      else if (name === 'Task') {
        active.add('task');
        listSeen = true;
      } else if (name === 'BulletList' && !listSeen) {
        active.add('bullet');
        listSeen = true;
      } else if (name === 'OrderedList' && !listSeen) {
        active.add('ordered');
        listSeen = true;
      }
    }
    return active;
  }

  linkContext(): LinkContext {
    const { state } = this.view;
    const { from, to } = state.selection.main;
    return {
      selectedText: state.sliceDoc(from, to),
      inLink: this.enclosingNodes().includes('Link'),
    };
  }

  insertLink(text: string, url: string): void {
    const target = /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, '')}>` : url;
    const label = text.replace(/([\[\]])/g, '\\$1');
    this.replaceSelection(`[${label}](${target})`);
  }

  /** Replaces the link around the cursor with its plain text. */
  removeLink(): void {
    const { state } = this.view;
    const pos = state.selection.main.from;
    for (
      let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(
        state,
      ).resolveInner(pos, -1);
      node;
      node = node.parent
    ) {
      if (node.name !== 'Link') continue;
      const source = state.sliceDoc(node.from, node.to);
      const match = /^\[((?:[^\]\\]|\\.)*)\]/.exec(source);
      if (!match) return;
      this.view.dispatch({
        changes: { from: node.from, to: node.to, insert: match[1].replace(/\\([\[\]])/g, '$1') },
        userEvent: 'input',
      });
      this.view.focus();
      return;
    }
  }

  insertImage(url: string, alt: string): void {
    this.replaceSelection(`![${alt.replace(/([\[\]])/g, '\\$1')}](${url})`);
  }

  private replaceSelection(text: string): void {
    this.view.dispatch(this.view.state.replaceSelection(text), {
      userEvent: 'input',
      scrollIntoView: true,
    });
    this.view.focus();
  }
}
