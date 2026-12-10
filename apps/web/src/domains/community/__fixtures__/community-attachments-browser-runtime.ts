/** DEV loopback 화면의 인증·테마 초기화. 제품 화면에서는 호출하지 않는다. */
import { getAuthUserId, persistSession } from "@/domains/auth/public/session/auth-session-state";
import { useApp } from "@/shared/lib/store";
import { useI18n } from "@/shared/lib/i18n-core";
import { useTheme } from "@/shared/lib/theme";

export const actors = { a: { id: "attachment-browser-a", name: "검증 회원 A" }, b: { id: "attachment-browser-b", name: "검증 회원 B" } } as const;
const receipts: { readonly actorId: string | null; readonly postId: string }[] = [];

export async function switchActor(actor: "a" | "b"): Promise<void> {
  const response = await fetch("/__community-attachments-fixture/session", {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor }),
  });
  if (!response.ok) throw new Error("검증 계정을 전환하지 못했어요.");
  persistSession({ user: { ...actors[actor], role: "user" }, token: null });
  useApp.getState().setSessionIdentity(actors[actor].id, null);
}

export function recordCreatedPost(postId: string): void {
  receipts.push({ actorId: getAuthUserId(), postId });
}

/** 실제 인증 hook snapshot을 렌더 입력으로 써 compiler가 무인자 getter를 고정하지 않게 한다. */
export function actorIdFromSnapshot(snapshot: string): string | null {
  const value: unknown = JSON.parse(snapshot);
  if (!Array.isArray(value) || (value[0] !== null && typeof value[0] !== "string")) throw new Error("검증 계정 snapshot이 유효하지 않아요.");
  return value[0];
}

declare global {
  interface Window {
    communityAttachmentsBrowserFixture?: {
      readonly switchActor: typeof switchActor;
      readonly actorId: typeof getAuthUserId;
      readonly receipts: () => readonly { readonly actorId: string | null; readonly postId: string }[];
    };
  }
}

export async function initializeCommunityAttachmentsBrowserFixture(): Promise<void> {
  if (!import.meta.env.DEV || !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
    || location.pathname !== "/__community-attachments-browser") throw new Error("첨부 fixture는 로컬 DEV 검증에서만 실행할 수 있어요.");
  const theme = new URLSearchParams(location.search).get("theme");
  if (theme !== "light" && theme !== "dark" && theme !== "contrast") throw new Error("검증할 테마가 필요해요.");
  useI18n.getState().setLang("ko"); useTheme.getState().setPreference(theme);
  await switchActor("a");
  window.communityAttachmentsBrowserFixture = { switchActor, actorId: getAuthUserId, receipts: () => receipts.map((value) => ({ ...value })) };
}
