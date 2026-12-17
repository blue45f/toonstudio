import {
  isStudioAiSkill,
  transitionStudioAiJob,
  type StudioAiJob,
  type StudioAiJobPreview,
  type StudioAiJobSettlement,
  type StudioAiJobStatus,
  type StudioAiSkillId,
} from "../studio-ai-job";

export interface StudioAiQueueArtifact {
  readonly previewId: string;
  readonly kind: "image" | "text";
  readonly title: string;
  readonly dataUrl?: string;
  readonly textDraft?: string;
  readonly width?: number;
  readonly height?: number;
  readonly notes?: readonly string[];
}

export interface StudioAiQueueRunOutput {
  readonly preview: StudioAiJobPreview;
  readonly artifact: StudioAiQueueArtifact;
  /** 생산자가 확인한 실제 정산. 없으면 금액을 표시하지 않는다. */
  readonly settlement?: StudioAiJobSettlement;
}

/**
 * 산출물의 실제 이미지를 후보 미리보기 URL로 채운다.
 * 생산자가 이미 후보별 URL을 줬으면 그대로 두고, 없으면 첫 후보에 산출물 이미지를 연결한다.
 */
export function withArtifactPreviewUrl(
  preview: StudioAiJobPreview,
  artifact: StudioAiQueueArtifact,
): StudioAiJobPreview {
  if (preview.outputPreviewUrls?.some((url) => url !== null)) return preview;
  if (artifact.kind !== "image" || !artifact.dataUrl) return preview;
  return {
    ...preview,
    outputPreviewUrls: preview.outputRefs.map((_, index) =>
      index === 0 ? (artifact.dataUrl ?? null) : null),
  };
}

/** 실행기 오류에 실린 정산(직접 settlement 또는 서버 billing 영수증)을 꺼낸다. */
export function settlementFromRunnerError(error: unknown): StudioAiJobSettlement | undefined {
  if (!error || typeof error !== "object") return undefined;
  const record = error as Record<string, unknown>;
  const direct = record.settlement;
  if (direct && typeof direct === "object") {
    const value = direct as Record<string, unknown>;
    const charged = typeof value.chargedCredits === "number" ? value.chargedCredits : undefined;
    const refunded = typeof value.refundedCredits === "number" ? value.refundedCredits : undefined;
    if (charged !== undefined || refunded !== undefined) {
      return { chargedCredits: charged ?? null, refundedCredits: refunded ?? null };
    }
  }
  const billing = record.billing;
  if (billing && typeof billing === "object") {
    const value = billing as Record<string, unknown>;
    const reserved = typeof value.reservedCredits === "number" ? value.reservedCredits : null;
    const charged = typeof value.chargedCredits === "number" ? value.chargedCredits : null;
    if (value.status === "released" && reserved !== null) {
      return { chargedCredits: 0, refundedCredits: reserved };
    }
    if (value.status === "not_charged") return { chargedCredits: 0, refundedCredits: 0 };
    if (value.status === "captured" && charged !== null) {
      return { chargedCredits: charged, refundedCredits: 0 };
    }
    if (value.status === "unknown") return { chargedCredits: null, refundedCredits: null };
  }
  return undefined;
}

export interface PersistedQueuePayload {
  readonly schemaVersion: 1;
  readonly jobs: readonly StudioAiJob[];
  readonly artifacts: Readonly<Record<string, StudioAiQueueArtifact>>;
}

export const MAX_STORED_AI_QUEUE_JOBS = 24;

/** 큐 작업 종류가 실제 결과를 내는 곳. none은 실제 생성 경로가 없는 종류(예전 저장 기록에만 있을 수 있다). */
export type StudioAiQueueSkillDestination = "layer-edit" | "shading" | "fill-tools" | "assist-tool" | "none";
/** 바로가기가 여는 도구. 채우기·선화 탭(line-cleanup·auto-color), AI 도구 팝오버(character·composition·dialogue), 그림 레이어 대화 상자(fill), 자동 명암(depth). */
export type StudioAiQueueRouteTarget = "line-cleanup" | "auto-color" | "character" | "composition" | "dialogue" | "fill" | "depth";

/**
 * 큐 작업 종류 → 실제 도구. 큐는 더 이상 결과(자리표시 그림·고정 문장)를 만들지 않고, 이 표로 실제 도구를 여는 바로가기와
 * 실패·취소 사유를 정한다. 영역 채우기·캔버스 확장은 AI 지우기·채우기·넓히기(REA 8), 조명 보정은 자동 명암 AI 입체(REA 9),
 * 선화 정리·밑색 채색은 그림 레이어 "채우기·선화" 탭(기기 안), 캐릭터 일관성·콘티 구성·대사 다듬기는 같은 AI 도구 팝오버의
 * 실제 도구로 잇는다. 나머지 여섯 종류는 실제 경로가 없다.
 */
