
import {
  EditorSelection,
  EditorState,
} from '@codemirror/state';
import { editorExtensions } from './editorExtensions';

export type DocumentTab = {
  id: number;
  path: string | null;
  state: EditorState;
  savedContents: string;
  scrollTop: number;
};

export function getDocumentName(path: string | null): string {
  if (path === null) {
    return 'Untitled';
  }

  return path.split(/[\\/]/).pop() || path;
}

export function isDocumentDirty(
  currentContents: string,
  savedContents: string,
): boolean {
  return currentContents !== savedContents;
}

export function createDocument(
  id: number,
  contents = '',
  path: string | null = null,
): DocumentTab {
  return {
    id,
    path,
    state: EditorState.create({
      doc: contents,
      selection: EditorSelection.cursor(0),
      extensions: editorExtensions,
    }),
    savedContents: contents,
    scrollTop: 0,
  };
}

export function getDocumentContents(document: DocumentTab): string {
  return document.state.doc.toString();
}

export function updateDocumentContents(
  document: DocumentTab,
  contents: string,
): DocumentTab {
  return {
    ...document,
    state: document.state.update({
      changes: {
        from: 0,
        to: document.state.doc.length,
        insert: contents,
      },
    }).state,
  };
}

export function isTabDirty(document: DocumentTab): boolean {
  return isDocumentDirty(
    getDocumentContents(document),
    document.savedContents,
  );
}

export function markDocumentSaved(document: DocumentTab): DocumentTab {
  return {
    ...document,
    savedContents: getDocumentContents(document),
  };
}
