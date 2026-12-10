/** Formatting actions offered by the toolbar. Both editors implement all of them. */
export type FormatCommand =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'quote'
  | 'codeblock'
  | 'table'
  | 'hr'
  | 'undo'
  | 'redo';

/** Formats that can be shown as "active" for the current selection. */
export type ActiveFormat = Exclude<FormatCommand, 'table' | 'hr' | 'undo' | 'redo'> | 'link';

export interface LinkContext {
  /** The selected text, used to pre-fill the link dialog. */
  selectedText: string;
  /** Whether the selection is already inside a link. */
  inLink: boolean;
}

/** What the application needs from an editing surface, whichever mode is active. */
export interface EditorSurface {
  focus(): void;
  exec(command: FormatCommand): void;
  activeFormats(): Set<ActiveFormat>;
  linkContext(): LinkContext;
  insertLink(text: string, url: string): void;
  removeLink(): void;
  insertImage(url: string, alt: string): void;
}

export type Mode = 'split' | 'wysiwyg';
