import {
  ALargeSmall,
  Bold,
  Code,
  Columns2,
  createElement,
  FileDown,
  FilePlus,
  FolderOpen,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  PenLine,
  Redo2,
  Save,
  SquareCode,
  Strikethrough,
  Table,
  TextQuote,
  Undo2,
  type IconNode,
} from 'lucide';

import type { ActiveFormat, FormatCommand, Mode } from './types';

/** Everything a toolbar button can trigger. */
export type ToolbarAction =
  | FormatCommand
  | 'link'
  | 'image'
  | 'new'
  | 'open'
  | 'save'
  | 'export_pdf'
  | 'fonts';

interface ButtonSpec {
  action: ToolbarAction;
  icon: IconNode;
  label: string;
  shortcut?: string;
}

const mod = /Mac/i.test(navigator.userAgent) ? '⌘' : 'Ctrl+';

const GROUPS: ButtonSpec[][] = [
  [
    { action: 'new', icon: FilePlus, label: 'New', shortcut: `${mod}N` },
    { action: 'open', icon: FolderOpen, label: 'Open', shortcut: `${mod}O` },
    { action: 'save', icon: Save, label: 'Save', shortcut: `${mod}S` },
    { action: 'export_pdf', icon: FileDown, label: 'Export as PDF', shortcut: `${mod}E` },
  ],
  [
    { action: 'undo', icon: Undo2, label: 'Undo', shortcut: `${mod}Z` },
    { action: 'redo', icon: Redo2, label: 'Redo', shortcut: `${mod}Y` },
  ],
  [
    { action: 'bold', icon: Bold, label: 'Bold', shortcut: `${mod}B` },
    { action: 'italic', icon: Italic, label: 'Italic', shortcut: `${mod}I` },
    { action: 'strike', icon: Strikethrough, label: 'Strikethrough' },
    { action: 'code', icon: Code, label: 'Inline code' },
  ],
  [
    { action: 'h1', icon: Heading1, label: 'Heading 1' },
    { action: 'h2', icon: Heading2, label: 'Heading 2' },
    { action: 'h3', icon: Heading3, label: 'Heading 3' },
  ],
  [
    { action: 'bullet', icon: List, label: 'Bulleted list' },
    { action: 'ordered', icon: ListOrdered, label: 'Numbered list' },
    { action: 'task', icon: ListTodo, label: 'Task list' },
    { action: 'quote', icon: TextQuote, label: 'Quote' },
    { action: 'codeblock', icon: SquareCode, label: 'Code block' },
  ],
  [
    { action: 'link', icon: Link, label: 'Link', shortcut: `${mod}K` },
    { action: 'image', icon: Image, label: 'Insert image', shortcut: `${mod}Shift+I` },
    { action: 'table', icon: Table, label: 'Insert table' },
    { action: 'hr', icon: Minus, label: 'Horizontal rule' },
  ],
  [{ action: 'fonts', icon: ALargeSmall, label: 'WYSIWYG fonts and sizes' }],
];

function icon(node: IconNode): SVGElement {
  return createElement(node, { width: 18, height: 18, 'aria-hidden': 'true' });
}

export class Toolbar {
  private readonly buttons = new Map<ToolbarAction, HTMLButtonElement>();
  private readonly modeButtons = new Map<Mode, HTMLButtonElement>();

  constructor(
    root: HTMLElement,
    onAction: (action: ToolbarAction) => void,
    onMode: (mode: Mode) => void,
  ) {
    for (const group of GROUPS) {
      const element = document.createElement('div');
      element.className = 'tb-group';
      for (const spec of group) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'tb-button';
        button.title = spec.shortcut ? `${spec.label} (${spec.shortcut})` : spec.label;
        button.setAttribute('aria-label', spec.label);
        button.append(icon(spec.icon));
        // Keep focus and selection in the editor while clicking the toolbar.
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => onAction(spec.action));
        this.buttons.set(spec.action, button);
        element.append(button);
      }
      root.append(element);
    }

    const spacer = document.createElement('div');
    spacer.className = 'spacer';
    root.append(spacer);

    const modes = document.createElement('div');
    modes.className = 'tb-modes';
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', 'Editing mode');
    const modeSpecs: [Mode, IconNode, string, string][] = [
      ['split', Columns2, 'Markdown', `Markdown source with live preview (${mod}1)`],
      ['wysiwyg', PenLine, 'WYSIWYG', `Edit the formatted document directly (${mod}2)`],
    ];
    for (const [mode, node, label, title] of modeSpecs) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tb-mode';
      button.title = title;
      button.append(icon(node), label);
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => onMode(mode));
      this.modeButtons.set(mode, button);
      modes.append(button);
    }
    root.append(modes);
  }

  setActive(active: Set<ActiveFormat>): void {
    for (const [action, button] of this.buttons) {
      const on = active.has(action as ActiveFormat);
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', String(on));
    }
  }

  setMode(mode: Mode): void {
    for (const [key, button] of this.modeButtons) {
      button.classList.toggle('active', key === mode);
      button.setAttribute('aria-pressed', String(key === mode));
    }
  }
}
