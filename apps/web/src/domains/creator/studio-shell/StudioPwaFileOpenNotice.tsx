import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

import { isStudioPwaImportScopeCurrent } from "./studio-pwa-import-handoff";
import { getStudioUpdateSafetySnapshot } from "../studio-update-safety";
import { isStudioRoutePathname, isStudioWorkspaceRoutePathname, parseStudioWorkspaceRoute } from "../project/workspace-route";
import {
  getEmptyStudioPwaInbox,
  getStudioPwaInboxFiles,
  removeStudioPwaInboxFile,
  startStudioPwaFileInbox,
  startStudioPwaEditorReturn,
  subscribeStudioPwaInbox,
} from "./studio-pwa-file-inbox";

export function StudioPwaFileOpenNotice() {
  const bt = useBilingual("StudioPwaFileOpenNotice");
  const { data, ready } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const priorFocus = useRef<HTMLElement | null>(null);
  const [waitingForSave, setWaitingForSave] = useState(false);
  const pending = useSyncExternalStore(subscribeStudioPwaInbox, getStudioPwaInboxFiles, getEmptyStudioPwaInbox);
  const authUserId = data?.user.id ?? null;
  const files = pending.filter((entry) => !entry.scope.signal.aborted && entry.scope.authUserId === authUserId);

  useEffect(() => {
    if (ready) startStudioPwaFileInbox();
  }, [ready]);

  const canReviewHere = isStudioRoutePathname(location.pathname) && files.some((entry) => entry.kind === "review");
  const visible = ready && files.length > 0 && trimTrailingSlashes(location.pathname) !== "/studio/import";
  useEffect(() => {
    if (visible) priorFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [visible]);

  if (!visible) return null;

  const review = () => {
    const currentActor = getAuthUserId();
    if (currentActor !== authUserId) return;
    const received = getStudioPwaInboxFiles().find((entry) => (
      entry.kind === "review" && files.includes(entry) && isStudioPwaImportScopeCurrent(entry.scope, currentActor)
    ));
    if (!received) return;
    const safety = getStudioUpdateSafetySnapshot();
    const workspace = parseStudioWorkspaceRoute(location);
    const insideWorkspace = workspace.valid || isStudioWorkspaceRoutePathname(location.pathname);
    if (!safety.safe || (insideWorkspace && safety.sourceCount === 0)) {
      setWaitingForSave(true);
      return;
    }
    setWaitingForSave(false);
    const state = workspace.valid && workspace.presentation === "editor"
      ? startStudioPwaEditorReturn(received.scope.signal)
      : undefined;
    void navigate("/studio/import", { state });
  };

  return (
    <aside
      aria-label={bt("운영체제에서 받은 파일", "Files received from your device")}
      className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[92] max-w-sm rounded-2xl border border-line bg-card p-3 shadow-lg sm:left-auto sm:right-4"
    >
      <div role="status" className="min-w-0">
        <p className="text-sm font-bold text-fg">{bt("열 파일을 확인하세요", "Review files to open")}</p>
        <p className="mt-1 truncate text-xs text-fg-2">
          {files[0]?.fileName}
          {files.length > 1 ? ` · ${bt("외 {count}개", "and {count} more").replace("{count}", String(files.length - 1))}` : null}
        </p>
        {!canReviewHere ? (
          <p className="mt-2 text-xs text-fg-2">
            {bt("Studio로 이동해 같은 파일을 직접 선택해 주세요.", "Go to Studio and select the same file to open it.")}
          </p>
        ) : null}
        {waitingForSave ? (
          <p className="mt-2 text-xs text-warning">
            {bt("원고의 저장과 동기화가 끝난 뒤 다시 시도해 주세요.", "Try again after this manuscript finishes saving and syncing.")}
          </p>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {canReviewHere ? (
          <button type="button" onClick={review} className={buttonClass({ size: "sm", className: "min-h-11" })}>
            {bt("파일 검토", "Review files")}
          </button>
        ) : (
          <a href="/studio/import" className={buttonClass({ size: "sm", className: "min-h-11" })}>
            {bt("Studio에서 파일 선택", "Choose file in Studio")}
          </a>
        )}
        <button
          type="button"
          onClick={() => {
            for (const entry of files) removeStudioPwaInboxFile(entry);
            setWaitingForSave(false);
            priorFocus.current?.focus();
          }}
          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
        >
          {bt("닫기", "Dismiss")}
        </button>
      </div>
    </aside>
  );
}

export default StudioPwaFileOpenNotice;
