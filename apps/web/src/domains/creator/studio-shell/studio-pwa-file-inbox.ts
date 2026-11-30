import { getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import {
  installPwaLaunchQueueConsumer,
  type PwaLaunchFileEntry,
  type PwaLaunchQueueWindowLike,
} from "@/shared/lib/pwa-file-launch-queue";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import type { StudioPwaImportScope } from "./studio-pwa-import-handoff";
import { isStudioRoutePathname } from "../studio-workspace-route";

const MAX_PENDING_FILES = 8;
const FILE_REVIEW_TTL_MS = 5 * 60 * 1000;
type StudioPwaInboxReceipt = Readonly<{
  id: number;
  fileName: string;
  scope: StudioPwaImportScope;
} & (
  | { kind: "review"; file: PwaLaunchFileEntry }
  | { kind: "manual" }
)>;

export type StudioPwaInboxFile = Extract<StudioPwaInboxReceipt, { kind: "review" }>;
const NO_FILES: readonly StudioPwaInboxReceipt[] = [];

let pendingFiles = NO_FILES;
let listening = false;
let nextFileId = 0;
let editorReturn: { id: string; signal: AbortSignal } | null = null;
let expirationTimer: ReturnType<typeof setTimeout> | undefined;
const subscribers = new Set<() => void>();

export function getStudioPwaInboxFiles(): readonly StudioPwaInboxReceipt[] {
  return pendingFiles;
}

export function getEmptyStudioPwaInbox(): readonly StudioPwaInboxReceipt[] {
  return NO_FILES;
}

export function subscribeStudioPwaInbox(subscriber: () => void): () => void {
  subscribers.add(subscriber);
  return () => { subscribers.delete(subscriber); };
}

function replacePendingFiles(next: readonly StudioPwaInboxReceipt[]): void {
  if (expirationTimer !== undefined) clearTimeout(expirationTimer);
  pendingFiles = next;
  const first = next[0];
  expirationTimer = first === undefined
    ? undefined
    : setTimeout(() => {
      const now = Date.now();
      replacePendingFiles(pendingFiles.filter((entry) => entry.scope.expiresAt > now));
    }, Math.max(0, first.scope.expiresAt - Date.now()));
  for (const subscriber of subscribers) subscriber();
}

export function removeStudioPwaInboxFile(entry: StudioPwaInboxReceipt): boolean {
  if (!pendingFiles.includes(entry)) return false;
  replacePendingFiles(pendingFiles.filter((candidate) => candidate !== entry));
  return true;
}

export function isStudioPwaImportExtension(extension: string): boolean {
  return extension === ".toonstudio" || extension === ".psd" || extension === ".ora";
}

/** 주소와 계정 정보는 히스토리 상태에 넣지 않고, 현재 문서에서만 한 번 돌아간다. */
export function startStudioPwaEditorReturn(signal: AbortSignal): { readonly studioPwaReturn: string } | undefined {
  if (signal.aborted) return undefined;
  try {
    const id = createSecureRandomUuid("Studio 복귀 ID를 만들 수 없습니다.");
    editorReturn = { id, signal };
    return { studioPwaReturn: id };
  } catch {
    return undefined;
  }
}

export function hasStudioPwaEditorReturn(state: unknown): boolean {
  return editorReturn !== null && !editorReturn.signal.aborted
    && typeof state === "object" && state !== null && Reflect.get(state, "studioPwaReturn") === editorReturn.id;
}

export function consumeStudioPwaEditorReturn(state: unknown): boolean {
  if (!hasStudioPwaEditorReturn(state)) return false;
  editorReturn = null;
  return true;
}

/** 브라우저 문서 전체에서 한 번만 수신하고 계정 전환 시 이전 요청을 폐기한다. */
export function startStudioPwaFileInbox(): void {
  if (listening || typeof window === "undefined") return;
  const targetWindow: PwaLaunchQueueWindowLike = window;
  if (typeof targetWindow.launchQueue?.setConsumer !== "function") return;
  listening = true;
  // 공개 화면에서 Studio로 이동하면 문서가 새로 열리므로 수신 파일명만 기록한다.
  const retainHandles = isStudioRoutePathname(window.location.pathname);
  let authUserId = getAuthUserId();
  let owner = new AbortController();

  installPwaLaunchQueueConsumer((files) => {
    const currentActor = getAuthUserId();
    if (currentActor !== authUserId) return;
    const now = Date.now();
    const next = pendingFiles.filter((entry) => entry.scope.expiresAt > now);
    const seenHandles = new Set(next.flatMap((entry) => entry.kind === "review" ? [entry.file.handle] : []));
    const scope = { authUserId, signal: owner.signal, expiresAt: now + FILE_REVIEW_TTL_MS };
    for (const file of files) {
      if (next.length >= MAX_PENDING_FILES) break;
      if (seenHandles.has(file.handle)) continue;
      seenHandles.add(file.handle);
      nextFileId += 1;
      const metadata = { id: nextFileId, fileName: file.fileName, scope };
      next.push(retainHandles ? { ...metadata, kind: "review", file } : { ...metadata, kind: "manual" });
    }
    replacePendingFiles(next);
  }, { targetWindow });

  listeners.add((session) => {
    const nextActor = session?.user.id ?? null;
    if (nextActor === authUserId) return;
    owner.abort();
    editorReturn = null;
    authUserId = nextActor;
    owner = new AbortController();
    // 빈 목록도 새 스냅샷으로 내보내 검토 중인 파일을 즉시 숨긴다.
    replacePendingFiles([]);
  });
}