export const STUDIO_AI_QUEUE_SKILL_ROUTES: Readonly<Record<StudioAiSkillId, {
  readonly destination: StudioAiQueueSkillDestination;
  readonly target: StudioAiQueueRouteTarget | null;
}>> = Object.freeze({
  "line-cleanup": { destination: "fill-tools", target: "line-cleanup" },
  "flat-color": { destination: "fill-tools", target: "auto-color" },
  "character-consistency": { destination: "assist-tool", target: "character" },
  storyboard: { destination: "assist-tool", target: "composition" },
  "dialogue-rewrite": { destination: "assist-tool", target: "dialogue" },
  "image-fill": { destination: "layer-edit", target: "fill" },
  "image-expand": { destination: "layer-edit", target: "fill" },
  relight: { destination: "shading", target: "depth" },
  "story-outline": { destination: "none", target: null },
  localization: { destination: "none", target: null },
  voice: { destination: "none", target: null },
  animatic: { destination: "none", target: null },
  "promotion-design": { destination: "none", target: null },
  "publishing-copy": { destination: "none", target: null },
});

const RELOCATED_NOTICE: Readonly<Record<StudioAiQueueSkillDestination, readonly [key: string, ko: string]>> = {
  shading: ["studio.shadingDepth.queue.relocated", "조명 보정은 그림 레이어의 '자동 명암'(AI 입체)으로 옮겼어요. 이 작업은 초안을 만들지 않아요."],
  "layer-edit": ["studio.freeImageLayerEdit.queue.relocated", "영역 채우기·캔버스 확장은 그림 레이어의 ‘AI로 지우기·채우기·넓히기’로 옮겼어요. 이 작업은 초안을 만들지 않아요."],
  "fill-tools": ["studio.aiQueue.route.relocated.fillTools", "선화 정리·밑색 채색은 그림 레이어의 '채우기·선화' 탭으로 옮겼어요. 이 작업은 초안을 만들지 않아요."],
  "assist-tool": ["studio.aiQueue.route.relocated.assistTool", "캐릭터 일관성·콘티 구성·대사 다듬기는 AI 도구 위쪽의 실제 도구로 옮겼어요. 이 작업은 초안을 만들지 않아요."],
  none: ["studio.aiQueue.route.relocated.none", "이 작업은 실제 생성 경로가 없어 초안을 만들지 않아요."],
};

/** 큐 작업을 실행하거나 지난 기록으로 보일 때 남기는 사유 문구(키, 한국어 기본 문구). 모든 종류에 있다. */
export function studioAiQueueMovedSkillNotice(skill: StudioAiSkillId): readonly [key: string, ko: string] {
  return RELOCATED_NOTICE[STUDIO_AI_QUEUE_SKILL_ROUTES[skill].destination];
}

/** 불러올 때 취소한 작업의 감사 기록 사유. */
export const STUDIO_AI_QUEUE_CANCEL_REASONS: Readonly<Record<StudioAiQueueSkillDestination, string>> = {
  shading: "moved-to-shading",
  "layer-edit": "moved-to-layer-edit",
  "fill-tools": "moved-to-fill-tools",
  "assist-tool": "moved-to-assist-tool",
  none: "no-real-route",
};

const UNFINISHED_STATUSES: ReadonlySet<StudioAiJobStatus> = new Set<StudioAiJobStatus>([
  "draft", "awaiting-confirmation", "queued", "running", "preview-ready", "approved",
]);

const VALID_STATUSES: ReadonlySet<StudioAiJobStatus> = new Set([
  "draft",
  "awaiting-confirmation",
  "queued",
  "running",
  "preview-ready",
  "approved",
  "applied",
  "failed",
  "cancelled",
]);

/** 지난 기록 라벨(labelKo)과 예전 작업의 예상 크레딧 기본값(defaultCredits, 큐 상태 기계 계약용). */
export const STUDIO_AI_QUEUE_SKILL_META: Readonly<
  Record<StudioAiSkillId, { readonly labelKo: string; readonly defaultCredits: number }>
