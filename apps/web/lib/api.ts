/**
 * Client helper for the action API. The server answers
 * `{ok:true,data}` or `{ok:false,error:{code,message,fields}}`
 * (see CONTRACTS.md); failures throw an {@link ApiError} that preserves
 * `code` and per-field `fields` so forms can highlight inputs, while
 * `message` stays exactly what the server sent for existing callers
 * that only read `e.message`.
 */
export class ApiError extends Error {
  /** Server error code, e.g. VALIDATION, CONFLICT, FORBIDDEN; NETWORK when fetch itself failed. */
  code: string;
  /** Per-field validation messages keyed by input name, when the server sent them. */
  fields?: Record<string, string>;
  /** HTTP status of the failed response, when there was one. */
  status?: number;

  constructor(code: string, message: string, fields?: Record<string, string>, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.fields = fields;
    this.status = status;
  }
}

function cleanFields(fields: unknown): Record<string, string> | undefined {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
    if (typeof value === 'string' && value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function toApiError(j: any, status?: number): ApiError {
  const error = j && typeof j === 'object' ? j.error : undefined;
  const message =
    error && typeof error.message === 'string' && error.message ? error.message : 'Request failed';
  const code = error && typeof error.code === 'string' && error.code ? error.code : 'VALIDATION';
  return new ApiError(code, message, cleanFields(error?.fields), status);
}

async function post(url: string, body: unknown): Promise<{ j: any; status: number }> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e: any) {
    throw new ApiError('NETWORK', e?.message || 'Request failed');
  }
  const j = await r.json().catch(() => ({ ok: false, error: { message: 'Request failed' } }));
  return { j, status: r.status };
}

export async function act<T = any>(action: string, input: any = {}): Promise<T> {
  const { j, status } = await post('/api/action', { action, input });
  if (!j?.ok) throw toApiError(j, status);
  return j.data as T;
}

export async function postJson<T = any>(url: string, input: any = {}): Promise<T> {
  const { j, status } = await post(url, input);
  if (!j?.ok && j?.error) throw toApiError(j, status);
  return (j?.data ?? j) as T;
}
