// Zero-dependency native fetch HTTP client replacing `ky` with identical timeout, retry, hook, and error contracts.

export type SearchParamsOption =
  | URLSearchParams
  | Record<string, string | number | boolean | readonly (string | number | boolean)[] | null | undefined>;

export interface HttpRetryOptions {
  limit?: number;
  methods?: readonly string[];
  statusCodes?: readonly number[];
  afterStatusCodes?: readonly number[];
  maxRetryAfter?: number;
  backoffLimit?: number;
  jitter?: boolean;
  retryOnTimeout?: boolean;
  delay?: (attemptCount: number) => number;
  shouldRetry?: (state: { error: Error; retryCount: number }) => boolean | void | Promise<boolean | void>;
}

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
  retry?: number | HttpRetryOptions;
  throwHttpErrors?: boolean;
  parseJson?: (text: string, context: { request: Request; response: Response }) => unknown;
  context?: Record<string, unknown>;
  hooks?: HttpHooks;
  fetch?: typeof globalThis.fetch;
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
  blob(): Promise<Blob>;
  arrayBuffer(): Promise<ArrayBuffer>;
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

export function isHTTPError(error: unknown): error is HTTPError {
  return error instanceof HTTPError;
}

const DEFAULT_RETRY_METHODS = ["get", "put", "head", "delete", "options", "trace"];
const DEFAULT_RETRY_STATUS_CODES = [408, 413, 429, 500, 502, 503, 504];
const DEFAULT_AFTER_STATUS_CODES = [413, 429, 503];
const DEFAULT_MAX_RETRY_AFTER_MS = 60_000;
const MAX_TIMEOUT_MS = 2_147_483_647;
const RESET_EPOCH_SECONDS_FLOOR = 1_000_000_000;