> = Object.freeze({
  "line-cleanup": { labelKo: "선화 정리", defaultCredits: 1 },
  "flat-color": { labelKo: "밑색 채색", defaultCredits: 1 },
  "image-fill": { labelKo: "영역 채우기", defaultCredits: 2 },
  "image-expand": { labelKo: "캔버스 확장", defaultCredits: 2 },
  relight: { labelKo: "조명 보정", defaultCredits: 1 },
  "character-consistency": { labelKo: "캐릭터 일관성", defaultCredits: 2 },
  "dialogue-rewrite": { labelKo: "대사 다듬기", defaultCredits: 0 },
  storyboard: { labelKo: "콘티 구성", defaultCredits: 0 },
  "story-outline": { labelKo: "스토리 개요", defaultCredits: 0 },
  localization: { labelKo: "현지화 번역", defaultCredits: 0 },
  voice: { labelKo: "음성 연출", defaultCredits: 1 },
  animatic: { labelKo: "애니매틱", defaultCredits: 2 },
  "promotion-design": { labelKo: "홍보 디자인", defaultCredits: 2 },
  "publishing-copy": { labelKo: "연재 소개문", defaultCredits: 0 },
});

function isValidPersistedJob(value: unknown): value is StudioAiJob {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<StudioAiJob>;
  return (
    candidate.schemaVersion === 1 &&
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    isStudioAiSkill(candidate.skill) &&
    typeof candidate.providerId === "string" &&
    typeof candidate.status === "string" &&
    VALID_STATUSES.has(candidate.status as StudioAiJobStatus) &&
    typeof candidate.progress === "number" &&
    Number.isFinite(candidate.progress) &&
    candidate.request !== undefined &&
    typeof candidate.request.prompt === "string" &&
    typeof candidate.request.inputSnapshotId === "string" &&
    Array.isArray(candidate.audit)
  );
}

export function parsePersistedQueuePayload(
  raw: string | null,
  now: () => string,
): PersistedQueuePayload {
  if (!raw) {
    return { schemaVersion: 1, jobs: [], artifacts: {} };
  }
  const parsed = JSON.parse(raw) as Partial<PersistedQueuePayload>;
  const rawJobs = Array.isArray(parsed.jobs) ? parsed.jobs.filter(isValidPersistedJob) : [];
  const recoveredAt = now();
  const cancelledIds = new Set<string>();
  const jobs = rawJobs.slice(0, MAX_STORED_AI_QUEUE_JOBS).map((job) => {
    // 끝나지 않은 기록은 종류와 상관없이 취소한다(승인하면 자리표시 그림·고정 문장이 원고에 들어가던 거짓 경로). 큐는 이제
    // 어떤 종류도 결과를 만들지 않으므로 중단된 실행(running)도 다시 이어갈 곳이 없어 같은 방식으로 취소한다.
    if (!UNFINISHED_STATUSES.has(job.status)) return job;
    cancelledIds.add(job.id);
    const reason = STUDIO_AI_QUEUE_CANCEL_REASONS[STUDIO_AI_QUEUE_SKILL_ROUTES[job.skill].destination];
    return transitionStudioAiJob(job, { type: "cancel", at: recoveredAt, reason });
  });

  // 취소한 작업의 미리보기 산출물(자리표시 SVG·고정 문장)은 버린다.
  const validIds = new Set(jobs.filter((job) => !cancelledIds.has(job.id)).map((job) => job.id));
  const rawArtifacts =
    parsed.artifacts && typeof parsed.artifacts === "object" ? parsed.artifacts : {};
  const artifacts: Record<string, StudioAiQueueArtifact> = {};
  for (const [jobId, artifact] of Object.entries(rawArtifacts)) {
    if (!validIds.has(jobId) || !artifact || typeof artifact !== "object") continue;
    const candidate = artifact as Partial<StudioAiQueueArtifact>;
    if (
      typeof candidate.previewId === "string" &&
      (candidate.kind === "image" || candidate.kind === "text") &&
      typeof candidate.title === "string"
    ) {
      artifacts[jobId] = {
        previewId: candidate.previewId,
        kind: candidate.kind,
        title: candidate.title,
        ...(typeof candidate.dataUrl === "string" ? { dataUrl: candidate.dataUrl } : {}),
        ...(typeof candidate.textDraft === "string" ? { textDraft: candidate.textDraft } : {}),
        ...(typeof candidate.width === "number" ? { width: candidate.width } : {}),
        ...(typeof candidate.height === "number" ? { height: candidate.height } : {}),
        ...(Array.isArray(candidate.notes)
          ? { notes: candidate.notes.filter((n): n is string => typeof n === "string") }
          : {}),
      };
    }
  }
  return { schemaVersion: 1, jobs, artifacts };
}
