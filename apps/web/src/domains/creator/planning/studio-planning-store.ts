/**
 * 프로젝트 story 뷰(view=episodes)에 장착되는 회차 시놉시스의 저장소.
 *
 * 배경: StudioEpisodeStoryPage 는 props(SeasonPlan·EpisodePlan[]·onSavePlan)만 받는
 * 표면이라, 셸의 story 뷰에 얹으려면 프로젝트 단위 로드·저장 경로가 필요했다.
 * 이 모듈이 그 경로다 — 진단 소스 스토어와 같은 방식(프로젝트별 localStorage 키,
 * 파서로 검증한 스냅샷, 업데이트 이벤트)으로 기획 상태를 보관한다.
 *
 * - 정본 데이터 모양은 @toonstudio/contracts/production 의 SeasonPlan / EpisodePlan 을
 *   그대로 쓴다 (goal·synopsis·emotionalArc 는 core 에 합류한 optional 필드).
 * - production-hub 의 운영 aggregate 와는 별개 저장소다. 스튜디오 프로젝트는
 *   production 프로젝트와 id 공간·수명주기가 달라, aggregate 를 끌어오지 않는다.
 */
import type { SeasonPlan } from "@toonstudio/contracts/production";

import type { StudioProjectDiagnosticSourceStorage } from "../project/project-diagnostic-source-store";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";

export const STUDIO_PLANNING_UPDATED_EVENT =
  "toonspectrum:studio:planning-updated";

export interface StudioProjectPlanningState {
  readonly schemaVersion: 1;
  readonly projectId: string;
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
}

export interface StudioPlanningEventTarget {
  dispatchEvent(event: Event): boolean;
}