function resolveUrl(input: string | URL | Request, baseUrl?: string, searchParams?: SearchParamsOption): string {
  const raw = input instanceof Request ? input.url : input instanceof URL ? input.toString() : input;
  const isAbsolute = /^https?:\/\//iu.test(raw);
  const url = isAbsolute ? new URL(raw) : new URL(raw, baseUrl ?? "http://localhost");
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

function parseRetryTimingMs(value: string, allowEpoch: boolean): number | null {
  const trimmed = value.trim();
  if (/^\d+$/u.test(trimmed)) {
    const seconds = Number(trimmed);
    const ms = allowEpoch && seconds >= RESET_EPOCH_SECONDS_FLOOR ? seconds * 1_000 - Date.now() : seconds * 1_000;
    return Math.max(0, ms);
  }
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

function retryAfterMs(headers: Headers): number | null {
  const header = headers.get("retry-after") ?? headers.get("x-ratelimit-retry-after");
  if (header !== null) return parseRetryTimingMs(header, false);
  const reset = headers.get("ratelimit-reset") ?? headers.get("x-ratelimit-reset") ?? headers.get("x-rate-limit-reset");
  return reset === null ? null : parseRetryTimingMs(reset, true);
}

function normalizeRetry(retry: number | HttpRetryOptions | undefined): Required<Pick<HttpRetryOptions, "limit" | "methods" | "statusCodes" | "afterStatusCodes" | "maxRetryAfter" | "backoffLimit" | "jitter" | "retryOnTimeout">> & Pick<HttpRetryOptions, "delay" | "shouldRetry"> {
  if (retry === undefined || typeof retry === "number") {
    return {
      limit: retry ?? 0,
      methods: DEFAULT_RETRY_METHODS,
      statusCodes: DEFAULT_RETRY_STATUS_CODES,
      afterStatusCodes: DEFAULT_AFTER_STATUS_CODES,
      maxRetryAfter: DEFAULT_MAX_RETRY_AFTER_MS,
      backoffLimit: Number.POSITIVE_INFINITY,
      jitter: false,
      retryOnTimeout: false,
    };
  }
  return {
    limit: retry.limit ?? 2,
    methods: (retry.methods ?? DEFAULT_RETRY_METHODS).map((m) => m.toLowerCase()),
    statusCodes: retry.statusCodes ?? DEFAULT_RETRY_STATUS_CODES,
    afterStatusCodes: retry.afterStatusCodes ?? DEFAULT_AFTER_STATUS_CODES,
    maxRetryAfter: Math.min(Math.max(0, retry.maxRetryAfter ?? DEFAULT_MAX_RETRY_AFTER_MS), MAX_TIMEOUT_MS),
    backoffLimit: retry.backoffLimit ?? Number.POSITIVE_INFINITY,
    jitter: retry.jitter ?? false,
    retryOnTimeout: retry.retryOnTimeout ?? false,
    delay: retry.delay,
    shouldRetry: retry.shouldRetry,
  };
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

function isAbortLike(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal, onAbort?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abortHandler = () => {
      onAbort?.();
      reject(signal.reason);
    };
    // fetch와 본문 읽기는 이미 시작됐다. 먼저 취소된 경우에도 해당 작업의 실패까지 처리한다.
    promise.then(
      (value) => { signal.removeEventListener("abort", abortHandler); resolve(value); },
      (error) => { signal.removeEventListener("abort", abortHandler); reject(error); },
    );
    if (signal.aborted) abortHandler();
    else signal.addEventListener("abort", abortHandler, { once: true });
  });
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return signal.aborted ? Promise.reject(signal.reason) : Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return void reject(signal.reason);
    const timer = globalThis.setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
    const onAbort = () => { globalThis.clearTimeout(timer); reject(signal.reason); };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function mergeHeaders(base?: HeadersInit, override?: HeadersInit): Headers {
  const merged = new Headers(base);
  if (override) new Headers(override).forEach((value, key) => merged.set(key, value));
  return merged;
}

interface AttemptHandle {
  response: Response;
  request: Request;
  options: NormalizedHttpOptions;
  signal: AbortSignal;
  release: () => void;
  releaseHeaders: () => void;
}

async function executeRequest(
  defaults: HttpClientOptions,
  input: string | URL | Request,
  callOptions: HttpClientOptions,
): Promise<AttemptHandle> {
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
  const retry = normalizeRetry(options.retry);
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const url = resolveUrl(input, options.baseUrl, options.searchParams);
  const headers = mergeHeaders(input instanceof Request ? input.headers : undefined, options.headers);
  let body: BodyInit | null | undefined = options.body;
  if (options.json !== undefined) {
    body = JSON.stringify(options.json);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  const isReplayableBody = !(typeof ReadableStream !== "undefined" && body instanceof ReadableStream);
  const hasTotal = typeof options.totalTimeout === "number" && options.totalTimeout > 0;
  const totalDeadlineMs = hasTotal ? Date.now() + (options.totalTimeout as number) : Number.POSITIVE_INFINITY;
  const totalAc = hasTotal ? new AbortController() : null;
  let totalTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  const clearTotal = () => { if (totalTimer !== null) { globalThis.clearTimeout(totalTimer); totalTimer = null; } };

  let lastRequest: Request | null = null;
  if (totalAc) {
    totalTimer = globalThis.setTimeout(
      () => totalAc.abort(new TimeoutError(lastRequest ?? new Request(url, { method, headers }))),
      options.totalTimeout as number,
    );
  }
  const outer = combineSignals([callerSignal, totalAc?.signal]);
  const releaseOuter = () => { clearTotal(); outer.cleanup(); };

  try {
    for (let attempt = 1; ; attempt += 1) {
      const remaining = hasTotal ? totalDeadlineMs - Date.now() : Number.POSITIVE_INFINITY;
      const attemptTimeout = typeof options.timeout === "number" && options.timeout > 0
        ? Math.min(options.timeout, remaining)
        : hasTotal ? remaining : false;
      const attemptAc = typeof attemptTimeout === "number" ? new AbortController() : null;
      const combined = combineSignals([outer.signal, attemptAc?.signal]);
      const requestInit: RequestInit = {
        method,
        headers: new Headers(headers),
        cache: options.cache,
        credentials: options.credentials,
        mode: options.mode,
        redirect: options.redirect,
        referrer: options.referrer,
        referrerPolicy: options.referrerPolicy,
        integrity: options.integrity,
        keepalive: options.keepalive,
        ...(method !== "GET" && method !== "HEAD" && body !== undefined
          ? { body, ...(!isReplayableBody ? { duplex: "half" } : {}) }
          : {}),
        signal: combined.signal,
      } as RequestInit;
      let request = new Request(url, requestInit);
      lastRequest = request;
      let attemptTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
      const clearAttempt = () => { if (attemptTimer !== null) { globalThis.clearTimeout(attemptTimer); attemptTimer = null; } };
      if (attemptAc && typeof attemptTimeout === "number") {
        attemptTimer = globalThis.setTimeout(() => attemptAc.abort(new TimeoutError(request)), Math.max(0, attemptTimeout));
      }
      const releaseAttempt = () => { clearAttempt(); combined.cleanup(); };

      try {
        let shortCircuit: Response | undefined;
        for (const hook of options.hooks?.beforeRequest ?? []) {
          const result = await hook({ request, options });
          if (result instanceof Request) request = result;
          else if (result instanceof Response) { shortCircuit = result; break; }
        }
        lastRequest = request;
        let response = shortCircuit ?? await raceWithSignal(fetchImpl(request), combined.signal);
        for (const hook of options.hooks?.afterResponse ?? []) {
          const next = await hook({ request, response, options });
          if (next instanceof Response) response = next;
        }
        if (response.ok || options.throwHttpErrors === false) {
          return {
            response, request, options, signal: combined.signal,
            release: () => { releaseAttempt(); releaseOuter(); },
            releaseHeaders: () => {
              clearAttempt(); clearTotal();
              // Raw consumers own the returned stream. Only the header timers stop;
              // the caller's abort still reaches a long download. Native any() needs
              // no explicit listener teardown; older runtimes clean on caller abort.
              if (!callerSignal || !response.body) { combined.cleanup(); outer.cleanup(); }
            },
          };
        }
        let errorData: unknown;
        try {
          const clone = typeof response.clone === "function" ? response.clone() : null;
          if (clone) {
            const text = await raceWithSignal(clone.text(), combined.signal, () => { void clone.body?.cancel().catch(() => {}); });
            errorData = text ? JSON.parse(text) : undefined;
          }
        } catch {
          errorData = undefined;
        }
        const error = new HTTPError(response, request, options, errorData);
        const canRetry = isReplayableBody && attempt <= retry.limit && retry.methods.includes(method.toLowerCase()) && retry.statusCodes.includes(response.status);
        if (!canRetry) throw error;
        const custom = await retry.shouldRetry?.({ error, retryCount: attempt });
        if (custom === false) throw error;
        const parsedAfter = retry.afterStatusCodes.includes(response.status) ? retryAfterMs(response.headers) : null;
        const finalWait = retry.delay
          ? retry.delay(attempt)
          : parsedAfter !== null
            ? Math.min(parsedAfter, retry.maxRetryAfter)
            : (() => {
              const base = Math.min(retry.backoffLimit, 300 * 2 ** (attempt - 1));
              return retry.jitter ? base * Math.random() : base;
            })();
        if (hasTotal && finalWait >= totalDeadlineMs - Date.now()) throw error;
        void response.body?.cancel().catch(() => {});
        releaseAttempt();
        await abortableSleep(finalWait, outer.signal);
      } catch (error) {
        releaseAttempt();
        const isTimeout = error instanceof TimeoutError || (error instanceof Error && error.name === "TimeoutError");
        const isCancelledByCaller = Boolean(callerSignal?.aborted) || (isAbortLike(error) && !isTimeout);
        const isTotalExpired = Boolean(totalAc?.signal.aborted);
        const retryableError = (error instanceof TypeError) || (isTimeout && retry.retryOnTimeout && !isTotalExpired);
        if (isCancelledByCaller || isTotalExpired || !isReplayableBody || !retryableError || attempt > retry.limit || !retry.methods.includes(method.toLowerCase())) {
          throw error;
        }
        if (error instanceof Error) {
          const custom = await retry.shouldRetry?.({ error, retryCount: attempt });
          if (custom === false) throw error;
        }
        const baseWait = retry.delay ? retry.delay(attempt) : Math.min(retry.backoffLimit, 300 * 2 ** (attempt - 1));
        const waitMs = retry.jitter && !retry.delay ? baseWait * Math.random() : baseWait;
        if (hasTotal && waitMs >= totalDeadlineMs - Date.now()) throw error;
        await abortableSleep(waitMs, outer.signal);
      }
    }
  } catch (error) {
    releaseOuter();
    throw error;
  }
}

function createResponsePromise(handlePromise: Promise<AttemptHandle>): HttpResponsePromise {
  let bodyClaimed = false;
  const rawPromise = handlePromise.then((handle) => {
    queueMicrotask(() => { if (!bodyClaimed) handle.releaseHeaders(); });
    return handle.response as HttpResponse;
  });
  const readBody = <T>(reader: (handle: AttemptHandle) => Promise<T>): Promise<T> => {
    bodyClaimed = true;
    // Prevent unhandled rejection on rawPromise when callers consume body helpers; raw callers release only their header timers on the microtask above.
    rawPromise.catch(() => {});
    return handlePromise.then(async (handle) => {
      try {
        return await raceWithSignal(reader(handle), handle.signal, () => {
          void handle.response.body?.cancel().catch(() => {});
        });
      } finally {
        handle.release();
      }
    });
  };
  return Object.assign(rawPromise, {
    json: <T = unknown>() => readBody<T>(async (handle) => {
      const text = await handle.response.text();
      return (handle.options.parseJson
        ? handle.options.parseJson(text, { request: handle.request, response: handle.response })
        : JSON.parse(text)) as T;
    }),
    text: () => readBody((handle) => handle.response.text()),
    blob: () => readBody((handle) => handle.response.blob()),
    arrayBuffer: () => readBody((handle) => handle.response.arrayBuffer()),
  });
}

export interface HttpClient {
  (input: string | URL | Request, options?: HttpClientOptions): HttpResponsePromise;
  get(input: string | URL | Request, options?: HttpClientOptions): HttpResponsePromise;
  post(input: string | URL | Request, options?: HttpClientOptions): HttpResponsePromise;
  put(input: string | URL | Request, options?: HttpClientOptions): HttpResponsePromise;
  patch(input: string | URL | Request, options?: HttpClientOptions): HttpResponsePromise;
  delete(input: string | URL | Request, options?: HttpClientOptions): HttpResponsePromise;
  head(input: string | URL | Request, options?: HttpClientOptions): HttpResponsePromise;
}

export function createHttpClient(defaults: HttpClientOptions = {}): HttpClient {
  const send = (input: string | URL | Request, options: HttpClientOptions = {}) =>
    createResponsePromise(executeRequest(defaults, input, options));
  return Object.assign(send, {
    get: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "GET" }),
    post: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "POST" }),
    put: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "PUT" }),
    patch: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "PATCH" }),
    delete: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "DELETE" }),
    head: (input: string | URL | Request, options?: HttpClientOptions) => send(input, { ...options, method: "HEAD" }),
  });
}

export const defaultHttp = createHttpClient();
