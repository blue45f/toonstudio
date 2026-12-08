/**
 * Lightweight Upstash Redis REST client for cross-instance ephemeral coordination
 * (SAML InResponseTo replay guard & session user invalidation watermarks).
 *
 * Uses zero external dependencies and fails soft to local in-memory state when
 * unconfigured or transiently unreachable, with a brief circuit-breaker backoff
 * so requests never stall on network timeouts.
 */

type Environment = Record<string, string | undefined>;
type Transport = typeof fetch;

const DEFAULT_TIMEOUT_MS = 1_200;
const CIRCUIT_OPEN_MS = 15_000;
let circuitOpenUntilMs = 0;

export function validatedUpstashRestUrl(env: Environment = process.env): string | null {
  try {
    const raw = env.UPSTASH_REDIS_REST_URL?.trim() ?? "";
    if (!raw) return null;
    const url = new URL(raw);
    return (
      url.protocol === "https:"
      && url.hostname.endsWith(".upstash.io")
      && !url.username
      && !url.password
      && !url.port
      && (url.pathname === "/" || url.pathname === "")
      && !url.search
      && !url.hash
    )
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

export function isUpstashRestConfigured(env: Environment = process.env): boolean {
  return Boolean(validatedUpstashRestUrl(env) && env.UPSTASH_REDIS_REST_TOKEN?.trim());
}

export function resetUpstashRestCircuitForTest(): void {
  circuitOpenUntilMs = 0;
}

async function runRedisCommand<T = unknown>(
  command: readonly (string | number)[],
  env: Environment = process.env,
  transport: Transport = globalThis.fetch,
): Promise<{ readonly ok: true; readonly result: T } | { readonly ok: false }> {
  const origin = validatedUpstashRestUrl(env);
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!origin || !token || typeof transport !== "function") return { ok: false };
  const now = Date.now();
  if (now < circuitOpenUntilMs) return { ok: false };

  try {
    const response = await transport(origin, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      redirect: "error",
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      circuitOpenUntilMs = Date.now() + CIRCUIT_OPEN_MS;
      return { ok: false };
    }
    const payload = (await response.json()) as { result?: T; error?: unknown };
    if (payload && "error" in payload && payload.error) {
      return { ok: false };
    }
    circuitOpenUntilMs = 0;
    return { ok: true, result: payload.result as T };
  } catch {
    circuitOpenUntilMs = Date.now() + CIRCUIT_OPEN_MS;
    return { ok: false };
  }
}

export async function upstashGet(
  key: string,
  env: Environment = process.env,
  transport?: Transport,
): Promise<{ readonly ok: true; readonly value: string | null } | { readonly ok: false }> {
  const res = await runRedisCommand<string | null>(["GET", key], env, transport);
  if (!res.ok) return { ok: false };
  return { ok: true, value: typeof res.result === "string" ? res.result : null };
}

export async function upstashSetEx(
  key: string,
  value: string,
  ttlMs: number,
  env: Environment = process.env,
  transport?: Transport,
): Promise<boolean> {
  const px = Math.max(1_000, Math.floor(ttlMs));
  const res = await runRedisCommand<string>(["SET", key, value, "PX", px], env, transport);
  return res.ok && res.result === "OK";
}

export async function upstashSetNxPx(
  key: string,
  value: string,
  ttlMs: number,
  env: Environment = process.env,
  transport?: Transport,
): Promise<boolean | null> {
  const px = Math.max(1_000, Math.floor(ttlMs));
  const res = await runRedisCommand<string | null>(["SET", key, value, "PX", px, "NX"], env, transport);
  if (!res.ok) return null;
  return res.result === "OK";
}

export async function upstashGetDel(
  key: string,
  env: Environment = process.env,
  transport?: Transport,
): Promise<{ readonly ok: true; readonly value: string | null } | { readonly ok: false }> {
  const res = await runRedisCommand<string | null>(["GETDEL", key], env, transport);
  if (!res.ok) return { ok: false };
  return { ok: true, value: typeof res.result === "string" ? res.result : null };
}

export async function upstashDel(
  key: string,
  env: Environment = process.env,
  transport?: Transport,
): Promise<boolean> {
  const res = await runRedisCommand<number>(["DEL", key], env, transport);
  return res.ok;
}
