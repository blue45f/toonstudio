import { useEffect, useRef } from "react";
import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { useApp } from "@/shared/lib/store";
import { StoryNativeStageControl } from "./StoryNativeStageControl";
import { storyNativeStageReferenceOfCut } from "./story-native-stage-reference";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface StoryNativeStageCutControlProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly readOnly: boolean;
  readonly busy: boolean;
  readonly readCurrent?: () => PlotrDocumentState;
  readonly onUpdateDocument: (updater: (document: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string, guard?: () => boolean) => boolean | void | Promise<boolean | void>;
}

/** 기존 콘티 소유자의 guarded update를 사용한다. 별도 workspace나 저장 소유자를 만들지 않는다. */
export function StoryNativeStageCutControl(props: StoryNativeStageCutControlProps) {
  const { data: session } = useSession();
  const owner = session?.user?.id ?? "guest";
  const authGeneration = useApp((state) => state.authGeneration);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const previous = useRef({ cut: props.cut, sequence: 0 });
  if (previous.current.cut !== props.cut) previous.current = { cut: props.cut, sequence: previous.current.sequence + 1 };
  const revision = `${props.document.projectId}:${props.cut.id}:${previous.current.sequence}`;
  const live = useRef({ ...props, owner, revision }); live.current = { ...props, owner, revision };
  const scope = { owner, projectId: props.document.projectId, cutId: props.cut.id };
  const current = () => {
    const latest = live.current;
    return mounted.current && (getAuthUserId() ?? "guest") === owner && latest.owner === owner && !latest.readOnly && !latest.busy
      && latest.document.projectId === scope.projectId && latest.cut.id === scope.cutId;
  };
  return <StoryNativeStageControl key={`${JSON.stringify(scope)}:${authGeneration}`} scope={scope} reference={storyNativeStageReferenceOfCut(props.cut)}
    revision={revision} disabled={props.readOnly || props.busy} current={current} onCommit={async (snapshot, expectedRevision, captureCurrent = () => true) => {
      if (!current() || live.current.revision !== expectedRevision || snapshot.record.scope.owner !== owner
        || snapshot.record.scope.projectId !== scope.projectId || snapshot.record.scope.cutId !== scope.cutId) return false;
      const expected = JSON.stringify(live.current.cut);
      const active = () => (live.current.readCurrent?.() ?? live.current.document).cuts.find(({ id }) => id === scope.cutId);
      const sameSource = () => {
        const cut = active();
        return cut !== undefined && (JSON.stringify(cut) === expected || storyNativeStageReferenceOfCut(cut)?.recordHash === snapshot.reference.recordHash);
      };
      const guard = () => current() && captureCurrent() && sameSource();
      const { applyStoryNativeStageCapture } = await import("./story-native-stage-document");
      if (!guard()) return false;
      let applied = false;
      const accepted = await live.current.onUpdateDocument((document) => {
        const cut = document.cuts.find(({ id }) => id === scope.cutId);
        if (!guard() || !cut || JSON.stringify(cut) !== expected) return document;
        const updated = applyStoryNativeStageCapture(document, snapshot); applied = true; return updated;
      }, undefined, guard);
      return accepted !== false && applied && current();
    }} />;
}
