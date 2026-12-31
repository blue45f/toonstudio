// Zero-dependency native fetch HTTP client for admin-web (replaces `ky` without cross-app imports).

export type SearchParamsOption =
  | URLSearchParams
  | Record<string, string | number | boolean | readonly (string | number | boolean)[] | null | undefined>;

export interface HttpHooks {
  beforeRequest?: readonly ((args: { request: Request; options: NormalizedHttpOptions }) => Request | Response | void | Promise<Request | Response | void>)[];
  afterResponse?: readonly ((args: { request: Request; response: Response; options: NormalizedHttpOptions }) => Response | void | Promise<Response | void>)[];
}

export interface HttpClientOptions extends Omit<RequestInit, "body" | "headers"> {
  baseUrl?: string;
  headers?: HeadersInit;
  body?: BodyInit | null;
  json?: unknown;
  searchParams?: SearchParamsOption;
  timeout?: number | false;
  totalTimeout?: number | false;
  retry?: 0;
  throwHttpErrors?: boolean;
  context?: Record<string, unknown>;
  hooks?: HttpHooks;
}

export interface NormalizedHttpOptions extends Omit<HttpClientOptions, "context"> {
  context: Record<string, unknown>;
}

export interface HttpResponse<T = unknown> extends Response {
  json<J = T>(): Promise<J>;
}

export interface HttpResponsePromise<T = unknown> extends Promise<HttpResponse<T>> {
  json<J = T>(): Promise<J>;
  text(): Promise<string>;
}

export class HTTPError extends Error {
  readonly response: Response;
  readonly request: Request;
  readonly options: NormalizedHttpOptions;
  data: unknown;

  constructor(response: Response, request: Request, options: NormalizedHttpOptions, data?: unknown) {
    const statusText = response.statusText ? ` ${response.statusText}` : "";
    super(`Request failed with status code ${response.status}${statusText}: ${request.method} ${request.url}`);
    this.name = "HTTPError";
    this.response = response;
    this.request = request;
    this.options = options;
    this.data = data;
  }
}

export class TimeoutError extends Error {
  readonly request: Request;

  constructor(request: Request) {
    super(`Request timed out: ${request.method} ${request.url}`);
    this.name = "TimeoutError";
    this.request = request;
  }
}

function resolveUrl(input: string | URL | Request, baseUrl?: string, searchParams?: SearchParamsOption): string {
  const raw = input instanceof Request ? input.url : input instanceof URL ? input.toString() : input;
  const url = /^https?:\/\//iu.test(raw) ? new URL(raw) : new URL(raw, baseUrl ?? "http://localhost");
  if (searchParams) {
    if (searchParams instanceof URLSearchParams) {
      searchParams.forEach((value, key) => url.searchParams.append(key, value));
    } else {
      for (const [key, value] of Object.entries(searchParams)) {
        if (value === undefined || value === null) continue;
        if (Array.isArray(value)) {
          for (const item of value) url.searchParams.append(key, String(item));
        } else {
          url.searchParams.set(key, String(value));
        }
      }
    }
  }
  return url.toString();
}

function mergeHeaders(base?: HeadersInit, override?: HeadersInit): Headers {
  const merged = new Headers(base);
  if (override) new Headers(override).forEach((value, key) => merged.set(key, value));
  return merged;
}

function combineSignals(signals: readonly (AbortSignal | null | undefined)[]): { signal: AbortSignal; cleanup: () => void } {
  const active = signals.filter((signal): signal is AbortSignal => signal != null);
  // Native dependent signals retain cancellation while the fetch owns the signal, without
  // leaving strong listeners on a caller signal shared by multiple requests.
  if (typeof AbortSignal.any === "function") {
    return { signal: AbortSignal.any(active), cleanup: () => {} };
  }
  const controller = new AbortController();
  const listeners: { target: AbortSignal; handler: () => void }[] = [];
  const cleanup = () => {
    for (const { target, handler } of listeners) target.removeEventListener("abort", handler);
    listeners.length = 0;
  };
  for (const target of active) {
    if (target.aborted) {
      cleanup();
      controller.abort(target.reason);
      return { signal: controller.signal, cleanup };
    }
    const handler = () => {
      controller.abort(target.reason);
      cleanup();
    };
    target.addEventListener("abort", handler, { once: true });
    listeners.push({ target, handler });
  }
  return { signal: controller.signal, cleanup };
}

