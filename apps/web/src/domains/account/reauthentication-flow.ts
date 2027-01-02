/**
 * 재인증(step-up) 복귀 흐름의 순수 헬퍼.
 * 제공자 리다이렉트로 화면을 떠났다 돌아와도 원래 동작(탈퇴·연동 해제)을
 * 이어서 실행할 수 있게, 대기 동작을 sessionStorage에 한 번만 남긴다.
 */

export type ReauthProviderId = "google" | "apple" | "kakao" | "naver" | "github";

export type PendingReauthAction =
  | { readonly kind: "delete-account" }
  | { readonly kind: "unlink-provider"; readonly provider: ReauthProviderId };

export const PENDING_REAUTH_ACTION_STORAGE_KEY =
  "toonstudio:pending-reauth-action";

const PROVIDER_IDS: readonly string[] = [
  "google",
  "apple",
  "kakao",
  "naver",
  "github",
];

export function savePendingReauthAction(
  action: PendingReauthAction,
  storage: Pick<Storage, "setItem"> | null | undefined =
    typeof window === "undefined" ? null : window.sessionStorage,
): void {
  try {
    storage?.setItem(PENDING_REAUTH_ACTION_STORAGE_KEY, JSON.stringify(action));
  } catch {
    // 저장에 실패해도 재인증 자체는 진행하고, 복귀 뒤 수동 재시도를 안내한다.
  }
}

export function peekPendingReauthAction(
  storage: Pick<Storage, "getItem"> | null | undefined =
    typeof window === "undefined" ? null : window.sessionStorage,
): PendingReauthAction | null {
  try {
    const raw = storage?.getItem(PENDING_REAUTH_ACTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.kind === "delete-account") return { kind: "delete-account" };
    if (
      parsed.kind === "unlink-provider"
      && typeof parsed.provider === "string"
      && PROVIDER_IDS.includes(parsed.provider)
    ) {
      return {
        kind: "unlink-provider",
        provider: parsed.provider as ReauthProviderId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function consumePendingReauthAction(
  storage: Pick<Storage, "getItem" | "removeItem"> | null | undefined =
    typeof window === "undefined" ? null : window.sessionStorage,
): PendingReauthAction | null {
  try {
    const raw = storage?.getItem(PENDING_REAUTH_ACTION_STORAGE_KEY);
    storage?.removeItem(PENDING_REAUTH_ACTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.kind === "delete-account") return { kind: "delete-account" };
    if (
      parsed.kind === "unlink-provider"
      && typeof parsed.provider === "string"
      && PROVIDER_IDS.includes(parsed.provider)
    ) {
      return {
        kind: "unlink-provider",
        provider: parsed.provider as ReauthProviderId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export interface ReauthReturnMarker {
  readonly reauthenticated: boolean;
  readonly reauthError: string | null;
}

export function parseReauthReturnMarker(
  search: string,
): ReauthReturnMarker {
  const params = new URLSearchParams(search);
  const error = params.get("reauthError");
  return {
    reauthenticated: params.get("reauthenticated") === "1",
    reauthError: error && /^[A-Za-z0-9._-]{1,80}$/u.test(error) ? error : null,
  };
}

/** 재인증 표식만 주소에서 지우고 나머지 쿼리·해시는 유지한다. */
export function stripReauthReturnMarker(url: string): string {
  const parsed = new URL(url, "https://toonstudio.local");
  parsed.searchParams.delete("reauthenticated");
  parsed.searchParams.delete("reauthError");
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function reauthErrorMessage(errorCode: string | null): string | null {
  switch (errorCode) {
    case null:
      return null;
    case "identity_mismatch":
      return "연결된 계정과 다른 계정으로 인증했어요. 연결된 계정으로 다시 시도해 주세요.";
    case "access_denied":
      return "제공자 인증이 취소됐어요. 다시 시도해 주세요.";
    case "bad_state":
      return "인증 요청이 만료됐어요. 처음부터 다시 시도해 주세요.";
    default:
      return "본인 확인을 마치지 못했어요. 다시 시도해 주세요.";
  }
}

/** 서버 오류 본문의 error·message 중 먼저 있는 안내 문구를 읽는다. */
export function responseErrorMessage(
  payload: unknown,
  fallback: string,
): string {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return fallback;
  }
  const record = payload as { error?: unknown; message?: unknown };
  for (const value of [record.error, record.message]) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return fallback;
}

export function isReauthenticationRequiredPayload(payload: unknown): boolean {
  return typeof payload === "object"
    && payload !== null
    && !Array.isArray(payload)
    && (payload as { code?: unknown }).code === "reauthentication_required";
}

export function isReauthenticationRequiredError(error: unknown): boolean {
  return typeof error === "object"
    && error !== null
    && (error as { code?: unknown }).code === "reauthentication_required";
}
