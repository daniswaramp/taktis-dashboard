import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import {
  buildCsvImportPlan,
  buildNotionImportPlan,
  extractNotionZipEntries,
  inferDatabaseSchemaFromRows,
  normalizeNotionPathKey,
  parseCsv,
  parseCsvWithHeaders,
  parseNotionMarkdownToBlocks,
  pickFlatImportFolder,
  stripNotionId,
} from '../src/lib/notion-import';
import { DATABASE_VIEW_TYPES } from '../src/lib/types';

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

  it('handles malformed percent-encoding and detects html/office attachment MIME types', () => {
    const zipBytes = zipSync({
      'Docs/Report 44444444444444444444444444444444.md': strToU8(
        '# Report\n\n[File](100%20final.html)\n\n[Raw](100%raw.txt)\n'
      ),
      'Docs/100 final.html': strToU8('<h1>Hi</h1>'),
      'Docs/100%raw.txt': strToU8('raw'),
    });
    const entries = extractNotionZipEntries(zipBytes);
    const plan = buildNotionImportPlan(entries);
    assert.equal(plan.attachments.get('Docs/100 final.html')?.mimeType, 'text/html');
    assert.equal(plan.attachments.get('Docs/100%raw.txt')?.mimeType, 'text/plain');
    assert.equal(plan.pages[0].attachmentPaths.length, 2);
  });

  it('prefers _all.csv, consumes database wrapper .md, parses <aside>, and resolves internal links', () => {
    const zipBytes = zipSync({
      'TAKTIS 429d928e771081da81fac7789be6259c.md': strToU8(
        '# TAKTIS\n\n<aside>\n🎯\n\n**IT Solution Partner**\n</aside>\n\n[Client Projects](TAKTIS/Client%20Projects%20aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md)\n\n[Marketing & Sales Plan]\n(TAKTIS/Marketing%20bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md)\n'
      ),
      'TAKTIS/Marketing bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md': strToU8('# Marketing\n\nLaunch campaign'),
      'TAKTIS/Client Projects aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md': strToU8('# Client Projects'),
      'TAKTIS/Client Projects aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.csv': strToU8('Name,Status\nFiltered Only,Done\n'),
      'TAKTIS/Client Projects aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_all.csv': strToU8(
        'Name,Status,Update Notes,Stage\nBlecet Rims,In Progress,Needs proposal,Discovery\nAlpha Web,Done,Launched,Closed\n'
      ),
    });

    const plan = buildNotionImportPlan(extractNotionZipEntries(zipBytes));
    assert.equal(plan.databases.length, 1);
    assert.equal(plan.databases[0].items.length, 2);
    assert.equal(plan.databases[0].items[0].title, 'Blecet Rims');
    // Duplicate status/stage columns deduplicated and "Update Notes" kept as text rather than broken date
    const ids = plan.databases[0].schema.properties.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(plan.databases[0].items[0].properties.update_notes, 'Needs proposal');

    // Wrapper .md for Client Projects must not create duplicate standalone page
    assert.deepEqual(
      plan.pages.map((p) => p.title),
      ['TAKTIS', 'Marketing']
    );
    assert.equal(
      normalizeNotionPathKey('TAKTIS 429d928e771081da81fac7789be6259c.md'),
      normalizeNotionPathKey('TAKTIS')
    );

    const taktis = plan.pages[0];
    assert.equal(taktis.blocks[0].type, 'callout');
    assert.equal(taktis.blocks[0].content.icon, '🎯');
    assert.equal(taktis.blocks[0].content.text, '**IT Solution Partner**');
    assert.equal(taktis.blocks[1].type, 'child_page');
    assert.equal(
      taktis.blocks[1].content._import_page_path,
      'TAKTIS/Client Projects aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_all.csv'
    );
    assert.equal(taktis.blocks[2].type, 'child_page');
    assert.equal(
      taktis.blocks[2].content._import_page_path,
      'TAKTIS/Marketing bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md'
    );
  });

  it('supports semicolon CSV delimiters and standalone buildCsvImportPlan', () => {
    const csv = 'Name;Status;Budget\nTask 1;Active;500\n';
    const plan = buildCsvImportPlan('My Tracker 1234567890abcdef1234567890abcdef.csv', csv);
    assert.equal(plan.databases.length, 1);
    assert.equal(plan.databases[0].title, 'My Tracker');
    assert.equal(plan.databases[0].items.length, 1);
    assert.equal(plan.databases[0].items[0].properties.budget, 500);
    assert.equal(plan.databases[0].items[0].properties.status, 'active');
  });

  it('matches attachment links containing parentheses, folder Notion IDs, and bullet-list attachments', () => {
    const zipBytes = zipSync({
      'Assets/Proposal Template (Standard TAKTIS) aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md': strToU8(
        '# Proposal Template (Standard TAKTIS)\n\n[01._PROPOSAL_TEMPLATES.docx](Proposal%20Template%20(Standard%20TAKTIS)/01._PROPOSAL_TEMPLATES.docx)\n\n- ![Banner](Proposal%20Template%20(Standard%20TAKTIS)/banner.png)\n'
      ),
      'Assets/Proposal Template (Standard TAKTIS) aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/01._PROPOSAL_TEMPLATES.docx':
        new Uint8Array([80, 75, 3, 4]),
      'Assets/Proposal Template (Standard TAKTIS) aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/banner.png':
        new Uint8Array([137, 80, 78, 71]),
    });

    const plan = buildNotionImportPlan(extractNotionZipEntries(zipBytes));
    assert.equal(plan.pages.length, 1);
    const page = plan.pages[0];
    assert.equal(page.attachmentPaths.length, 2);
    assert.deepEqual(
      page.blocks.map((b) => b.type),
      ['file', 'file']
    );
  });

  it('infers columns for 0-row CSVs, cleans local relation links, matches truncated row .md names, and recovers Untitled DB names', () => {
    const zipBytes = zipSync({
      'TAKTIS 11111111111111111111111111111111.md': strToU8(
        '# TAKTIS\n\n[Sprint Milestones](TAKTIS/3bc1c3c891e8482cae4aad888607a0da.csv)\n'
      ),
      'TAKTIS/Leads & Pipeline 22222222222222222222222222222222.csv': strToU8(
        'Name,Status,Due Date,Estimated Value\n'
      ),
      'TAKTIS/3bc1c3c891e8482cae4aad888607a0da.csv': strToU8(
        'Name,Phase,Window\nCloudflare Pages (Next.js),Minggu 1,Dec 8, 2026 -> Dec 15, 2026\nFFmpeg / Remotion + Edge-TTS,Minggu 2,Dec 10, 2026\nBlecet Rims (TAKTIS/Client%20Projects/Blecet%20Rims%20aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md),Minggu 3,Dec 12, 2026\n'
      ),
      'TAKTIS/Sprint Milestones/Cloudflare Pages (Next js) bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md': strToU8(
        '# Cloudflare Pages (Next.js)\n\nSetup hosting\n'
      ),
      'TAKTIS/Sprint Milestones/FFmpeg Remotion + Edge-TTS cccccccccccccccccccccccccccccccc.md': strToU8(
        '# FFmpeg / Remotion + Edge-TTS\n\nPipeline notes\n'
      ),
    });

    const parsedEmpty = parseCsvWithHeaders('Name,Status,Budget\n');
    assert.deepEqual(parsedEmpty.headers, ['Name', 'Status', 'Budget']);
    assert.equal(parsedEmpty.rows.length, 0);

    const plan = buildNotionImportPlan(extractNotionZipEntries(zipBytes));
    const leadsDb = plan.databases.find((d) => d.title === 'Leads & Pipeline');
    assert.ok(leadsDb);
    assert.equal(leadsDb.schema.properties.length, 3);

    // Recovered DB title from incoming [Sprint Milestones](...csv) link
    const sprintDb = plan.databases.find((d) => d.title === 'Sprint Milestones');
    assert.ok(sprintDb);
    assert.equal(sprintDb.items.length, 3);
    assert.equal(sprintDb.items[0].blocks[0]?.content.text, 'Setup hosting');
    assert.equal(sprintDb.items[1].blocks[0]?.content.text, 'Pipeline notes');
    // Stripped local relation .md suffix from row title
    assert.equal(sprintDb.items[2].title, 'Blecet Rims');
    // Matched row .md files should be consumed instead of leaking duplicate standalone pages
    assert.deepEqual(
      plan.pages.map((p) => p.title),
      ['TAKTIS']
    );
    assert.equal(
      sprintDb.items[0].sourcePath,
      'TAKTIS/Sprint Milestones/Cloudflare Pages (Next js) bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md'
    );
  });

  it('converts bullet links targeting markdown pages into child_page blocks and strips raw .md links in prose', () => {
    const knownPageKeys = new Map([['taktis/sub page', 'TAKTIS/Sub Page 11111111111111111111111111111111.md']]);
    const { blocks } = parseNotionMarkdownToBlocks(
      '# Hub\n\n- [Sub Page](Sub%20Page%2011111111111111111111111111111111.md)\n- See [Sub Page](Sub%20Page%2011111111111111111111111111111111.md) for details\n',
      { pageTitle: 'Hub', baseDir: 'TAKTIS', knownPageKeys }
    );
    assert.equal(blocks[0].type, 'child_page');
    assert.equal(blocks[0].content._import_page_path, 'TAKTIS/Sub Page 11111111111111111111111111111111.md');
    assert.equal(blocks[1].type, 'bullet_list');
    assert.equal(blocks[1].content.text, 'See Sub Page for details');
  });

  it('flattens deep Notion folders to 1 root folder and supports all 10 database view types', () => {
    assert.deepEqual(
      pickFlatImportFolder('Private & Shared/TAKTIS 429d928e771081da81fac7789be6259c/Projects/Client Projects'),
      { key: 'taktis', title: 'TAKTIS' }
    );
    assert.deepEqual(DATABASE_VIEW_TYPES, [
      'kanban',
      'table',
      'board',
      'gallery',
      'list',
      'chart',
      'dashboard',
      'timeline',
      'feed',
      'calendar',
    ]);
  });
});
