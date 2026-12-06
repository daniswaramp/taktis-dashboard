import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createDefaultProjectDatabaseSchema,
  HttpError,
  validateBlockContent,
  validateDatabaseSchema,
  validatePageProperties,
} from '../src/lib/types';

describe('database schema & property validation', () => {
  it('validates default project database schema', () => {
    const schema = validateDatabaseSchema(createDefaultProjectDatabaseSchema());
    assert.ok(schema.properties.length >= 5);
    assert.equal(schema.properties[0].id, 'status');
  });

  it('rejects duplicate property ids or unknown property types', () => {
    assert.throws(
      () =>
        validateDatabaseSchema({
          properties: [
            { id: 'status', name: 'Status', type: 'status' },
            { id: 'status', name: 'Status 2', type: 'select' },
          ],
        }),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );

    assert.throws(
      () =>
        validateDatabaseSchema({
          properties: [{ id: 'bad', name: 'Bad', type: 'unknown_type' }],
        }),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });

  it('validates typed properties and rejects invalid dates, URLs, numbers, and relation UUIDs', () => {
    const schema = validateDatabaseSchema({
      properties: [
        { id: 'status', name: 'Status', type: 'status' },
        { id: 'due_date', name: 'Due', type: 'date' },
        { id: 'budget', name: 'Budget', type: 'number' },
        { id: 'link', name: 'Link', type: 'url' },
        { id: 'project', name: 'Project', type: 'relation' },
      ],
    });

    const valid = validatePageProperties(schema, {
      status: 'in_progress',
      due_date: '2026-12-15',
      budget: 2500,
      link: 'https://taktis.id',
      project: ['11111111-1111-1111-1111-111111111111'],
    });
    assert.equal(valid.budget, 2500);

    assert.throws(
      () => validatePageProperties(schema, { due_date: 'not-a-date' }),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
    assert.throws(
      () => validatePageProperties(schema, { link: 'not-a-url' }),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
    assert.throws(
      () => validatePageProperties(schema, { budget: '100' }),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
    assert.throws(
      () => validatePageProperties(schema, { project: ['not-a-uuid'] }),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });

  it('validates database_view block content', () => {
    const valid = validateBlockContent('database_view', {
      database_id: '11111111-1111-1111-1111-111111111111',
    });
    assert.equal(valid.database_id, '11111111-1111-1111-1111-111111111111');
    assert.equal(valid.view_id, null);

    assert.throws(
      () => validateBlockContent('database_view', {}),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });
});
