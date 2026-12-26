import { useContext } from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isStudioLiveJamScope } from "@/shared/lib/studio-live-jam-scope";
import { useStudioLivePresence } from "../live/studio-live-collaboration-context";
import { STUDIO_LIVE_ACTIVATE_EVENT } from "../live/use-studio-live-transport-auth";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { studioProjectHasLocalVrmCut } from "./runtime/studio-local-vrm-cut-scope";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

export type StudioInstantDrawingSession = Pick<StudioCuttoonEditorViewSession,
  | "workId" | "remixId" | "effectiveWorkId" | "studioLiveJam" | "joinedStudioLiveJam"
  | "studioLiveParticipant" | "studioAuthUserId" | "loggedIn" | "expectsSharedDocument"
  | "collaborationReadOnly" | "collaborationDocumentLocked" | "collaborationDocumentUnavailable"
  | "activeSurfaceReviewLocked" | "pageEditLocked" | "draftCollaboration" | "sharedDocument"
> & {
  readonly pages: readonly { readonly elements: readonly unknown[] }[];
  readonly master: { readonly elements: readonly unknown[] };
  readonly elements: readonly unknown[];
};

/** 즉석 원고 소유자가 직접 시작할 때만 기존 연결을 깨운다. 팀 초대나 작품 권한과는 독립적이다. */
export function StudioInstantDrawingStart({
  session: s, onStart,
}: { readonly session: StudioInstantDrawingSession; readonly onStart: () => void }) {
  const bt = useBilingual("studio.shareAndInvite");
  const layout = useContext(StudioDocumentLayoutContext);
  const auth = useSession();
  const { availability, mode } = useStudioLivePresence();
  if (
    !auth.ready || auth.status !== "unauthenticated" || s.studioAuthUserId || s.loggedIn
    || !layout || layout.workId || layout.remixId || layout.liveInviteRoleParam
    || !layout.liveRoomParam || layout.liveRoomParam !== layout.instantWorkId
    || !isStudioLiveJamScope({ workId: s.effectiveWorkId, roomId: layout.liveRoomParam })
    || !s.studioLiveJam || s.joinedStudioLiveJam || s.studioLiveParticipant?.role !== "editor"
    || s.workId || s.remixId || s.expectsSharedDocument || s.sharedDocument || s.draftCollaboration
    || s.collaborationReadOnly || s.collaborationDocumentLocked || s.collaborationDocumentUnavailable
    || s.activeSurfaceReviewLocked || s.pageEditLocked
  ) return null;

  // 열린 페이지만 편집 중인 요소가 pages에 아직 반영되지 않았을 수 있다.
  if (studioProjectHasLocalVrmCut({ pagesList: s.pages, master: s.master })
    || studioProjectHasLocalVrmCut({ pagesList: [{ elements: s.elements }] })) return null;

  if (availability !== "idle") {
    const status = availability === "ready"
      ? mode === "local"
        ? bt("이 브라우저에서 같은 주소를 열면 함께 그릴 수 있어요.", "Open this address in another tab of this browser to draw together.")
        : bt("함께 그리기가 켜졌어요. 이 주소를 아는 사람은 원고를 편집할 수 있어요.", "Drawing together is on. Anyone with this address can edit the draft.")
      : availability === "connecting"
        ? bt("함께 그리기에 연결하고 있어요.", "Connecting to draw together.")
        : bt("함께 그리기에 연결할 수 없어요. 연결 상태를 확인해 주세요.", "Drawing together is unavailable. Check your connection.");
    return <p role="status" className="text-sm leading-6 text-fg">{status}</p>;
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <p className="text-sm leading-6 text-fg">
        {bt(
          "시작하면 이 주소를 아는 사람이 같은 원고를 편집할 수 있어요. 믿을 수 있는 사람에게만 주소를 알려 주세요.",
          "Once you start, anyone with this address can edit the draft. Share it only with people you trust.",
        )}
      </p>
      <button
        type="button"
        className={buttonClass({ size: "sm", className: "mt-3 min-h-11 w-full sm:w-auto" })}
        onClick={() => {
          window.dispatchEvent(new Event(STUDIO_LIVE_ACTIVATE_EVENT));
          onStart();
        }}
      >
        {bt("함께 그리기 시작", "Start drawing together")}
      </button>
    </section>
  );
}
