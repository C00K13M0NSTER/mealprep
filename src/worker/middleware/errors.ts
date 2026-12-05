import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import type { ApiErrorBody } from '../../shared/types';

/** Error with a German message that is safe to show to the user. */
export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    message: string,
    readonly code?: string,
    readonly details?: Record<string, string>,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Eintrag') => new HttpError(404, `${what} wurde nicht gefunden.`, 'not_found');
export const badRequest = (message: string, details?: Record<string, string>) =>
  new HttpError(400, message, 'bad_request', details);

/** Validates unknown input with a Zod schema and throws a user-facing 400 on failure. */
export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const details: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const path = issue.path.join('.') || '_';
    if (!details[path]) details[path] = issue.message;
  }
  const first = result.error.issues[0];
  const germanish = first && /[äöüß]|Bitte|muss|ungültig/i.test(first.message);
  throw badRequest(germanish && first ? first.message : 'Die Eingabe ist ungültig. Bitte prüfe die markierten Felder.', details);
}

export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest('Die Anfrage konnte nicht gelesen werden.');
  }
  return parseWith(schema, body);
}

/** Central error handler: German message for the user, technical detail (without personal data) in the log. */
export function handleError(err: unknown, c: Context): Response {
  if (err instanceof HttpError) {
    const body: ApiErrorBody = { error: err.message, code: err.code, details: err.details };
    return c.json(body, err.status);
  }
  if (err instanceof HTTPException) {
    return c.json<ApiErrorBody>({ error: 'Die Anfrage konnte nicht verarbeitet werden.' }, err.status);
  }
  const name = err instanceof Error ? err.name : 'Unknown';
  const message = err instanceof Error ? err.message : String(err);
  console.error(JSON.stringify({ level: 'error', path: new URL(c.req.url).pathname, method: c.req.method, name, message }));
  return c.json<ApiErrorBody>(
    { error: 'Da ist etwas schiefgelaufen. Bitte versuche es gleich noch einmal.', code: 'internal' },
    500,
  );
}
