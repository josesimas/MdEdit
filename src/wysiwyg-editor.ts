import { Crepe } from '@milkdown/crepe';
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { redoCommand, undoCommand } from '@milkdown/kit/plugin/history';
import {
  createCodeBlockCommand,
  insertHrCommand,
  insertImageCommand,
  removeLinkCommand,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  wrapInHeadingCommand,
} from '@milkdown/kit/preset/commonmark';
import {
  insertTableCommand,
  toggleStrikethroughCommand,
  toggleTaskListCommand,
} from '@milkdown/kit/preset/gfm';
import type { EditorView } from '@milkdown/kit/prose/view';

import type { ActiveFormat, EditorSurface, FormatCommand, LinkContext } from './types';

export interface WysiwygEditorOptions {
  root: HTMLElement;
  onChange(markdown: string): void;
  onSelectionChange(): void;
  /** Maps an image URL from the markdown to one the webview can load. */
  resolveImage(url: string): Promise<string>;
  /** Stores an image file picked inside the editor and returns its markdown URL. */
  uploadImage(file: File): Promise<string>;
}

/** The Word-like editing surface, built on Milkdown's Crepe editor. */
export class WysiwygEditor implements EditorSurface {
  private crepe: Crepe | null = null;
  /** Bumped on every load so callbacks from a replaced editor are ignored. */
  private generation = 0;

  constructor(private readonly options: WysiwygEditorOptions) {}

