import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK_TYPES,
  HttpError,
  isTextEditableFile,
  sanitizeFilename,
  validateBlockContent,
  type BlockType,
} from '../src/lib/types';

describe('sanitizeFilename', () => {
  it('strips unix path traversal segments', () => {
    assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  });

  it('strips windows backslash traversal segments', () => {
    assert.equal(sanitizeFilename('..\\..\\secret.txt'), 'secret.txt');
  });

  it('returns untitled for whitespace-only names', () => {
    assert.equal(sanitizeFilename('   '), 'untitled');
  });

  it('preserves safe filenames with spaces', () => {
    assert.equal(sanitizeFilename('notes 2026.md'), 'notes 2026.md');
  });

  it('returns untitled for dot segments', () => {
    assert.equal(sanitizeFilename('..'), 'untitled');
    assert.equal(sanitizeFilename('/'), 'untitled');
  });
});

describe('isTextEditableFile', () => {
  it('returns true for markdown and json files', () => {
    assert.equal(isTextEditableFile('notes.md', 'text/markdown'), true);
    assert.equal(isTextEditableFile('data.json', 'application/json'), true);
  });

  it('returns true for text/* mime types and code extensions', () => {
    assert.equal(isTextEditableFile('readme.txt', 'text/plain'), true);
    assert.equal(isTextEditableFile('index.ts', 'application/octet-stream'), true);
    assert.equal(isTextEditableFile('data.csv', 'text/csv'), true);
  });

  it('returns false for binary files like pdf and png', () => {
    assert.equal(isTextEditableFile('doc.pdf', 'application/pdf'), false);
    assert.equal(isTextEditableFile('pic.png', 'image/png'), false);
  });
});

describe('validateBlockContent', () => {
  it('exposes all 20 expected block types', () => {
    assert.equal(BLOCK_TYPES.length, 20);
    assert.ok(BLOCK_TYPES.includes('paragraph'));
    assert.ok(BLOCK_TYPES.includes('table'));
    assert.ok(BLOCK_TYPES.includes('kanban'));
    assert.ok(BLOCK_TYPES.includes('reminder'));
    assert.ok(BLOCK_TYPES.includes('file'));
    assert.ok(BLOCK_TYPES.includes('file_folder'));
    assert.ok(BLOCK_TYPES.includes('columns'));
  });

  it('validates kanban content', () => {
    const result = validateBlockContent('kanban', { title: 'Sprint', columns: [] });
    assert.deepEqual(result, { title: 'Sprint', columns: [] });
  });

  it('throws HttpError 400 for unknown block type', () => {
    assert.throws(
      () => validateBlockContent('unknown_type' as BlockType, {}),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });

  it('normalizes reminder completed to false when omitted', () => {
    const result = validateBlockContent('reminder', {
      title: 'Pay bill',
      due_at: '2026-12-10T10:00:00Z',
    });
    assert.equal(result.title, 'Pay bill');
    assert.equal(result.due_at, '2026-12-10T10:00:00Z');
    assert.equal(result.completed, false);
  });

  it('validates text and todo blocks with sensible defaults', () => {
    assert.deepEqual(validateBlockContent('paragraph', { text: 'Hello' }), { text: 'Hello' });
    assert.deepEqual(validateBlockContent('todo', { text: 'Task' }), {
      text: 'Task',
      checked: false,
    });
    assert.deepEqual(validateBlockContent('divider', {}), {});
    assert.deepEqual(validateBlockContent('table', { rows: [['A', 'B'], ['1', '2']] }), {
      rows: [['A', 'B'], ['1', '2']],
      has_header: true,
    });
    assert.deepEqual(
      validateBlockContent('file_folder', {
        title: 'Campaign Kit',
        view: 'list',
        categories: ['Pamphlets', 'pamphlets', 'PDFs'],
        items: [{ file_id: 'f1', category: 'Pamphlets' }, { file_id: '' }],
      }),
      {
        title: 'Campaign Kit',
        description: '',
        view: 'list',
        categories: ['Pamphlets', 'PDFs'],
        items: [{ file_id: 'f1', category: 'Pamphlets' }],
      }
    );
    assert.deepEqual(
      validateBlockContent('columns', {
        count: 3,
        widths: [30, 40, 30],
        columns: [
          { id: 'c1', items: [{ id: 'i1', type: 'heading', text: 'Col 1' }] },
          { id: 'c2', items: [{ id: 'i2', type: 'todo', text: 'Check' }] },
        ],
      }),
      {
        count: 3,
        widths: [30, 40, 30],
        columns: [
          { id: 'c1', items: [{ id: 'i1', type: 'heading', text: 'Col 1' }] },
          { id: 'c2', items: [{ id: 'i2', type: 'todo', text: 'Check', checked: false }] },
          { id: 'col-3', items: [] },
        ],
      }
    );
  });

  it('throws HttpError 400 when content is not an object', () => {
    assert.throws(
      () => validateBlockContent('paragraph', 'invalid'),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });
});
