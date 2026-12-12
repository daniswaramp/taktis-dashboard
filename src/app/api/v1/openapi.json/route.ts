import { BLOCK_TYPES } from '@/lib/types';

const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'Second Brain Workspace REST API',
    version: '1.0.0',
    description:
      'REST API v1 for pages, nested trees, blocks, reminders, templates, search, database-linked files, and session-gated API keys.',
  },
  servers: [{ url: '/' }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'Workspace API key (sb_...) created via a human session at POST /api/v1/keys.',
      },
      sessionCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'sb-access-token',
        description: 'Supabase authenticated browser session cookie.',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: { type: 'string' },
          code: { type: 'string' },
        },
      },
      Page: {
        type: 'object',
        required: ['id', 'title', 'is_template', 'archived', 'position', 'created_at', 'updated_at'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          parent_id: { type: ['string', 'null'], format: 'uuid' },
          title: { type: 'string' },
          icon: { type: ['string', 'null'] },
          cover_url: { type: ['string', 'null'] },
          cover_position: { type: 'number' },
          page_settings: { type: 'object', additionalProperties: true },
          is_template: { type: 'boolean' },
          archived: { type: 'boolean', description: 'True while the page is in Trash.' },
          deleted_at: { type: ['string', 'null'], format: 'date-time', description: 'When the page was moved to Trash.' },
          deleted_by: { type: ['string', 'null'] },
          position: { type: 'number' },
          favorited_at: {
            type: ['string', 'null'],
            format: 'date-time',
            description: 'Non-null while the page is a workspace favorite (shown in the sidebar Favorites section).',
          },
          favorited_by: { type: ['string', 'null'] },
          created_by: { type: ['string', 'null'] },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
      TrashItem: {
        type: 'object',
        required: ['id', 'title', 'deleted_at', 'descendant_count'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          title: { type: 'string' },
          icon: { type: ['string', 'null'] },
          cover_url: { type: ['string', 'null'] },
          cover_position: { type: 'number' },
          page_settings: { type: 'object', additionalProperties: true },
          is_database: { type: 'boolean' },
          parent_id: { type: ['string', 'null'], format: 'uuid' },
          parent_title: { type: ['string', 'null'], description: 'Title of the page it was in before it was trashed.' },
          deleted_at: { type: 'string', format: 'date-time' },
          deleted_by: { type: ['string', 'null'] },
          descendant_count: { type: 'integer', description: 'Sub-pages trashed together with this item.' },
        },
      },
      BlockType: {
        type: 'string',
        enum: [...BLOCK_TYPES],
      },
      Block: {
        type: 'object',
        required: ['id', 'page_id', 'type', 'position', 'content', 'created_at', 'updated_at'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          page_id: { type: 'string', format: 'uuid' },
          type: { $ref: '#/components/schemas/BlockType' },
          position: { type: 'number' },
          content: { type: 'object', additionalProperties: true },
          rich_text: { type: 'array', nullable: true, items: { type: 'object', additionalProperties: true } },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
      BlockInput: {
        type: 'object',
        required: ['type'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          type: { $ref: '#/components/schemas/BlockType' },
          content: { type: 'object', additionalProperties: true },
          rich_text: { type: 'array', nullable: true, items: { type: 'object', additionalProperties: true } },
          position: { type: 'number' },
        },
      },
      BulkPageInput: {
        type: 'object',
        required: ['title'],
        properties: {
          parent_id: { type: ['string', 'null'], format: 'uuid' },
          title: { type: 'string' },
          icon: { type: ['string', 'null'] },
          cover_url: { type: ['string', 'null'] },
          cover_position: { type: 'number' },
          page_settings: { type: 'object', additionalProperties: true },
          is_template: { type: 'boolean' },
          position: { type: 'number' },
          blocks: {
            type: 'array',
            items: { $ref: '#/components/schemas/BlockInput' },
          },
          children: {
            type: 'array',
            items: { $ref: '#/components/schemas/BulkPageInput' },
          },
        },
      },
      FileRecord: {
        type: 'object',
        required: ['id', 'name', 'mime_type', 'size_bytes', 'storage_path', 'created_at', 'updated_at'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          page_id: { type: ['string', 'null'], format: 'uuid' },
          block_id: { type: ['string', 'null'], format: 'uuid' },
          name: { type: 'string' },
          mime_type: { type: 'string' },
          size_bytes: { type: 'integer' },
          storage_path: { type: 'string' },
          created_by: { type: ['string', 'null'] },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
      ReminderItem: {
        type: 'object',
        required: ['block_id', 'page_id', 'page_title', 'content'],
        properties: {
          block_id: { type: 'string', format: 'uuid' },
          page_id: { type: 'string', format: 'uuid' },
          page_title: { type: 'string' },
          content: {
            type: 'object',
            required: ['title', 'due_at', 'completed'],
            properties: {
              title: { type: 'string' },
              due_at: { type: ['string', 'null'], format: 'date-time' },
              completed: { type: 'boolean' },
              note: { type: 'string' },
            },
          },
        },
      },
      ApiKey: {
        type: 'object',
        required: ['id', 'name', 'key_prefix', 'created_at'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          key_prefix: { type: 'string' },
          created_by: { type: ['string', 'null'] },
          last_used_at: { type: ['string', 'null'], format: 'date-time' },
          created_at: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
  paths: {
    '/api/v1/pages': {
      get: {
        summary: 'List pages',
        parameters: [
          { name: 'include_archived', in: 'query', schema: { type: 'boolean' } },
          { name: 'only_templates', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: {
          '200': {
            description: 'Pages list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { pages: { type: 'array', items: { $ref: '#/components/schemas/Page' } } },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Create a page',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  parent_id: { type: ['string', 'null'], format: 'uuid' },
                  icon: { type: ['string', 'null'] },
                  is_template: { type: 'boolean' },
                  position: { type: 'number' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created page',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { page: { $ref: '#/components/schemas/Page' } } },
              },
            },
          },
        },
      },
    },
    '/api/v1/pages/bulk': {
      post: {
        summary: 'Create a nested tree of pages and blocks',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['pages'],
                    properties: {
                      pages: { type: 'array', items: { $ref: '#/components/schemas/BulkPageInput' } },
                    },
                  },
                  {
                    type: 'array',
                    items: { $ref: '#/components/schemas/BulkPageInput' },
                  },
                ],
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created pages and block count',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    pages: { type: 'array', items: { $ref: '#/components/schemas/Page' } },
                    blocksCreated: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/pages/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        summary: 'Get a page with its ordered blocks and linked files',
        description: 'Returns 404 (code PAGE_IN_TRASH) for a page in Trash unless include_trashed=true.',
        parameters: [{ name: 'include_trashed', in: 'query', schema: { type: 'boolean' } }],
        responses: {
          '200': {
            description: 'Page bundle',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    page: { $ref: '#/components/schemas/Page' },
                    blocks: { type: 'array', items: { $ref: '#/components/schemas/Block' } },
                    files: { type: 'array', items: { $ref: '#/components/schemas/FileRecord' } },
                  },
                },
              },
            },
          },
        },
      },
      patch: {
        summary: 'Update page metadata, move a page, or star/un-star it',
        description:
          'Page nesting is unlimited: set parent_id to move a page under any other page (or null for the top level). Moving a page under itself or one of its own descendants returns 400 (code CYCLIC_HIERARCHY). Set is_favorite to add or remove the page from the workspace favorites; a request that only sets is_favorite does not change updated_at.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  icon: { type: ['string', 'null'] },
                  parent_id: { type: ['string', 'null'], format: 'uuid' },
                  is_template: { type: 'boolean' },
                  archived: { type: 'boolean' },
                  position: { type: 'number' },
                  is_favorite: { type: 'boolean', description: 'true stars the page, false removes the star.' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Updated page',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { page: { $ref: '#/components/schemas/Page' } } },
              },
            },
          },
        },
      },
      delete: {
        summary: 'Move a page and its sub-pages to Trash',
        description:
          'Soft delete: the page stays recoverable for 30 days (see /api/v1/trash). Returns 409 (code PAGE_IN_TRASH) if it is already in Trash.',
        responses: {
          '200': {
            description: 'Moved to Trash',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean' },
                    trashed: { type: 'boolean' },
                    message: { type: 'string' },
                    deleted_at: { type: 'string', format: 'date-time' },
                    trashed_count: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/trash': {
      get: {
        summary: 'List top-level items in Trash, newest first',
        description: 'Items in Trash for over 30 days are permanently deleted when the list is read.',
        parameters: [{ name: 'query', in: 'query', schema: { type: 'string' }, description: 'Filter by title.' }],
        responses: {
          '200': {
            description: 'Trash items',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { items: { type: 'array', items: { $ref: '#/components/schemas/TrashItem' } } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/trash/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      delete: {
        summary: 'Permanently delete a page that is in Trash',
        description: 'Cannot be undone. Returns 409 (code NOT_IN_TRASH) if the page is not in Trash.',
        responses: {
          '200': {
            description: 'Deleted permanently',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean' },
                    deleted_permanently: { type: 'boolean' },
                    purged_count: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/trash/{id}/restore': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        summary: 'Restore a page and the sub-pages trashed with it',
        description: 'If the original parent is still in Trash the page is restored to the top level.',
        responses: {
          '200': {
            description: 'Restored page',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { page: { $ref: '#/components/schemas/Page' } } },
              },
            },
          },
        },
      },
    },
    '/api/v1/pages/{id}/blocks': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        summary: 'List ordered blocks for a page',
        responses: {
          '200': {
            description: 'Blocks list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { blocks: { type: 'array', items: { $ref: '#/components/schemas/Block' } } },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Append one or more blocks to a page',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['blocks'],
                    properties: {
                      blocks: { type: 'array', items: { $ref: '#/components/schemas/BlockInput' } },
                    },
                  },
                  { $ref: '#/components/schemas/BlockInput' },
                ],
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created blocks',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { blocks: { type: 'array', items: { $ref: '#/components/schemas/Block' } } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/pages/{id}/blocks/batch': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        summary: 'Apply a batch of block delete/create/update/reorder ops',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  delete: { type: 'array', items: { type: 'string', format: 'uuid' } },
                  create: { type: 'array', items: { $ref: '#/components/schemas/BlockInput' } },
                  update: { type: 'array', items: { type: 'object', additionalProperties: true } },
                  reorder: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['id', 'position'],
                      properties: {
                        id: { type: 'string', format: 'uuid' },
                        position: { type: 'number' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Updated ordered blocks',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { blocks: { type: 'array', items: { $ref: '#/components/schemas/Block' } } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/pages/{id}/blocks/reorder': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        summary: 'Reorder blocks within a page',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['ordered_block_ids'],
                properties: {
                  ordered_block_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Reordered blocks',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { blocks: { type: 'array', items: { $ref: '#/components/schemas/Block' } } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/blocks/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      patch: {
        summary: 'Update a block',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  type: { $ref: '#/components/schemas/BlockType' },
                  content: { type: 'object', additionalProperties: true },
                  position: { type: 'number' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Updated block',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { block: { $ref: '#/components/schemas/Block' } } },
              },
            },
          },
        },
      },
      delete: {
        summary: 'Delete a block',
        responses: {
          '200': {
            description: 'Deleted',
            content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } },
          },
        },
      },
    },
    '/api/v1/files': {
      get: {
        summary: 'List files',
        parameters: [{ name: 'page_id', in: 'query', schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Files list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { files: { type: 'array', items: { $ref: '#/components/schemas/FileRecord' } } },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Upload a file via multipart, finalize a signed upload, or create a UTF-8 text file',
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: {
                  file: { type: 'string', format: 'binary' },
                  page_id: { type: 'string', format: 'uuid' },
                  block_id: { type: 'string', format: 'uuid' },
                },
              },
            },
            'application/json': {
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['finalize', 'storage_path', 'name', 'size_bytes'],
                    properties: {
                      finalize: { type: 'boolean', const: true },
                      storage_path: { type: 'string' },
                      name: { type: 'string' },
                      mime_type: { type: 'string' },
                      size_bytes: { type: 'integer' },
                      page_id: { type: ['string', 'null'], format: 'uuid' },
                      block_id: { type: ['string', 'null'], format: 'uuid' },
                    },
                  },
                  {
                    type: 'object',
                    required: ['name', 'text_content'],
                    properties: {
                      name: { type: 'string' },
                      text_content: { type: 'string' },
                      mime_type: { type: 'string' },
                      page_id: { type: ['string', 'null'], format: 'uuid' },
                      block_id: { type: ['string', 'null'], format: 'uuid' },
                    },
                  },
                ],
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created file metadata',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { file: { $ref: '#/components/schemas/FileRecord' } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/files/upload-url': {
      post: {
        summary: 'Create a signed Supabase Storage upload URL',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  mime_type: { type: 'string' },
                  page_id: { type: ['string', 'null'], format: 'uuid' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Signed upload URL payload',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    storage_path: { type: 'string' },
                    signed_url: { type: 'string' },
                    token: { type: 'string' },
                    safe_name: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/files/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        summary: 'Get file metadata and optional UTF-8 text content',
        parameters: [{ name: 'include_text', in: 'query', schema: { type: 'boolean' } }],
        responses: {
          '200': {
            description: 'File metadata',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    file: { $ref: '#/components/schemas/FileRecord' },
                    text_content: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
      patch: {
        summary: 'Rename a file, edit text content inline, or replace binary content',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  text_content: { type: 'string' },
                  mime_type: { type: 'string' },
                },
              },
            },
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  file: { type: 'string', format: 'binary' },
                  name: { type: 'string' },
                  mime_type: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Updated file metadata',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { file: { $ref: '#/components/schemas/FileRecord' } },
                },
              },
            },
          },
        },
      },
      delete: {
        summary: 'Delete a file from storage and metadata table',
        responses: {
          '200': {
            description: 'Deleted',
            content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } },
          },
        },
      },
    },
    '/api/v1/files/{id}/download': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        summary: 'Download file bytes as an attachment',
        responses: {
          '200': {
            description: 'Binary file response',
            content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
          },
        },
      },
    },
    '/api/v1/reminders': {
      get: {
        summary: 'List reminder blocks across non-archived pages',
        parameters: [
          { name: 'completed', in: 'query', schema: { type: 'boolean' } },
          { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'after', in: 'query', schema: { type: 'string', format: 'date-time' } },
        ],
        responses: {
          '200': {
            description: 'Reminders list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    reminders: { type: 'array', items: { $ref: '#/components/schemas/ReminderItem' } },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/templates': {
      get: {
        summary: 'List template pages',
        responses: {
          '200': {
            description: 'Templates list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { templates: { type: 'array', items: { $ref: '#/components/schemas/Page' } } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/templates/{id}/apply': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: {
        summary: 'Apply a template into an existing or newly created page',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  page_id: { type: 'string', format: 'uuid' },
                  parent_id: { type: ['string', 'null'], format: 'uuid' },
                  title: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Target page and cloned blocks',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    page: { $ref: '#/components/schemas/Page' },
                    blocks: { type: 'array', items: { $ref: '#/components/schemas/Block' } },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/search': {
      get: {
        summary: 'Search non-archived pages, block contents, and file names',
        parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Search results',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    pages: { type: 'array', items: { $ref: '#/components/schemas/Page' } },
                    blocks: { type: 'array', items: { $ref: '#/components/schemas/Block' } },
                    files: { type: 'array', items: { $ref: '#/components/schemas/FileRecord' } },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/keys': {
      get: {
        summary: 'List API keys (human session only; Bearer API keys forbidden)',
        security: [{ sessionCookie: [] }],
        responses: {
          '200': {
            description: 'API key metadata list (key_hash is never returned)',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { keys: { type: 'array', items: { $ref: '#/components/schemas/ApiKey' } } },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Create a new API key (human session only; raw key returned once)',
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created API key and one-time raw token',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    key: { $ref: '#/components/schemas/ApiKey' },
                    raw: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/keys/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      delete: {
        summary: 'Revoke/delete an API key (human session only)',
        security: [{ sessionCookie: [] }],
        responses: {
          '200': {
            description: 'Deleted',
            content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } },
          },
        },
      },
    },
    '/api/v1/databases/{id}/items': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        summary: 'Query items inside a project database page',
        responses: { '200': { description: 'Database and matching item pages' } },
      },
      post: {
        summary: 'Create a new item page inside a project database',
        responses: { '201': { description: 'Created item page and optional blocks' } },
      },
    },
    '/api/v1/databases/{id}/views': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { summary: 'List saved views for a database', responses: { '200': { description: 'Views list' } } },
      post: { summary: 'Create a database view', responses: { '201': { description: 'Created view' } } },
    },
    '/api/v1/databases/{id}/views/{viewId}': {
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'viewId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      ],
      patch: { summary: 'Update a database view', responses: { '200': { description: 'Updated view' } } },
      delete: { summary: 'Delete a database view', responses: { '200': { description: 'Deleted' } } },
    },
    '/api/v1/pages/{id}/properties': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      patch: { summary: 'Patch typed properties on a database item page', responses: { '200': { description: 'Updated page' } } },
    },
    '/api/v1/favorites': {
      get: {
        summary: 'List favorite pages (starred in the sidebar), oldest favorite first',
        description: 'Pages in Trash are not listed. Star or un-star a page with PATCH /api/v1/pages/{id} and is_favorite.',
        responses: {
          '200': {
            description: 'Favorite pages',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { pages: { type: 'array', items: { $ref: '#/components/schemas/Page' } } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/tasks': {
      get: { summary: 'List global workspace tasks (Kanban & Calendar)', responses: { '200': { description: 'Tasks list' } } },
      post: { summary: 'Create a global workspace task', responses: { '201': { description: 'Created task' } } },
    },
    '/api/v1/tasks/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      patch: { summary: 'Update a global workspace task', responses: { '200': { description: 'Updated task' } } },
      delete: { summary: 'Delete a global workspace task', responses: { '200': { description: 'Deleted' } } },
    },
    '/api/v1/pages/{id}/comments': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { summary: 'List comments on a page', responses: { '200': { description: 'Comments list' } } },
      post: { summary: 'Create a comment on a page or block', responses: { '201': { description: 'Created comment' } } },
    },
    '/api/v1/comments/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      patch: { summary: 'Resolve or reopen a comment', responses: { '200': { description: 'Updated comment' } } },
      delete: { summary: 'Delete a comment', responses: { '200': { description: 'Deleted' } } },
    },
    '/api/v1/pages/{id}/duplicate': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      post: { summary: 'Duplicate a page and its blocks', responses: { '201': { description: 'Duplicated page' } } },
    },
    '/api/v1/pages/{id}/backlinks': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: { summary: 'List pages referencing this page', responses: { '200': { description: 'Backlinks list' } } },
    },
    '/api/v1/members': {
      get: { summary: 'List allowed workspace member emails', responses: { '200': { description: 'Member emails' } } },
    },
    '/api/v1/activity': {
      get: { summary: 'List recent human and AI agent activity log entries', responses: { '200': { description: 'Activity entries' } } },
      delete: { summary: 'Delete multiple Inbox/activity entries by ID', responses: { '200': { description: 'Deleted count' } } },
    },
    '/api/v1/activity/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      delete: { summary: 'Delete one Inbox/activity entry', responses: { '200': { description: 'Deleted' } } },
    },
    '/api/v1/oauth/clients': {
      get: { summary: 'List OAuth 2.1 clients (human session only)', security: [{ sessionCookie: [] }], responses: { '200': { description: 'OAuth clients' } } },
      post: { summary: 'Create an OAuth 2.1 client_id and client_secret (human session only)', security: [{ sessionCookie: [] }], responses: { '201': { description: 'Created OAuth client' } } },
    },
    '/api/v1/oauth/clients/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      delete: { summary: 'Revoke/delete an OAuth 2.1 client (human session only)', security: [{ sessionCookie: [] }], responses: { '200': { description: 'Deleted' } } },
    },
    '/api/v1/openapi.json': {
      get: {
        summary: 'Get OpenAPI 3.1.0 specification',
        security: [],
        responses: {
          '200': {
            description: 'OpenAPI JSON document',
            content: { 'application/json': { schema: { type: 'object' } } },
          },
        },
      },
    },
  },
} as const;

export async function GET(): Promise<Response> {
  return Response.json(OPENAPI_SPEC);
}
