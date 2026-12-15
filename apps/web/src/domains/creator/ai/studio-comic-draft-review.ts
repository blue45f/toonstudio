import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import type { StudioComicDraftPlan } from "./studio-comic-draft-planning";
import type { DirectorDraftPatch } from "./studio-director-draft-sync";

type Session = StudioAiComicDirectorSessionDocument;
export type StudioComicDraftApplyMode = "replace" | "append";
export const STUDIO_COMIC_DRAFT_PANEL_LIMIT = 24;
const SCRIPT_LIMIT = 12_000;
// 서버의 세션 JSON 상한 안에서 새 구성을 보관한다. 기존 그림을 잘라 맞추지 않는다.
const SESSION_BYTES_LIMIT = 2 * 1024 * 1024;

export class StudioComicDraftReviewError extends Error {
  constructor(message: string, readonly englishMessage: string) { super(message); this.name = "StudioComicDraftReviewError"; }
}

function requireCurrent(current: Session, issued: Session) {
  if (current !== issued) throw new StudioComicDraftReviewError(
    "검토하는 동안 대본이나 컷이 바뀌었어요. 현재 내용에서 다시 검토해 주세요.",
    "The script or panels changed during review. Review the current draft again.",
  );
}

/** 교체와 추가 모두 원문을 그대로 전달한다. 초과분을 조용히 자르지 않는다. */
export function reviewStudioComicStoryText(current: Session, issued: Session, text: string, mode: StudioComicDraftApplyMode): string {
  requireCurrent(current, issued);
  const result = mode === "append" && current.storyText.length ? `${current.storyText}\n\n${text}` : text;
  if (!text.trim() || result.length > SCRIPT_LIMIT) throw new StudioComicDraftReviewError(
    "대본은 빈 내용 없이 12,000자까지 사용할 수 있어요. 결과를 직접 나누어 주세요. 기존 대본과 생성 원문은 보존했어요.",
    "A script must contain text and fit within 12,000 characters. Split the result explicitly. Your script and the original response are preserved.",
  );
  return result;
}

function appendPanels(existing: readonly ScenarioPreviewItem[], incoming: readonly ScenarioPreviewItem[]): ScenarioPreviewItem[] {
  const occupiedIds = new Set(existing.flatMap(scene => scene.imageCandidates?.map(candidate => candidate.id) ?? []));
  for (const scene of incoming) {
    for (const candidate of scene.imageCandidates ?? []) {
      if (!candidate.id || occupiedIds.has(candidate.id)) throw new StudioComicDraftReviewError(
        "새 컷의 그림 후보 ID가 기존 후보와 겹쳐요. 기존 그림을 보존했어요. 컷 구성을 다시 검토해 주세요.",
        "An incoming image candidate ID conflicts with another candidate. Existing artwork is preserved. Prepare the panel draft again.",
      );
      occupiedIds.add(candidate.id);
    }
  }
  const frames = [...existing, ...incoming].map(scene => scene.frame);
  if (frames.some(frame => ![frame.x, frame.y, frame.width, frame.height].every(Number.isFinite) || frame.width <= 0 || frame.height <= 0)) {
    throw new StudioComicDraftReviewError("컷 좌표를 확인하지 못했어요. 기존 컷을 보존했어요.", "The panel geometry is invalid. Existing panels are preserved.");
  }
  const offset = existing.length ? Math.max(...existing.map(scene => scene.frame.y + scene.frame.height)) + 24 - Math.min(...incoming.map(scene => scene.frame.y)) : 0;
  if (!Number.isFinite(offset) || incoming.some(scene => !Number.isFinite(scene.frame.y + offset + scene.frame.height)
    || scene.bubbles.some(bubble => !Number.isFinite(bubble.y + offset)))) throw new StudioComicDraftReviewError(
    "추가할 컷의 좌표가 너무 커요. 기존 컷은 보존했어요.", "The appended panel coordinates are too large. Existing panels are preserved.",
  );
  // 기존 컷 객체·후보 ID·승인 revision은 유지하고 새 컷의 절대 좌표만 아래로 이동한다.
  return [...existing, ...incoming.map(scene => ({ ...scene,
    frame: { ...scene.frame, y: scene.frame.y + offset },
    bubbles: scene.bubbles.map(bubble => ({ ...bubble, y: bubble.y + offset })),
  }))];
}

/** 정본 draft.edit 직전에 다시 검사한다. 제목·바이블·작품 연결·원고에는 패치를 만들지 않는다. */
export function reviewStudioComicPanelDraft(current: Session, issued: Session, plan: StudioComicDraftPlan, mode: StudioComicDraftApplyMode): DirectorDraftPatch {
  requireCurrent(current, issued);
  const total = plan.scenes.length + (mode === "append" ? current.scenes.length : 0);
  if (current.cover || !plan.scenes.length || total > STUDIO_COMIC_DRAFT_PANEL_LIMIT) throw new StudioComicDraftReviewError(
    "본편의 컷은 합쳐서 1~24개까지 사용할 수 있어요. 기존 컷은 보존했어요. 후보를 나누거나 명시적으로 교체해 주세요.",
    "A comic draft supports 1–24 panels in total. Existing panels are preserved. Split the draft or explicitly choose replacement.",
  );
  if (current.storyText.length > SCRIPT_LIMIT || plan.characterDescription.length > 4_000) throw new StudioComicDraftReviewError(
    "원고는 12,000자, 인물 설명은 4,000자까지 저장할 수 있어요. 원문은 보존했어요.",
    "The script supports 12,000 characters and character notes support 4,000. The original text is preserved.",
  );
  const patch: DirectorDraftPatch = {
    scenes: mode === "append" ? appendPanels(current.scenes, plan.scenes) : [...plan.scenes],
    creationSettings: plan.creationSettings,
    characterDescription: plan.characterDescription,
    planningProvenance: plan.provenance ?? undefined,
    status: "ready",
    stage: "direction",
  };
  if (new TextEncoder().encode(JSON.stringify({ ...current, ...patch })).byteLength > SESSION_BYTES_LIMIT) throw new StudioComicDraftReviewError(
    "그림과 원고를 합친 대본 저장 크기를 넘었어요. 기존 컷과 그림은 보존했어요. 새 세션에서 이어가 주세요.",
    "The combined artwork and script exceed the draft storage limit. Existing panels and artwork are preserved. Continue in a new session.",
  );
  return patch;
}
