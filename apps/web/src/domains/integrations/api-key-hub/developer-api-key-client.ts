import {
  DEVELOPER_API_BETA_SCOPES,
  type DeveloperApiScope,
} from "@toonstudio/contracts/developer-api";

import { api } from "@/platform/api";

/** 개발자 API 베타 상태. 운영자 활성화 전에는 발급이 막혀 있다. */
export interface DeveloperApiStatus {
  readonly enabled: boolean;
  readonly beta: true;
  readonly issuableScopes: readonly DeveloperApiScope[];
  readonly limits: { readonly perMinute: number; readonly perDay: number };
}

export interface DeveloperApiKeySummary {
  readonly id: string;
  readonly name: string;
  readonly displayPrefix: string;
  readonly scopes: readonly DeveloperApiScope[];
  readonly status: string;
  readonly expiresAt: string | null;
  readonly lastUsedAt: string | null;
  readonly revokedAt: string | null;
  readonly createdAt: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseScopes(value: unknown): readonly DeveloperApiScope[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (scope): scope is DeveloperApiScope =>
      typeof scope === "string"
      && (DEVELOPER_API_BETA_SCOPES as readonly string[]).includes(scope),
  );
}

function parseKey(value: unknown): DeveloperApiKeySummary | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== "string"
    || typeof value.name !== "string"
    || typeof value.displayPrefix !== "string"
    || typeof value.status !== "string"
  ) {
    return null;
  }
  const text = (entry: unknown) => (typeof entry === "string" ? entry : null);
  return {
    id: value.id,
    name: value.name,
    displayPrefix: value.displayPrefix,
    scopes: parseScopes(value.scopes),
    status: value.status,
    expiresAt: text(value.expiresAt),
    lastUsedAt: text(value.lastUsedAt),
    revokedAt: text(value.revokedAt),
    createdAt: text(value.createdAt),
  };
}

export async function fetchDeveloperApiStatus(): Promise<DeveloperApiStatus> {
  const body = await api.get<unknown>("/developer/status");
  if (!isRecord(body) || typeof body.enabled !== "boolean" || !isRecord(body.limits)) {
    throw new Error("개발자 API 상태를 확인하지 못했어요.");
  }
  return {
    enabled: body.enabled,
    beta: true,
    issuableScopes: parseScopes(body.issuableScopes),
    limits: {
      perMinute: typeof body.limits.perMinute === "number" ? body.limits.perMinute : 0,
      perDay: typeof body.limits.perDay === "number" ? body.limits.perDay : 0,
    },
  };
}

export async function fetchDeveloperApiKeys(): Promise<readonly DeveloperApiKeySummary[]> {
  const body = await api.get<unknown>("/developer/keys");
  if (!isRecord(body) || !Array.isArray(body.items)) {
    throw new Error("개발자 API 키 목록을 확인하지 못했어요.");
  }
  return body.items.flatMap((entry) => {
    const parsed = parseKey(entry);
    return parsed ? [parsed] : [];
  });
}

export async function issueDeveloperApiKey(input: {
  readonly name: string;
  readonly scopes: readonly DeveloperApiScope[];
  readonly expiresInDays: number;
}): Promise<{ readonly key: DeveloperApiKeySummary; readonly apiKey: string }> {
  const body = await api.post<unknown>("/developer/keys", {
    name: input.name,
    scopes: [...input.scopes],
    expiresInDays: input.expiresInDays,
  });
  const key = parseKey(body);
  if (!key || !isRecord(body) || typeof body.apiKey !== "string") {
    throw new Error("발급된 키를 확인하지 못했어요.");
  }
  return { key, apiKey: body.apiKey };
}

export async function revokeDeveloperApiKey(keyId: string): Promise<DeveloperApiKeySummary> {
  const body = await api.delete<unknown>(`/developer/keys/${encodeURIComponent(keyId)}`);
  const key = parseKey(body);
  if (!key) throw new Error("폐기 결과를 확인하지 못했어요.");
  return key;
}
