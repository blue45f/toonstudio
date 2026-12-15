import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import { studioDraftDocumentPathname } from "../project/document-workspace";
import type { StudioImportFormat } from "../workspace/import-compatibility";
import {
  STUDIO_IMPORT_HANDOFF_QUERY_KEY,
  consumeStudioImportHandoff,
  registerStudioImportHandoff,
  type StudioImportHandoff,
} from "../workspace/import-handoff";

export interface StudioPwaImportScope {
  readonly authUserId: string | null;
  readonly signal: AbortSignal;
  readonly expiresAt: number;
}

const pending = new WeakMap<StudioImportHandoff, {
  scope: StudioPwaImportScope;
  release: () => void;
}>();

export function isStudioPwaImportScopeCurrent(
  scope: StudioPwaImportScope,
  authUserId: string | null,
  now = Date.now(),
): boolean {
  return !scope.signal.aborted && scope.authUserId === authUserId && scope.expiresAt > now;
}

export function registerStudioPwaImportHandoff(
  file: File,
  format: StudioImportFormat,
  scope: StudioPwaImportScope,
  authUserId: string | null,
): { handoff: StudioImportHandoff; href: string } {
  const now = Date.now();
  if (!isStudioPwaImportScopeCurrent(scope, authUserId, now)) {
    throw new Error("받은 파일이 만료되었어요. 파일을 다시 선택해 주세요.");
  }
  const pathname = studioDraftDocumentPathname(
    createSecureRandomUuid("새 초안에 사용할 안전한 Studio ID를 만들 수 없어요."),
  );
  const handoff = registerStudioImportHandoff(file, format, now);
  const { token } = handoff;
  const expiresAt = Math.min(scope.expiresAt, handoff.expiresAt);
  const revoke = () => {
    release();
    consumeStudioImportHandoff(token);
  };
  const timer = setTimeout(revoke, Math.max(0, expiresAt - Date.now()));
  const release = () => {
    clearTimeout(timer);
    scope.signal.removeEventListener("abort", revoke);
  };
  scope.signal.addEventListener("abort", revoke, { once: true });
  pending.set(handoff, { scope: { ...scope, expiresAt }, release });
  const params = new URLSearchParams({ [STUDIO_IMPORT_HANDOFF_QUERY_KEY]: token });
  return { handoff, href: `${pathname}?${params.toString()}` };
}

export function getStudioPwaImportHandoffScope(handoff: StudioImportHandoff): StudioPwaImportScope | undefined {
  return pending.get(handoff)?.scope;
}

export function releaseStudioPwaImportHandoff(handoff: StudioImportHandoff): void {
  pending.get(handoff)?.release();
  pending.delete(handoff);
}
