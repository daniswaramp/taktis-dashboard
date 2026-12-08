import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import {
  buildNotionImportPlan,
  extractNotionZipEntries,
  inferDatabaseSchemaFromRows,
  parseCsv,
  parseNotionMarkdownToBlocks,
  stripNotionId,
} from '../src/lib/notion-import';
import { validateDatabaseSchema } from '../src/lib/types';

describe('Notion ZIP export importer', () => {
  it('strips 32-char hex Notion IDs and _all suffix from filenames', () => {
    assert.equal(
      stripNotionId('Project Plan 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d.md'),
      'Project Plan'
    );
    assert.equal(
      stripNotionId('Tasks 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d_all.csv'),
      'Tasks'
    );
  });

  it('parses RFC 4180 CSV with BOM, quoted commas, and escaped quotes', () => {
    const csv = '\uFEFFName,Status,Tags\n"Build ""Core"", v1",In Progress,"backend, api"\n';
    const rows = parseCsv(csv);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].Name, 'Build "Core", v1');
    assert.equal(rows[0].Status, 'In Progress');
    assert.equal(rows[0].Tags, 'backend, api');
  });

  it('keeps property ids unique when several columns map to the same well-known id', () => {
    const rows = [
      {
        Name: 'Proposal A',
        'Review Status': 'Draft',
        'Approval State': 'Pending',
        'Due Date': '2026-01-05',
        'Review Due': '2026-01-02',
        'Version': 'v1',
        'Version!': 'v1',
      },
      {
        Name: 'Proposal B',
        'Review Status': 'Final',
        'Approval State': 'Approved',
        'Due Date': '2026-02-05',
        'Review Due': '2026-02-01',
        'Version': 'v2',
        'Version!': 'v2',
      },
    ];
    const { schema, mapRowProperties } = inferDatabaseSchemaFromRows(rows);
    const ids = schema.properties.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.join(',')}`);
    assert.doesNotThrow(() => validateDatabaseSchema(schema));

    // Every column keeps its own value instead of overwriting another column's.
    const props = mapRowProperties(rows[0]);
    assert.equal(props.due_date, '2026-01-05');
    assert.equal(Object.keys(props).length, schema.properties.length);
  });

  it('infers database schema from CSV rows and maps row properties', () => {
    const rows = [
      { Name: 'Task A', Status: 'In Progress', Due: '2026-12-15', Done: 'No', Tags: 'ui, api' },
      { Name: 'Task B', Status: 'Done', Due: '2026-12-10', Done: 'Yes', Tags: 'api' },
    ];
    const { titleColumn, schema, mapRowProperties } = inferDatabaseSchemaFromRows(rows);
    assert.equal(titleColumn, 'Name');
    assert.equal(schema.properties.find((p) => p.id === 'status')?.type, 'status');
    assert.equal(schema.properties.find((p) => p.id === 'due_date')?.type, 'date');
    assert.equal(schema.properties.find((p) => p.name === 'Done')?.type, 'checkbox');

    const props = mapRowProperties(rows[0]);
    assert.equal(props.status, 'in_progress');
    assert.equal(props.due_date, '2026-12-15');
    assert.equal(props.done, false);
    assert.deepEqual(props.tags, ['ui', 'api']);
  });

  it('extracts nested Notion zips, matches database row markdown, and resolves local attachments', () => {
    const innerZip = zipSync({
      'Workspace/Tasks 11111111111111111111111111111111.csv': strToU8(
        'Name,Status,Priority\nBuild Importer,In Progress,High\n'
      ),
      'Workspace/Tasks/Build Importer 22222222222222222222222222222222.md': strToU8(
        '# Build Importer\n\n## Notes\n\n- [ ] Parse zip\n- [x] Parse CSV\n\n> 💡 Tip here\n\n![diagram](diagram.png)\n'
      ),
      'Workspace/Tasks/diagram.png': new Uint8Array([137, 80, 78, 71]),
      'Workspace/Roadmap 33333333333333333333333333333333.md': strToU8(
        '# Roadmap\n\n```ts\nconsole.log("hi");\n```\n'
      ),
    });

    const outerZip = zipSync({
      'Export-Part-1.zip': innerZip,
    });

    const entries = extractNotionZipEntries(outerZip);
    const plan = buildNotionImportPlan(entries);

    assert.equal(plan.databases.length, 1);
    assert.equal(plan.databases[0].title, 'Tasks');
    assert.equal(plan.databases[0].items.length, 1);

    const item = plan.databases[0].items[0];
    assert.equal(item.title, 'Build Importer');
    assert.equal(item.properties.status, 'in_progress');
    assert.equal(item.properties.priority, 'high');
    assert.ok(item.blocks.some((b) => b.type === 'todo' && b.content.checked === false));
    assert.ok(item.blocks.some((b) => b.type === 'callout' && b.content.icon === '💡'));
    assert.ok(
      item.blocks.some(
        (b) => b.type === 'file' && b.content._import_path === 'Workspace/Tasks/diagram.png'
      )
    );

    assert.equal(plan.pages.length, 1);
    assert.equal(plan.pages[0].title, 'Roadmap');
    assert.equal(plan.pages[0].blocks[0].type, 'code');
    assert.equal(plan.attachments.size, 1);
  });

  it('parses markdown headings, dividers, and lists cleanly', () => {
    const { blocks } = parseNotionMarkdownToBlocks('# Title\n\n## Sub\n\n- Item 1\n1. Step 1\n---\nHello', {
      pageTitle: 'Title',
    });
    assert.deepEqual(
      blocks.map((b) => b.type),
      ['heading_2', 'bullet_list', 'numbered_list', 'divider', 'paragraph']
    );
  });
});
