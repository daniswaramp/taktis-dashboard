import { HttpError } from './types';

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