function raceWithSignal<T>(start: () => Promise<T>, signal: AbortSignal, onAbort?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abortHandler = () => {
      onAbort?.();
      reject(signal.reason);
    };
    // Hooks may yield long enough for the caller's cleanup to abort first.
    // Starting fetch/reading the body before this check could orphan its rejection.
    if (signal.aborted) {
      abortHandler();
      return;
    }
    signal.addEventListener("abort", abortHandler, { once: true });
    const cleanup = () => signal.removeEventListener("abort", abortHandler);
    try {
      start().then(
        (value) => { cleanup(); resolve(value); },
        (error) => { cleanup(); reject(error); },
      );
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

interface AdminAttemptHandle {
  response: Response;
  signal: AbortSignal;
  release: () => void;
  releaseHeaders: () => void;
}

async function executeAdminRequest(
  defaults: HttpClientOptions,
  input: string | URL | Request,
  callOptions: HttpClientOptions,
): Promise<AdminAttemptHandle> {
  const options: NormalizedHttpOptions = {
    ...defaults,
    ...callOptions,
    headers: mergeHeaders(defaults.headers, callOptions.headers),
    context: { ...(defaults.context ?? {}), ...(callOptions.context ?? {}) },
    hooks: {
      beforeRequest: [...(defaults.hooks?.beforeRequest ?? []), ...(callOptions.hooks?.beforeRequest ?? [])],
      afterResponse: [...(defaults.hooks?.afterResponse ?? []), ...(callOptions.hooks?.afterResponse ?? [])],
    },
  };
  const method = (options.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const callerSignal = options.signal === undefined && input instanceof Request ? input.signal : options.signal;
  const url = resolveUrl(input, options.baseUrl, options.searchParams);
  const headers = mergeHeaders(input instanceof Request ? input.headers : undefined, options.headers);
  let body: BodyInit | null | undefined = options.body;
  if (options.json !== undefined) {
    body = JSON.stringify(options.json);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  const timeoutCandidates = [options.timeout, options.totalTimeout].filter(
    (v): v is number => typeof v === "number" && v > 0,
  );
  const effectiveTimeout = timeoutCandidates.length > 0 ? Math.min(...timeoutCandidates) : null;
  const timeoutAc = effectiveTimeout !== null ? new AbortController() : null;
  const combined = combineSignals([callerSignal, timeoutAc?.signal]);
  let request = new Request(url, {
    method,
    headers,
    cache: options.cache,
    credentials: options.credentials,
    mode: options.mode,
    redirect: options.redirect,
    referrer: options.referrer,
    referrerPolicy: options.referrerPolicy,
    integrity: options.integrity,
    keepalive: options.keepalive,
    ...(method !== "GET" && method !== "HEAD" && body !== undefined ? { body } : {}),
    signal: combined.signal,
  });
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  const clearTimer = () => {
    if (timer !== null) { globalThis.clearTimeout(timer); timer = null; }
  };
  const release = () => { clearTimer(); combined.cleanup(); };
  if (timeoutAc && effectiveTimeout !== null) {
    timer = globalThis.setTimeout(() => timeoutAc.abort(new TimeoutError(request)), effectiveTimeout);
  }
  try {
    let shortCircuit: Response | undefined;
    for (const hook of options.hooks?.beforeRequest ?? []) {
      const result = await hook({ request, options });
      if (result instanceof Request) request = result;
      else if (result instanceof Response) { shortCircuit = result; break; }
    }
    let response = shortCircuit ?? await raceWithSignal(() => globalThis.fetch(request), combined.signal);
    for (const hook of options.hooks?.afterResponse ?? []) {
      const next = await hook({ request, response, options });
      if (next instanceof Response) response = next;
    }
    if (response.ok || options.throwHttpErrors === false) {
      return {
        response, signal: combined.signal, release,
        releaseHeaders: () => {
          clearTimer();
          // A raw response may still be streaming after header receipt.
          if (!callerSignal || !response.body) combined.cleanup();
        },
      };
    }
    let data: unknown;
    try {
      const clone = typeof response.clone === "function" ? response.clone() : null;
      if (clone) {
        const text = await raceWithSignal(() => clone.text(), combined.signal, () => { void clone.body?.cancel().catch(() => {}); });
        data = text ? JSON.parse(text) : undefined;
      }
    } catch {
      data = undefined;
    }
    throw new HTTPError(response, request, options, data);
  } catch (error) {
    release();
    throw error;
  }
}

export function createHttpClient(defaults: HttpClientOptions = {}) {
  const send = (input: string | URL | Request, options: HttpClientOptions = {}): HttpResponsePromise => {
    const handlePromise = executeAdminRequest(defaults, input, options);
    let bodyClaimed = false;
    const rawPromise = handlePromise.then((handle) => {
      queueMicrotask(() => { if (!bodyClaimed) handle.releaseHeaders(); });
      return handle.response as HttpResponse;
    });
    const readBody = <T>(reader: (response: Response) => Promise<T>): Promise<T> => {
      bodyClaimed = true;
      rawPromise.catch(() => {});
      return handlePromise.then(async (handle) => {
        try {
          return await raceWithSignal(() => reader(handle.response), handle.signal, () => {
            void handle.response.body?.cancel().catch(() => {});
          });
        } finally {
          handle.release();
        }
      });
    };
    return Object.assign(rawPromise, {
      json: <T = unknown>() => readBody<T>((response) => response.json() as Promise<T>),
      text: () => readBody((response) => response.text()),
    });
  };
  return Object.assign(send, {
    get: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "GET" }),
    post: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "POST" }),
    put: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "PUT" }),
    patch: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "PATCH" }),
    delete: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "DELETE" }),
  });
}
