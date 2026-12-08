import { layoutScenarioPanels, type ScenarioPreviewItem } from "../studio-scenario-layout";
import { buildScenarioScenesPrompt, parseScenarioScenesResponse, type ScenarioScenesPlan } from "../studio-scenario-scenes";
import { completeAutomaticFreeText } from "../studio-server-ai-client";
import { applyStudioComicCreationContextToScene, compileStudioComicStoryContext, type StudioComicGenerationContext } from "./studio-comic-creation-context";
import { parseStudioStructuredComicScript } from "./studio-structured-comic-script";

import type { StudioAiComicDirectorSessionDocument, StudioAiVisualBibleDocument } from "./studio-ai-comic-director-session";
import type { DirectorDraftPatch, StudioDirectorDraftSync } from "./studio-director-draft-sync";

type Session = StudioAiComicDirectorSessionDocument;
export type StudioComicDraftErrorCode = "cancelled" | "stale" | "invalid" | "provider" | "storage" | "conflict";

export class StudioComicDraftError extends Error {
  constructor(readonly code: StudioComicDraftErrorCode, message: string = code) {
    super(message);
    this.name = "StudioComicDraftError";
  }
}

export interface StudioComicDraftGuard {
  readonly issued: Session;
  readonly actorId: string | null;
  readonly currentActorId: () => string | null;
  readonly isCurrent: () => boolean;
  readonly signal?: AbortSignal;
}

export interface StudioComicPreparedDraftPlan {
  readonly source: "script" | "ai";
  readonly pageCount: number;
  readonly plan: ScenarioScenesPlan;
}

/** 제목 수정은 허용하되 다른 작품·계정·세대 또는 달라진 원고에는 이전 응답을 적용하지 않는다. */
export function requireStudioComicDraftCurrent(
  draft: StudioDirectorDraftSync,
  guard: StudioComicDraftGuard,
  checkInputs = false,
): Session {
  if (guard.signal?.aborted) throw new StudioComicDraftError("cancelled");
  const current = draft.current;
  const issued = guard.issued;
  if (!guard.isCurrent() || guard.actorId !== guard.currentActorId()
    || current.id !== issued.id || current.workId !== issued.workId || current.remixSourceWorkId !== issued.remixSourceWorkId
    || (checkInputs && (current.storyText !== issued.storyText
      || current.characterDescription !== issued.characterDescription || current.visualBible !== issued.visualBible))) {
    throw new StudioComicDraftError("stale");
  }
  return current;
}

/** 번호를 붙인 원고는 원문으로 가져오고, 산문만 실제 텍스트 AI를 호출한다. */
export async function prepareStudioComicDraftPlan(
  session: Session,
  sceneCountHint: number | undefined,
  context: StudioComicGenerationContext,
  signal: AbortSignal,
): Promise<StudioComicPreparedDraftPlan> {
  if (signal.aborted) throw new StudioComicDraftError("cancelled");
  if (!session.storyText.trim() || session.storyText.length > 12_000) throw new StudioComicDraftError("invalid");
  const structured = parseStudioStructuredComicScript(session.storyText);
  if (structured.kind === "invalid") throw new StudioComicDraftError("invalid", structured.error);
  if (structured.kind === "script") return { source: "script", plan: structured.plan, pageCount: structured.pageCount };
  const characterContext = [session.characterDescription, compileStudioComicStoryContext(context)].filter(Boolean).join("\n\n");
  const prompt = buildScenarioScenesPrompt(session.storyText, sceneCountHint, characterContext);
  const response = await completeAutomaticFreeText(prompt.system, prompt.user, signal);
  if (signal.aborted) throw new StudioComicDraftError("cancelled");
  if (!response.ok) throw new StudioComicDraftError("provider", response.error);
  const parsed = parseScenarioScenesResponse(response.data.content);
  if (!parsed.ok) throw new StudioComicDraftError("invalid", parsed.error);
  return { source: "ai", plan: parsed.data, pageCount: 0 };
}

/** 기존 컷의 그림·후보·좌표를 그대로 두고 새 컷만 아래에 배치한다. */
export function studioComicDraftPlanPatch(
  current: Session,
  prepared: StudioComicPreparedDraftPlan,
  context: StudioComicGenerationContext,
): DirectorDraftPatch {
  const frames = current.scenes.map(scene => scene.frame);
  const canvasWidth = frames[0] ? frames[0].width + 48 : 800;
  const canvasHeight = frames.reduce((height, frame) => Math.max(height, frame.y + frame.height + 24), 1_200);
  const layout = layoutScenarioPanels(frames, canvasWidth, canvasHeight, prepared.plan.scenes);
  return {
    scenes: [...current.scenes, ...layout.panels.map(panel => applyStudioComicCreationContextToScene(panel, context))],
    stage: "direction",
    status: "ready",
    ...(!current.characterDescription.trim() && prepared.plan.characterDescription.trim()
      ? { characterDescription: prepared.plan.characterDescription.slice(0, 4_000) }
      : {}),
  };
}

/** 다른 필드의 빠른 편집 때문에 저장이 합쳐졌으면 최신 초안의 저장 완료를 다시 기다린다. */
export async function persistStudioComicDraft(draft: StudioDirectorDraftSync, guard: StudioComicDraftGuard, retryOpening = false): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    requireStudioComicDraftCurrent(draft, guard);
    const saved = await draft.persist(retryOpening && attempt === 0);
    requireStudioComicDraftCurrent(draft, guard);
    if (saved) return;
    if (draft.storageFailed) break;
  }
  throw new StudioComicDraftError("storage");
}

export async function persistStudioComicDraftBible(
  draft: StudioDirectorDraftSync,
  guard: StudioComicDraftGuard,
  next: StudioAiVisualBibleDocument,
  expectedRevision: number,
  patch: (value: DirectorDraftPatch) => void,
): Promise<void> {
  const current = requireStudioComicDraftCurrent(draft, guard);
  if (current.visualBible.revision !== expectedRevision) {
    throw new StudioComicDraftError("conflict");
  }
  if (next === current.visualBible) return;
  if (next.revision !== expectedRevision + 1) throw new StudioComicDraftError("conflict");
  patch({ visualBible: next });
  await persistStudioComicDraft(draft, guard);
}

export async function persistStudioComicDraftSceneChange(
  draft: StudioDirectorDraftSync,
  guard: StudioComicDraftGuard,
  index: number,
  expectedScene: ScenarioPreviewItem,
  changes: Partial<ScenarioPreviewItem>,
  patch: (value: DirectorDraftPatch) => void,
): Promise<void> {
  const current = requireStudioComicDraftCurrent(draft, guard);
  const scene = current.scenes[index];
  if (!scene || scene !== expectedScene) throw new StudioComicDraftError("conflict");
  const next = { ...scene, ...changes };
  patch({ scenes: current.scenes.map((item, itemIndex) => itemIndex === index ? next : item) });
  await persistStudioComicDraft(draft, guard);
}
