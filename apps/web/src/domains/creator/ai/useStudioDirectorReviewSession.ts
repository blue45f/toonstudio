import { useEffect, useRef, useState } from "react";

import { useApp } from "@/shared/lib/store";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";
import { readDirectorDeviceDraft, saveReviewedDirectorSession } from "./studio-director-device-draft";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import type { StudioAiComicDirectorJob, StudioAiComicDirectorStage, StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import type { StudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import type { StudioComicEditorContext } from "./studio-comic-session-context";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";

interface Input {
  readonly open: boolean;
  readonly sessionId?: string;
  readonly comicContext?: StudioComicEditorContext;
  readonly baseDocumentRevision: string | null;
  readonly storyText: string;
  readonly items: readonly ScenarioPreviewItem[];
  readonly stage: StudioAiComicDirectorStage;
  readonly busy: boolean;
  readonly jobs: readonly StudioAiComicDirectorJob[];
  readonly imageReferences: StudioAiImageReferenceDocument;
}

/** 기기 초안의 신원은 서버 세션 사용 여부와 독립적이다. 복원이 실패하면 생성·적용을 막는다. */
export function useStudioDirectorReviewSession(input: Input) {
  const actorId = useApp(state => state.userId);
  const pointer = input.comicContext?.deviceSession;
  const pointerMatchesActor = !pointer || pointer.actorId === actorId;
  const identity = input.sessionId ?? (pointerMatchesActor ? pointer?.id : undefined);
  const [session, setSession] = useState<StudioAiComicDirectorSessionDocument>(() => {
    const route = parseStudioWorkspaceRoute(new URL(window.location.href));
    return { ...createStudioAiComicDirectorSession({
      id: identity, baseDocumentRevision: input.baseDocumentRevision, storyText: input.storyText, scenes: input.items,
      workId: route.valid ? route.workId : null, remixSourceWorkId: route.valid ? route.remixSourceWorkId : null,
      imageReferences: input.imageReferences, creationSettings: input.comicContext?.creationSettings, planningProvenance: input.comicContext?.planningProvenance, worldSelection: input.comicContext?.worldSelection,
    }), stage: input.stage, status: input.busy ? "generating" as const : input.items.length ? "review" as const : "draft" as const, jobs: input.jobs };
  });
  const lastReview = useRef(session);
  const queue = useRef(Promise.resolve());
  const latest = useRef(input);
  latest.current = input;
  const [ready, setReady] = useState(!pointer);
  const [reviewFailed, setReviewFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!pointer || ready || !input.open || !pointerMatchesActor) return;
    let active = true;
    const scope = captureStudioComicAuthScope();
    void readDirectorDeviceDraft(pointer.id, actorId).then(({ session: saved }) => {
      const route = parseStudioWorkspaceRoute(new URL(window.location.href));
      if (!active || !studioComicAuthScopeIsCurrent(scope)) return;
      if (!saved || !route.valid || saved.id !== identity || saved.workId !== route.workId || saved.remixSourceWorkId !== route.remixSourceWorkId) {
        throw new Error("이 원고의 검수 세션을 확인할 수 없어요.");
      }
      lastReview.current = saved;
      setSession({ ...saved, storyText: latest.current.storyText, scenes: latest.current.items,
        imageReferences: latest.current.imageReferences, stage: latest.current.stage, jobs: latest.current.jobs });
      setReviewFailed(false); setReady(true);
    }).catch(() => { if (active) setReviewFailed(true); });
    return () => { active = false; };
  }, [actorId, identity, input.open, pointer, pointerMatchesActor, ready, attempt]);

  useEffect(() => {
    setSession(current => ({ ...current, storyText: input.storyText, scenes: input.items,
      imageReferences: input.imageReferences, stage: input.stage, status: input.busy ? "generating" : input.items.length ? "review" : "draft",
      jobs: input.jobs, baseDocumentRevision: input.baseDocumentRevision, updatedAt: new Date().toISOString() }));
  }, [input.baseDocumentRevision, input.busy, input.imageReferences, input.items, input.jobs, input.stage, input.storyText]);

  useEffect(() => {
    if (!input.open || !identity || !ready || !pointerMatchesActor) return;
    let active = true;
    const scope = captureStudioComicAuthScope();
    queue.current = queue.current.then(async () => {
      if (!studioComicAuthScopeIsCurrent(scope)) return;
      try {
        await saveReviewedDirectorSession(lastReview.current, session, actorId, () => studioComicAuthScopeIsCurrent(scope));
        lastReview.current = session;
        if (active) setReviewFailed(false);
      } catch { if (active) setReviewFailed(true); }
    });
    return () => { active = false; };
  }, [actorId, identity, input.open, pointerMatchesActor, ready, session, attempt]);

  return { session, setSession, reviewFailed: reviewFailed || !pointerMatchesActor,
    reviewBlocked: !ready || !pointerMatchesActor, retryReview: () => setAttempt(value => value + 1) };
}
