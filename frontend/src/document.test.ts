
import { describe, expect, it } from 'vitest';
import {
  createDocument,
  getDocumentContents,
  getDocumentName,
  isDocumentDirty,
  isTabDirty,
  markDocumentSaved,
  updateDocumentContents,
} from './document';

describe('getDocumentName', () => {
  it('returns Untitled when there is no file path', () => {
    expect(getDocumentName(null)).toBe('Untitled');
  });

  it('returns the filename from a Unix path', () => {
    expect(getDocumentName('/Users/dev/project/main.rs')).toBe('main.rs');
  });

  it('returns the filename from a Windows path', () => {
    expect(getDocumentName('C:\\Users\\dev\\main.rs')).toBe('main.rs');
  });
});

describe('isDocumentDirty', () => {
  it('returns false when contents match', () => {
    expect(isDocumentDirty('Hello', 'Hello')).toBe(false);
  });

  it('returns true when contents differ', () => {
    expect(isDocumentDirty('Hello!', 'Hello')).toBe(true);
  });
});

describe('document model', () => {
  it('creates an empty untitled document', () => {
    const document = createDocument(1);

    expect(document.id).toBe(1);
    expect(document.path).toBeNull();
    expect(getDocumentContents(document)).toBe('');
    expect(isTabDirty(document)).toBe(false);
  });

  it('creates a document with existing contents and path', () => {
    const document = createDocument(
      2,
      'Hello, dot!',
      '/project/main.rs',
    );

    expect(document.path).toBe('/project/main.rs');
    expect(getDocumentContents(document)).toBe('Hello, dot!');
    expect(isTabDirty(document)).toBe(false);
  });

  it('updates document contents without changing the original', () => {
    const original = createDocument(1, 'Hello');
    const updated = updateDocumentContents(original, 'Hello, dot!');

    expect(getDocumentContents(original)).toBe('Hello');
    expect(getDocumentContents(updated)).toBe('Hello, dot!');
    expect(isTabDirty(updated)).toBe(true);
  });

  it('marks the current contents as saved', () => {
    const document = createDocument(1, 'Hello');
    const edited = updateDocumentContents(document, 'Hello, dot!');
    const saved = markDocumentSaved(edited);

    expect(isTabDirty(saved)).toBe(false);
    expect(getDocumentContents(saved)).toBe('Hello, dot!');
  });

  it('preserves the original document metadata when updating', () => {
    const document = createDocument(1, 'Hello', '/project/main.rs');
    const updated = updateDocumentContents(document, 'Changed');

    expect(updated.id).toBe(1);
    expect(updated.path).toBe('/project/main.rs');
    expect(updated.savedContents).toBe('Hello');
    expect(updated.scrollTop).toBe(0);
  });
});
