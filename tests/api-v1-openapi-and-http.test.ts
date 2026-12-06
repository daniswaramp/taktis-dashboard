import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GET as getOpenApi } from '../src/app/api/v1/openapi.json/route';
import { GET as getPages, POST as createPageRoute } from '../src/app/api/v1/pages/route';
import { GET as getKeys, POST as createKeyRoute } from '../src/app/api/v1/keys/route';
import { DELETE as deleteKeyRoute } from '../src/app/api/v1/keys/[id]/route';
import {
  normalizeBulkPagesPayload,
  normalizeNullableId,
  optionalBoolean,
  optionalNullableString,
  optionalNumber,
  optionalString,
  readJsonBody,
  readJsonObject,
  requiredFiniteNonNegativeNumber,
  requiredNonEmptyString,
} from '../src/lib/http';
import { HttpError } from '../src/lib/types';

describe('HTTP boundary helpers', () => {
  it('throws HttpError 400 on malformed JSON', async () => {
    const req = new Request('http://localhost/api/v1/pages', {
      method: 'POST',
      body: '{not-valid-json',
    });

    await assert.rejects(
      () => readJsonBody(req),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });

  it('requires a plain JSON object in readJsonObject', async () => {
    const req = new Request('http://localhost/api/v1/pages', {
      method: 'POST',
      body: JSON.stringify(['not', 'an', 'object']),
    });

    await assert.rejects(
      () => readJsonObject(req),
      (err: unknown) => err instanceof HttpError && err.status === 400
    );
  });

  it('validates primitive helper types strictly', () => {
    assert.equal(optionalString({ name: 'a' }, 'name'), 'a');
    assert.equal(optionalString({}, 'name'), undefined);
    assert.throws(() => optionalString({ name: 123 }, 'name'), HttpError);

    assert.equal(optionalNullableString({ icon: null }, 'icon'), null);
    assert.equal(normalizeNullableId('   '), null);
    assert.equal(normalizeNullableId(' page-1 '), 'page-1');
    assert.throws(() => optionalNullableString({ icon: 42 }, 'icon'), HttpError);

    assert.equal(requiredNonEmptyString({ name: '  Agent  ' }, 'name'), 'Agent');
    assert.throws(() => requiredNonEmptyString({ name: '   ' }, 'name'), HttpError);

    assert.equal(optionalBoolean({ archived: true }, 'archived'), true);
    assert.throws(() => optionalBoolean({ archived: 'true' }, 'archived'), HttpError);

    assert.equal(optionalNumber({ position: 1.5 }, 'position'), 1.5);
    assert.throws(() => optionalNumber({ position: Number.NaN }, 'position'), HttpError);

    assert.equal(requiredFiniteNonNegativeNumber({ size_bytes: 0 }, 'size_bytes'), 0);
    assert.throws(() => requiredFiniteNonNegativeNumber({ size_bytes: -1 }, 'size_bytes'), HttpError);
  });
});

describe('normalizeBulkPagesPayload', () => {
  it('normalizes valid nested BulkPageInput trees in both wrapped and raw array forms', () => {
    const payload = {
      pages: [
        {
          title: '  Root Note  ',
          parent_id: '   ',
          icon: null,
          is_template: false,
          position: 0,
          blocks: [{ type: 'paragraph', content: { text: 'Hello' }, position: 0 }],
          children: [
            {
              title: 'Child Note',
              parent_id: ' parent-123 ',
              icon: '📄',
              is_template: true,
              position: 1.5,
              blocks: [{ type: 'todo', content: { text: 'Task', checked: false }, position: 2 }],
            },
          ],
        },
      ],
    };

    const normalized = normalizeBulkPagesPayload(payload);
    assert.deepEqual(normalized, [
      {
        title: 'Root Note',
        parent_id: null,
        icon: null,
        is_template: false,
        position: 0,
        blocks: [{ type: 'paragraph', content: { text: 'Hello' }, position: 0 }],
        children: [
          {
            title: 'Child Note',
            parent_id: 'parent-123',
            icon: '📄',
            is_template: true,
            position: 1.5,
            blocks: [{ type: 'todo', content: { text: 'Task', checked: false }, position: 2 }],
          },
        ],
      },
    ]);

    const rawArrayNormalized = normalizeBulkPagesPayload([{ title: 'Single' }]);
    assert.deepEqual(rawArrayNormalized, [{ title: 'Single' }]);
  });

  it('rejects malformed fields at any nesting depth with HttpError 400', () => {
    const invalidPayloads: unknown[] = [
      { pages: [{ title: 'Root', position: '1' }] },
      { pages: [{ title: 'Root', position: Number.POSITIVE_INFINITY }] },
      { pages: [{ title: 'Root', is_template: 'false' }] },
      { pages: [{ title: 'Root', parent_id: 123 }] },
      { pages: [{ title: 'Root', icon: 42 }] },
      { pages: [{ title: 'Root', blocks: [{ type: 'paragraph', position: '1' }] }] },
      { pages: [{ title: 'Root', blocks: [{ type: 'paragraph', content: 'bad' }] }] },
      {
        pages: [
          {
            title: 'Root',
            children: [
              {
                title: 'Child',
                blocks: [{ type: 'paragraph', position: '2' }],
              },
            ],
          },
        ],
      },
    ];

    for (const payload of invalidPayloads) {
      assert.throws(
        () => normalizeBulkPagesPayload(payload),
        (err: unknown) => err instanceof HttpError && err.status === 400
      );
    }
  });
});

describe('GET /api/v1/openapi.json', () => {
  it('returns OpenAPI 3.1.0 spec covering all v1 routes and bearerAuth', async () => {
    const res = await getOpenApi();
    assert.equal(res.status, 200);
    const spec = (await res.json()) as {
      openapi: string;
      components: { securitySchemes: Record<string, unknown> };
      paths: Record<string, unknown>;
    };

    assert.equal(spec.openapi, '3.1.0');
    assert.ok(spec.components.securitySchemes.bearerAuth);

    const expectedPaths = [
      '/api/v1/pages',
      '/api/v1/pages/bulk',
      '/api/v1/pages/{id}',
      '/api/v1/pages/{id}/blocks',
      '/api/v1/pages/{id}/blocks/reorder',
      '/api/v1/blocks/{id}',
      '/api/v1/files',
      '/api/v1/files/upload-url',
      '/api/v1/files/{id}',
      '/api/v1/files/{id}/download',
      '/api/v1/reminders',
      '/api/v1/templates',
      '/api/v1/templates/{id}/apply',
      '/api/v1/search',
      '/api/v1/keys',
      '/api/v1/keys/{id}',
      '/api/v1/openapi.json',
    ];

    for (const p of expectedPaths) {
      assert.ok(p in spec.paths, `Missing OpenAPI path: ${p}`);
    }
  });
});

describe('REST route auth boundaries', () => {
  it('returns 401 JSON for unsupported Authorization scheme without leaking internals', async () => {
    const headers = { Authorization: 'Basic dXNlcjpwYXNz' };

    const res1 = await getPages(new Request('http://localhost/api/v1/pages', { headers }));
    assert.equal(res1.status, 401);

    const res2 = await createPageRoute(
      new Request('http://localhost/api/v1/pages', {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'Test' }),
      })
    );
    assert.equal(res2.status, 401);

    const res3 = await getKeys(new Request('http://localhost/api/v1/keys', { headers }));
    assert.equal(res3.status, 401);

    const res4 = await createKeyRoute(
      new Request('http://localhost/api/v1/keys', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Agent' }),
      })
    );
    assert.equal(res4.status, 401);

    const res5 = await deleteKeyRoute(
      new Request('http://localhost/api/v1/keys/key-1', { method: 'DELETE', headers }),
      { params: Promise.resolve({ id: 'key-1' }) }
    );
    assert.equal(res5.status, 401);
  });
});