function storageKey(projectId: string): string {
  return `toonstudio:planning:v1:${encodeURIComponent(projectId)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function plainClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function requireProjectId(projectId: string): string {
  const normalized = projectId.trim();
  if (!normalized || normalized === "." || normalized === ".." || normalized.includes("\\")) {
    throw new Error("A valid Studio project id is required.");
  }
  return normalized;
}

function isTextList(value: unknown): boolean {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function isPlanLike(value: unknown): value is Pick<EpisodePlanWithSynopsis, "episodeId" | "projectId"> {
  return isRecord(value)
    && typeof value.projectId === "string"
    && typeof value.episodeId === "string"
    && value.episodeId.trim().length > 0
    && typeof value.episodeNumber === "number"
    && Number.isFinite(value.episodeNumber)
    && typeof value.title === "string"
    && typeof value.logline === "string"
    && typeof value.openingHook === "string"
    && typeof value.coreConflict === "string"
    && typeof value.cliffhanger === "string"
    && (value.goal === undefined || typeof value.goal === "string")
    && (value.synopsis === undefined || typeof value.synopsis === "string")
    && (value.readerReactionMemo === undefined || typeof value.readerReactionMemo === "string")
    && (value.emotionalArc === undefined || (isRecord(value.emotionalArc)
      && typeof value.emotionalArc.from === "string" && typeof value.emotionalArc.to === "string"))
    && (value.hookDesign === undefined || (isRecord(value.hookDesign)
      && typeof value.hookDesign.lastSceneQuestion === "string" && typeof value.hookDesign.nextOpening === "string"))
    && isTextList(value.turningPoints) && isTextList(value.characterRefs) && isTextList(value.locationRefs);
}

function isSeasonLike(value: unknown, projectId: string): boolean {
  return isRecord(value)
    && typeof value.seasonId === "string"
    && value.seasonId.length > 0
    && value.projectId === projectId
    && typeof value.title === "string"
    && typeof value.goal === "string"
    && isTextList(value.episodeOrder)
    && isTextList(value.plotArc);
}

export function parseStudioProjectPlanning(
  value: unknown,
  expectedProjectId?: string,
): StudioProjectPlanningState | null {
  if (!isRecord(value)) return null;
  if (
    value.schemaVersion !== 1
    || typeof value.projectId !== "string"
    || !value.projectId.trim()
    || (expectedProjectId !== undefined && value.projectId !== expectedProjectId)
    || !isSeasonLike(value.season, value.projectId)
    || !Array.isArray(value.plans)
    || !value.plans.every(isPlanLike)
    || value.plans.some(plan => plan.projectId !== value.projectId)
    // 저장 시 같은 episodeId를 모두 교체하므로 대상이 명확할 때만 기획을 연다.
    || new Set(value.plans.map(plan => plan.episodeId)).size !== value.plans.length
  ) {
    return null;
  }
  return Object.freeze(plainClone(value) as unknown as StudioProjectPlanningState);
}

/** 처음 여는 프로젝트의 기획 상태 — 시즌 1개와 빈 1화 계획 하나로 시작한다. */
export function createInitialStudioProjectPlanning(
  projectId: string,
  createdAt = new Date().toISOString(),
): StudioProjectPlanningState {
  const normalizedProjectId = requireProjectId(projectId);
  if (!Number.isFinite(Date.parse(createdAt))) {
    throw new Error("A valid Studio planning timestamp is required.");
  }
  const seasonId = `${normalizedProjectId}:season-1`;
  const episodeId = `${normalizedProjectId}:episode-1`;
  const season: SeasonPlan = Object.freeze({
    id: `${normalizedProjectId}:season-plan-1`,
    projectId: normalizedProjectId,
    seasonId,
    revision: 1,
    status: "draft",
    title: "시즌 1",
    goal: "",
    plotArc: Object.freeze([]),
    characterArcRefs: Object.freeze([]),
    episodeOrder: Object.freeze([episodeId]),
    targetEpisodeCount: 1,
    releaseStartsAt: null,
    releaseCadenceDays: null,
    budgetCapMinor: null,
    currency: null,
    approvedByAssignmentIds: Object.freeze([]),
    createdAt,
  });
  const firstPlan: EpisodePlanWithSynopsis = Object.freeze({
    id: `${normalizedProjectId}:episode-plan-1`,
    projectId: normalizedProjectId,
    seasonId,
    episodeId,
    episodeNumber: 1,
    revision: 1,
    status: "draft",
    title: "1화",
    logline: "",
    openingHook: "",
    coreConflict: "",
    turningPoints: Object.freeze([]),
    cliffhanger: "",
    characterRefs: Object.freeze([]),
    locationRefs: Object.freeze([]),
    targetCutCount: 0,
    targetScrollHeightPx: 0,
    dialogueDensity: "medium",
    difficulty: 1,
    riskIds: Object.freeze([]),
    narrativeRevisionRef: null,
    approvedByAssignmentIds: Object.freeze([]),
    createdAt,
  });
  return Object.freeze({
    schemaVersion: 1,
    projectId: normalizedProjectId,
    season,
    plans: Object.freeze([firstPlan]),
  });
}

function parseStoredPlanning(raw: string, projectId: string): StudioProjectPlanningState | null {
  try {
    return parseStudioProjectPlanning(JSON.parse(raw) as unknown, projectId);
  } catch {
    return null;
  }
}

export function readStudioProjectPlanning(
  storage: StudioProjectDiagnosticSourceStorage,
  projectId: string,
): StudioProjectPlanningState | null {
  if (!projectId.trim()) return null;
  const raw = storage.getItem(storageKey(projectId));
  return raw === null ? null : parseStoredPlanning(raw, projectId);
}

export function writeStudioProjectPlanning(
  storage: StudioProjectDiagnosticSourceStorage,
  state: StudioProjectPlanningState,
  target?: StudioPlanningEventTarget,
): StudioProjectPlanningState {
  const parsed = parseStudioProjectPlanning(state, state.projectId);
  if (!parsed) throw new Error("A structurally valid project planning state is required.");
  storage.setItem(storageKey(state.projectId), JSON.stringify(parsed));
  target?.dispatchEvent(new CustomEvent(STUDIO_PLANNING_UPDATED_EVENT, {
    detail: parsed,
  }));
  return parsed;
}

/** 저장 키가 없을 때만 첫 회차를 만든다. 읽지 못한 기획은 그대로 둔다. */
export function ensureStudioProjectPlanning(
  storage: StudioProjectDiagnosticSourceStorage,
  projectId: string,
  createdAt = new Date().toISOString(),
): StudioProjectPlanningState {
  const normalizedProjectId = requireProjectId(projectId);
  const raw = storage.getItem(storageKey(normalizedProjectId));
  if (raw !== null) {
    const current = parseStoredPlanning(raw, normalizedProjectId);
    if (!current) throw new Error("기존 회차 기획을 읽지 못해 새 기획을 만들지 않았어요.");
    return current;
  }
  const initial = createInitialStudioProjectPlanning(normalizedProjectId, createdAt);
  writeStudioProjectPlanning(storage, initial);
  return initial;
}

/**
 * 회차 계획 하나를 저장한다. episodeId 로 교체하고, 없으면 시즌 순서 끝에 붙인다.
 * revision 은 저장할 때마다 1 올린다 — 편집 표면의 초안은 로드 시점 revision 을
 * 그대로 들고 있으므로, 여기서 올려야 "저장된 판"과 "편집 중 초안"이 구분된다.
 * 편집을 시작한 기획이 있으면 메모만 바뀌거나 저장본이 사라져도 저장을 중단한다.
 */
export function saveStudioEpisodePlan(
  storage: StudioProjectDiagnosticSourceStorage,
  projectId: string,
  plan: EpisodePlanWithSynopsis,
  target?: StudioPlanningEventTarget,
  expected?: StudioProjectPlanningState,
): StudioProjectPlanningState {
  const normalizedProjectId = requireProjectId(projectId);
  if (plan.projectId !== normalizedProjectId) throw new Error("다른 작품의 회차는 저장하지 않았어요.");
  const current = expected
    ? readStudioProjectPlanning(storage, normalizedProjectId)
    : ensureStudioProjectPlanning(storage, normalizedProjectId);
  if (!current || (expected && JSON.stringify(current) !== JSON.stringify(expected))) {
    throw new Error("편집 중 회차 기획이 바뀌었거나 사라져 저장하지 않았어요.");
  }
  const saved: EpisodePlanWithSynopsis = Object.freeze({
    ...plan,
    revision: plan.revision + 1,
  });
  const exists = current.plans.some((entry) => entry.episodeId === plan.episodeId);
  const plans = exists
    ? current.plans.map((entry) => (entry.episodeId === plan.episodeId ? saved : entry))
    : [...current.plans, saved];
  const season: SeasonPlan = exists || current.season.episodeOrder.includes(plan.episodeId)
    ? current.season
    : Object.freeze({
        ...current.season,
        episodeOrder: Object.freeze([...current.season.episodeOrder, plan.episodeId]),
      });
  return writeStudioProjectPlanning(
    storage,
    Object.freeze({
      ...current,
      season,
      plans: Object.freeze(plans),
    }),
    target,
  );
}

export function studioPlanningStorageKey(projectId: string): string {
  if (!projectId.trim()) throw new Error("Project id is required.");
  return storageKey(projectId);
}