  /** Replaces the editor with a fresh one showing `markdown` (new undo history). */
  async load(markdown: string): Promise<void> {
    const generation = ++this.generation;
    const previous = this.crepe;
    this.crepe = null;
    if (previous) await previous.destroy();
    if (generation !== this.generation) return;
    this.options.root.replaceChildren();

    const upload = (file: File) => this.options.uploadImage(file);
    const crepe = new Crepe({
      root: this.options.root,
      defaultValue: markdown,
      // Keeps the original markdown text of every block the user does not edit.
      preserveSource: true,
      features: {
        [Crepe.Feature.Toolbar]: false,
        [Crepe.Feature.TopBar]: false,
        [Crepe.Feature.BlockEdit]: false,
        [Crepe.Feature.Latex]: false,
        [Crepe.Feature.AI]: false,
      },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: 'Start writing…' },
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: (url: string) => this.options.resolveImage(url),
          onUpload: upload,
          inlineOnUpload: upload,
          blockOnUpload: upload,
        },
      },
    });
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, next, prev) => {
        if (generation === this.generation && next !== prev) this.options.onChange(next);
      });
      listener.selectionUpdated(() => {
        if (generation === this.generation) this.options.onSelectionChange();
      });
    });
    await crepe.create();
    if (generation !== this.generation) {
      await crepe.destroy();
      return;
    }
    this.crepe = crepe;
  }

  async destroy(): Promise<void> {
    this.generation++;
    const previous = this.crepe;
    this.crepe = null;
    if (previous) await previous.destroy();
    this.options.root.replaceChildren();
  }

  getMarkdown(): string | null {
    return this.crepe ? this.crepe.getMarkdown() : null;
  }

  private action<T>(fn: (ctx: Ctx) => T): T | undefined {
    return this.crepe?.editor.action(fn);
  }

  private view(): EditorView | undefined {
    return this.action((ctx) => ctx.get(editorViewCtx));
  }

  focus(): void {
    this.view()?.focus();
  }

  exec(command: FormatCommand): void {
    const active = this.activeFormats();
    this.action((ctx) => {
      const commands = ctx.get(commandsCtx);
      const heading = (level: number, name: ActiveFormat) =>
        active.has(name)
          ? commands.call(turnIntoTextCommand.key)
          : commands.call(wrapInHeadingCommand.key, level);
      switch (command) {
        case 'bold':
          return commands.call(toggleStrongCommand.key);
        case 'italic':
          return commands.call(toggleEmphasisCommand.key);
        case 'strike':
          return commands.call(toggleStrikethroughCommand.key);
        case 'code':
          return commands.call(toggleInlineCodeCommand.key);
        case 'h1':
          return heading(1, 'h1');
        case 'h2':
          return heading(2, 'h2');
        case 'h3':
          return heading(3, 'h3');
        case 'bullet':
          return commands.call(toggleBulletListCommand.key);
        case 'ordered':
          return commands.call(toggleOrderedListCommand.key);
        case 'task':
          return commands.call(toggleTaskListCommand.key);
        case 'quote':
          return commands.call(toggleBlockquoteCommand.key);
        case 'codeblock':
          return active.has('codeblock')
            ? commands.call(turnIntoTextCommand.key)
            : commands.call(createCodeBlockCommand.key);
        case 'table':
          return commands.call(insertTableCommand.key, { row: 3, col: 3 });
        case 'hr':
          return commands.call(insertHrCommand.key);
        case 'undo':
          return commands.call(undoCommand.key);
        case 'redo':
          return commands.call(redoCommand.key);
      }
    });
    this.focus();
  }

  activeFormats(): Set<ActiveFormat> {
    const active = new Set<ActiveFormat>();
    const view = this.view();
    if (!view) return active;
    const { state } = view;
    const { from, to, empty, $from } = state.selection;

    const marks: [string, ActiveFormat][] = [
      ['strong', 'bold'],
      ['emphasis', 'italic'],
      ['strike_through', 'strike'],
      ['inlineCode', 'code'],
      ['link', 'link'],
    ];
    for (const [name, format] of marks) {
      const type = state.schema.marks[name];
      if (!type) continue;
      const on = empty
        ? !!type.isInSet(state.storedMarks ?? $from.marks())
        : state.doc.rangeHasMark(from, to, type);
      if (on) active.add(format);
    }

    let listSeen = false;
    for (let depth = $from.depth; depth > 0; depth--) {
      const node = $from.node(depth);
      switch (node.type.name) {
        case 'heading':
          if (node.attrs.level >= 1 && node.attrs.level <= 3)
            active.add(`h${node.attrs.level}` as ActiveFormat);
          break;
        case 'blockquote':
          active.add('quote');
          break;
        case 'code_block':
          active.add('codeblock');
          break;
        case 'list_item':
          if (!listSeen && node.attrs.checked != null) {
            active.add('task');
            listSeen = true;
          }
          break;
        case 'bullet_list':
          if (!listSeen) active.add('bullet');
          listSeen = true;
          break;
        case 'ordered_list':
          if (!listSeen) active.add('ordered');
          listSeen = true;
          break;
      }
    }
    return active;
  }

  linkContext(): LinkContext {
    const view = this.view();
    if (!view) return { selectedText: '', inLink: false };
    const { from, to } = view.state.selection;
    return {
      selectedText: view.state.doc.textBetween(from, to, ' '),
      inLink: this.activeFormats().has('link'),
    };
  }

  insertLink(text: string, url: string): void {
    const view = this.view();
    if (!view) return;
    const { state } = view;
    const type = state.schema.marks.link;
    if (!type || !text) return;
    const { from, to } = state.selection;
    const marks = [...state.selection.$from.marks().filter((m) => m.type !== type), type.create({ href: url })];
    view.dispatch(state.tr.replaceWith(from, to, state.schema.text(text, marks)).scrollIntoView());
    view.focus();
  }

  removeLink(): void {
    this.action((ctx) => ctx.get(commandsCtx).call(removeLinkCommand.key));
    this.focus();
  }

  insertImage(url: string, alt: string): void {
    const view = this.view();
    if (!view) return;
    const { state } = view;
    const block = state.schema.nodes['image-block'];
    const { $from, empty } = state.selection;
    // A standalone image goes in as a resizable block; inside text it stays inline.
    if (block && empty && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0) {
      view.dispatch(
        state.tr.replaceSelectionWith(block.create({ src: url, alt })).scrollIntoView(),
      );
    } else {
      this.action((ctx) => ctx.get(commandsCtx).call(insertImageCommand.key, { src: url, alt }));
    }
    view.focus();
  }
}
