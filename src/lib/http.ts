import { BLOCK_TYPES, HttpError, type BlockType, type BulkPageInput } from './types';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Safely parses a request JSON body, throwing HttpError 400 on malformed JSON.
 */
export async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, 'Invalid JSON body', 'INVALID_JSON');
  }
}

/**
 * Safely parses a request JSON body and verifies it is a plain JSON object.
 */
export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) {
    throw new HttpError(400, 'Request body must be a JSON object', 'VALIDATION_ERROR');
  }
  return body;
}

export function optionalString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  if (val === undefined) {
    return undefined;
  }
  if (typeof val !== 'string') {
    throw new HttpError(400, `Field "${key}" must be a string`, 'VALIDATION_ERROR');
  }
  return val;
}

export function optionalNullableString(
  obj: Record<string, unknown>,
  key: string
): string | null | undefined {
  const val = obj[key];
  if (val === undefined) {
    return undefined;
  }
  if (val === null) {
    return null;
  }
  if (typeof val !== 'string') {
    throw new HttpError(400, `Field "${key}" must be a string or null`, 'VALIDATION_ERROR');
  }
  return val;
}

export function normalizeNullableId(val: string | null | undefined): string | null | undefined {
  if (val === undefined) {
    return undefined;
  }
  if (val === null) {
    return null;
  }
  const trimmed = val.trim();
  return trimmed === '' ? null : trimmed;
}

export function requiredNonEmptyString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new HttpError(400, `Field "${key}" must be a non-empty string`, 'VALIDATION_ERROR');
  }
  return val.trim();
}

export function optionalBoolean(obj: Record<string, unknown>, key: string): boolean | undefined {
  const val = obj[key];
  if (val === undefined) {
    return undefined;
  }
  if (typeof val !== 'boolean') {
    throw new HttpError(400, `Field "${key}" must be a boolean`, 'VALIDATION_ERROR');
  }
  return val;
}

export function optionalNumber(obj: Record<string, unknown>, key: string): number | undefined {
  const val = obj[key];
  if (val === undefined) {
    return undefined;
  }
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new HttpError(400, `Field "${key}" must be a finite number`, 'VALIDATION_ERROR');
  }
  return val;
}

export function requiredFiniteNonNegativeNumber(obj: Record<string, unknown>, key: string): number {
  const val = obj[key];
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    throw new HttpError(
      400,
      `Field "${key}" must be a non-negative finite number`,
      'VALIDATION_ERROR'
    );
  }
  return val;
}

const BLOCK_TYPE_SET: ReadonlySet<string> = new Set(BLOCK_TYPES);

/**
 * Recursively validates and normalizes a BulkPageInput node at the HTTP boundary.
 */
export function normalizeBulkPageNode(rawNode: unknown, path = 'pages[0]'): BulkPageInput {
  if (!isPlainObject(rawNode)) {
    throw new HttpError(400, `${path} must be an object`, 'VALIDATION_ERROR');
  }

  const title = requiredNonEmptyString(rawNode, 'title');
  const parentId = normalizeNullableId(optionalNullableString(rawNode, 'parent_id'));
  const icon = optionalNullableString(rawNode, 'icon');
  const isTemplate = optionalBoolean(rawNode, 'is_template');
  const position = optionalNumber(rawNode, 'position');

  let blocks: BulkPageInput['blocks'];
  if (rawNode.blocks !== undefined) {
    if (!Array.isArray(rawNode.blocks)) {
      throw new HttpError(400, `${path}.blocks must be an array`, 'VALIDATION_ERROR');
    }
    blocks = rawNode.blocks.map((rawBlock, index) => {
      const blockPath = `${path}.blocks[${index}]`;
      if (!isPlainObject(rawBlock)) {
        throw new HttpError(400, `${blockPath} must be an object`, 'VALIDATION_ERROR');
      }
      const type = requiredNonEmptyString(rawBlock, 'type');
      if (!BLOCK_TYPE_SET.has(type)) {
        throw new HttpError(400, `Unknown block type: ${type}`, 'INVALID_BLOCK_TYPE');
      }
      const blockPosition = optionalNumber(rawBlock, 'position');
      if (
        rawBlock.content !== undefined &&
        rawBlock.content !== null &&
        !isPlainObject(rawBlock.content)
      ) {
        throw new HttpError(400, `${blockPath}.content must be an object`, 'INVALID_BLOCK_CONTENT');
      }
      const content =
        rawBlock.content === undefined || rawBlock.content === null
          ? undefined
          : (rawBlock.content as Record<string, unknown>);

      return {
        type: type as BlockType,
        ...(content !== undefined ? { content } : {}),
        ...(blockPosition !== undefined ? { position: blockPosition } : {}),
      };
    });
  }

  let children: BulkPageInput[] | undefined;
  if (rawNode.children !== undefined) {
    if (!Array.isArray(rawNode.children)) {
      throw new HttpError(400, `${path}.children must be an array`, 'VALIDATION_ERROR');
    }
    children = rawNode.children.map((child, index) =>
      normalizeBulkPageNode(child, `${path}.children[${index}]`)
    );
  }

  return {
    title,
    ...(parentId !== undefined ? { parent_id: parentId } : {}),
    ...(icon !== undefined ? { icon } : {}),
    ...(isTemplate !== undefined ? { is_template: isTemplate } : {}),
    ...(position !== undefined ? { position } : {}),
    ...(blocks !== undefined ? { blocks } : {}),
    ...(children !== undefined ? { children } : {}),
  };
}

/**
 * Validates and normalizes a bulk-page request payload ({ pages: [...] } or [...]).
 */
export function normalizeBulkPagesPayload(raw: unknown): BulkPageInput[] {
  const items = Array.isArray(raw)
    ? raw
    : isPlainObject(raw) && raw.pages !== undefined
      ? raw.pages
      : null;

  if (!Array.isArray(items) || items.length === 0) {
    throw new HttpError(
      400,
      'Request body must be a non-empty array or an object with a non-empty "pages" array',
      'VALIDATION_ERROR'
    );
  }

  return items.map((item, index) => normalizeBulkPageNode(item, `pages[${index}]`));
}
