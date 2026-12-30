let memorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data: T; error?: string }> {
  const { timeoutMs, ...fetchOpts } = options;
  const headers = new Headers(fetchOpts.headers);
  if (fetchOpts.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller && timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let res: Response;
  try {
    res = await fetch(path, { ...fetchOpts, headers, signal: controller?.signal ?? fetchOpts.signal });
  } catch (err) {
    if (timer) clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 408 : 0,
      data: {} as T,
      error: isAbort
        ? 'انتهت مهلة الاتصال بالخادم — يرجى المحاولة مجدداً.'
        : 'تعذر الاتصال بالخادم — تحقق من الإنترنت وحاول مجدداً.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  const errMsg =
    payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string'
      ? (payload as { error: string }).error
      : undefined;

  return {
    ok: res.ok,
    status: res.status,
    data: (payload ?? {}) as T,
    error: errMsg,
  };
}
