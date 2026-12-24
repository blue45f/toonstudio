import {
  CAMERA_LABELS_KO,
  COMFY_WORKFLOW_TEMPLATE_IDS,
  COMFY_WORKFLOW_TEMPLATES,
  TIME_LABELS_KO,
  type CameraFramingRule,
  type ComfyWorkflowTemplateId,
  type ScenarioNodeGraphDocument,
  type SceneTimeOfDay,
} from "@toonstudio/contracts/scenario-node-pipeline";

import type { BalloonSafeZoneMaskLayout } from "../ai/studio-comfy-balloon-safezone-mask";
import type { ContiRoundtripTargetStage } from "../ai/studio-conti-layered-roundtrip-bridge";
import { captureScenarioDeviceGuard, commitScenarioDeviceRecord, readScenarioDeviceRecord, readScenarioLegacyValue, scenarioDeviceKey, type ScenarioDeviceGuard } from "./scenario-device-store";

import { resolveJosa } from "@/shared/lib/resolve-josa";

const STORAGE_PREFIX = "toonstudio:scenario-runtime-yield:v1";
const YIELD_EVENT_NAME = "toonstudio:scenario-runtime-yield-changed";
const YIELD_NOTIFICATION_SOURCE = crypto.randomUUID();
const MAX_YIELD_BYTES = 1024 * 1024;
export const MAX_SCENARIO_YIELD_EVENTS = 240;

export type ScenarioRuntimeYieldKind =
  | "comfy-conti"
  | "llm-beat"
  | "director-video"
  | "layered-roundtrip";

export interface ScenarioRuntimeYieldEvent {
  readonly id: string;
  readonly recordedAtIso: string;
  readonly kind: ScenarioRuntimeYieldKind;
  readonly sceneNumber: number;
  readonly targetId: string;
  readonly durationMs: number;
  readonly adopted: boolean;
  readonly failed: boolean;
  readonly templateId?: ComfyWorkflowTemplateId;
  readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
  readonly roundtripTargetStage?: ContiRoundtripTargetStage;
}

export interface RecordScenarioRuntimeYieldInput {
  readonly actorId: string | null;
  readonly projectId: string;
  readonly kind: ScenarioRuntimeYieldKind;
  readonly sceneNumber: number;
  readonly targetId: string;
  readonly durationMs?: number;
  readonly adopted: boolean;
  readonly failed?: boolean;
  readonly templateId?: ComfyWorkflowTemplateId;
  readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
  readonly roundtripTargetStage?: ContiRoundtripTargetStage;
  readonly recordedAtIso?: string;
}

export interface ComfyTemplateYieldRow {
  readonly templateId: ComfyWorkflowTemplateId;
  readonly labelKo: string;
  readonly runs: number;
  readonly adoptions: number;
  readonly failures: number;
  readonly onePassRatePercent: number;
  readonly averageDurationMs: number;
  readonly safeZoneMaskRuns: number;
  readonly roundtripRetouches: number;
}

export interface ScenarioRuntimeYieldSummary {
  readonly totalEvents: number;
  readonly comfyRuns: number;
  readonly comfyAdoptions: number;
  readonly comfyFailures: number;
  readonly comfyOnePassRatePercent: number;
  readonly averageComfyDurationMs: number;
  readonly balloonSafeZoneRuns: number;
  readonly layeredRoundtripCount: number;
  readonly layeredRoundtripRatioPercent: number;
  readonly llmRuns: number;
  readonly llmAdoptions: number;
  readonly videoRuns: number;
  readonly videoAdoptions: number;
  readonly templateRows: readonly ComfyTemplateYieldRow[];
}

export interface SceneKelvinTimelinePoint {
  readonly sceneNumber: number;
  readonly locationName: string;
  readonly timeOfDay: SceneTimeOfDay;
  readonly timeLabelKo: string;
  readonly kelvin: number;
  readonly primaryCamera: CameraFramingRule | null;
  readonly cameraLabelKo: string;
}

export interface ScenarioContinuityDiagnostic {
  readonly id: string;
  readonly severity: "good" | "warn";
  readonly sceneNumbers: readonly number[];
  readonly titleKo: string;
  readonly detailKo: string;
}

export interface ScenarioContinuityReport {
  readonly continuityScore: number;
  readonly kelvinTimeline: readonly SceneKelvinTimelinePoint[];
  readonly diagnostics: readonly ScenarioContinuityDiagnostic[];
}

export interface HybridPipelineReadinessStep {
  readonly stepCode: "01" | "02" | "03";
  readonly titleKo: string;
  readonly ready: boolean;
  readonly detailKo: string;
}

export interface HybridPipelineReadinessReport {
  readonly completedSteps: number;
  readonly totalSteps: 3;
  readonly steps: readonly [
    HybridPipelineReadinessStep,
    HybridPipelineReadinessStep,
    HybridPipelineReadinessStep,
  ];
}

export const SCENE_TIME_KELVIN_MAP: Readonly<Record<SceneTimeOfDay, number>> =
  Object.freeze({
    dawn: 4800,
    day: 5600,
    indoor: 4200,
    sunset: 3400,
    night: 3000,
  });

function sanitizeScopeToken(value: string | null | undefined, fallback: string): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return fallback;
  return trimmed.replace(/[^A-Za-z0-9_-]/gu, "_").slice(0, 80) || fallback;
}

function storageKeyFor(actorId: string | null, projectId: string): string {
  return scenarioDeviceKey(actorId, projectId);
}

function legacyStorageKeyFor(actorId: string | null, projectId: string): string {
  const actorScope = sanitizeScopeToken(actorId, "guest");
  const projScope = sanitizeScopeToken(projectId, "default");
  return `${STORAGE_PREFIX}:${actorScope}:${projScope}`;
}

function notifyYieldListeners(actorId: string | null, projectId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(YIELD_EVENT_NAME, {
      detail: { key: storageKeyFor(actorId, projectId) },
    }),
  );
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(YIELD_EVENT_NAME);
    channel.postMessage({ key: storageKeyFor(actorId, projectId), source: YIELD_NOTIFICATION_SOURCE });
    channel.close();
  }
}

function isComfyTemplateId(value: unknown): value is ComfyWorkflowTemplateId {
  return (
    typeof value === "string" &&
    (COMFY_WORKFLOW_TEMPLATE_IDS as readonly string[]).includes(value)
  );
}

function isValidEvent(raw: unknown): raw is ScenarioRuntimeYieldEvent {
  if (!raw || typeof raw !== "object") return false;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.recordedAtIso !== "string") {
    return false;
  }
  if (
    item.kind !== "comfy-conti" &&
    item.kind !== "llm-beat" &&
    item.kind !== "director-video" &&
    item.kind !== "layered-roundtrip"
  ) {
    return false;
  }
  if (typeof item.sceneNumber !== "number" || !Number.isFinite(item.sceneNumber)) {
    return false;
  }
  if (typeof item.targetId !== "string" || typeof item.durationMs !== "number") {
    return false;
  }
  if (typeof item.adopted !== "boolean" || typeof item.failed !== "boolean") {
    return false;
  }
  if (item.templateId !== undefined && !isComfyTemplateId(item.templateId)) {
    return false;
  }
  return true;
}

function yieldRecord(actorId: string | null, projectId: string, current?: ScenarioDeviceGuard, importLegacy = false) {
  return readScenarioDeviceRecord({
    namespace: "studio-scenario-runtime-yield", key: storageKeyFor(actorId, projectId), maxBytes: MAX_YIELD_BYTES, current,
    legacy: importLegacy ? () => {
      // 이전 치환·절단 키가 다른 계정/작품을 가리킬 수 있으면 자동으로 귀속하지 않는다.
      const unambiguous = /^[A-Za-z0-9-]{1,79}$/u;
      if (actorId === null || !unambiguous.test(actorId) || !unambiguous.test(projectId)) {
        throw new Error("이전 기록의 계정·작품 범위를 확인할 수 없어 가져오지 않았어요. 원본은 보존했어요.");
      }
      return readScenarioLegacyValue(legacyStorageKeyFor(actorId, projectId), MAX_YIELD_BYTES);
    } : undefined,
  });
}

function parseYieldEvents(raw: string | null): readonly ScenarioRuntimeYieldEvent[] {
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isValidEvent)) throw new Error("저장한 제작 기록을 읽지 못했어요. 원문은 보존했어요.");
  return parsed.slice(-MAX_SCENARIO_YIELD_EVENTS);
}

export async function importLegacyScenarioRuntimeYieldEvents(actorId: string | null, projectId: string, current?: ScenarioDeviceGuard): Promise<boolean> {
  const record = await yieldRecord(actorId, projectId, current, true);
  if (record.imported) notifyYieldListeners(actorId, projectId);
  return record.imported;
}

export async function loadScenarioRuntimeYieldEvents(
  actorId: string | null,
  projectId: string,
  current?: ScenarioDeviceGuard,
): Promise<readonly ScenarioRuntimeYieldEvent[]> {
  return parseYieldEvents((await yieldRecord(actorId, projectId, current)).raw);
}

export async function recordScenarioRuntimeYieldEvent(
  input: RecordScenarioRuntimeYieldInput,
  current?: ScenarioDeviceGuard,
): Promise<ScenarioRuntimeYieldEvent> {
  const guard = captureScenarioDeviceGuard(current);
  const safeDuration = Math.max(0, Math.round(input.durationMs ?? 0));
  const safeScene = Math.max(1, Math.trunc(input.sceneNumber || 1));
  const safeTargetId = sanitizeScopeToken(input.targetId, "node");
  const entry: ScenarioRuntimeYieldEvent = {
    id:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `yield_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    recordedAtIso: input.recordedAtIso ?? new Date().toISOString(),
    kind: input.kind,
    sceneNumber: safeScene,
    targetId: safeTargetId,
    durationMs: safeDuration,
    adopted: input.adopted,
    failed: Boolean(input.failed),
    ...(input.templateId ? { templateId: input.templateId } : {}),
    ...(input.balloonSafeZoneLayout
      ? { balloonSafeZoneLayout: input.balloonSafeZoneLayout }
      : {}),
    ...(input.roundtripTargetStage
      ? { roundtripTargetStage: input.roundtripTargetStage }
      : {}),
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const record = await yieldRecord(input.actorId, input.projectId, guard);
    const next = [...parseYieldEvents(record.raw), entry].slice(-MAX_SCENARIO_YIELD_EVENTS);
    if (await commitScenarioDeviceRecord(record, JSON.stringify(next))) {
      notifyYieldListeners(input.actorId, input.projectId);
      return entry;
    }
  }
  throw new Error("다른 탭에서 기록이 바뀌어 이번 제작 기록을 저장하지 못했어요. 생성 결과는 그대로 유지해요.");
}

export async function clearScenarioRuntimeYieldEvents(
  actorId: string | null,
  projectId: string,
  current?: ScenarioDeviceGuard,
): Promise<void> {
  const guard = captureScenarioDeviceGuard(current);
  const record = await yieldRecord(actorId, projectId, guard);
  // 빈 정본 행은 이전 기록의 재이관을 막는다. 새 스냅샷으로 재시도하면 새 기록까지 지워진다.
  if (!(await commitScenarioDeviceRecord(record, "[]"))) {
    throw new Error("다른 탭에서 기록이 바뀌어 지우지 못했어요. 기존 기록은 보존했어요.");
  }
  notifyYieldListeners(actorId, projectId);
}

export function subscribeScenarioRuntimeYield(
  actorId: string | null,
  projectId: string,
  onChange: () => void,
): () => void {
  if (typeof window === "undefined") return () => undefined;
  const expectedKey = storageKeyFor(actorId, projectId);
  const handleCustom = (event: Event): void => {
    const detail = (event as CustomEvent<{ key?: string }>).detail;
    if (!detail?.key || detail.key === expectedKey) onChange();
  };
  const handleStorage = (event: StorageEvent): void => {
    if (!event.key || event.key === legacyStorageKeyFor(actorId, projectId)) onChange();
  };
  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(YIELD_EVENT_NAME) : null;
  if (channel) channel.onmessage = (event: MessageEvent<unknown>) => {
    if (event.data && typeof event.data === "object" && "key" in event.data && event.data.key === expectedKey
      && "source" in event.data && event.data.source !== YIELD_NOTIFICATION_SOURCE) onChange();
  };
  window.addEventListener(YIELD_EVENT_NAME, handleCustom);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(YIELD_EVENT_NAME, handleCustom);
    window.removeEventListener("storage", handleStorage);
    channel?.close();
  };
}

function roundPercent(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

export function computeScenarioRuntimeYieldSummary(
  events: readonly ScenarioRuntimeYieldEvent[],
): ScenarioRuntimeYieldSummary {
  const comfyEvents = events.filter((item) => item.kind === "comfy-conti");
  const roundtripEvents = events.filter(
    (item) => item.kind === "layered-roundtrip",
  );
  const llmEvents = events.filter((item) => item.kind === "llm-beat");
  const videoEvents = events.filter((item) => item.kind === "director-video");

  const comfyRuns = comfyEvents.length;
  const comfyAdoptions = comfyEvents.filter((item) => item.adopted).length;
  const comfyFailures = comfyEvents.filter((item) => item.failed).length;
  const totalComfyMs = comfyEvents.reduce((sum, item) => sum + item.durationMs, 0);
  const balloonSafeZoneRuns = comfyEvents.filter(
    (item) =>
      item.balloonSafeZoneLayout !== undefined &&
      item.balloonSafeZoneLayout !== "none",
  ).length;
  const layeredRoundtripCount = roundtripEvents.length;

  const templateRows: ComfyTemplateYieldRow[] = COMFY_WORKFLOW_TEMPLATE_IDS.map(
    (templateId) => {
      const matching = comfyEvents.filter(
        (item) => item.templateId === templateId,
      );
      const adoptions = matching.filter((item) => item.adopted).length;
      const failures = matching.filter((item) => item.failed).length;
      const durationSum = matching.reduce((sum, item) => sum + item.durationMs, 0);
      const safeZoneMaskRuns = matching.filter(
        (item) =>
          item.balloonSafeZoneLayout !== undefined &&
          item.balloonSafeZoneLayout !== "none",
      ).length;
      const roundtripRetouches = roundtripEvents.filter(
        (item) => item.templateId === templateId,
      ).length;
      return {
        templateId,
        labelKo: COMFY_WORKFLOW_TEMPLATES[templateId].labelKo,
        runs: matching.length,
        adoptions,
        failures,
        onePassRatePercent: roundPercent(adoptions, matching.length),
        averageDurationMs:
          matching.length > 0 ? Math.round(durationSum / matching.length) : 0,
        safeZoneMaskRuns,
        roundtripRetouches,
      };
    },
  );

  return {
    totalEvents: events.length,
    comfyRuns,
    comfyAdoptions,
    comfyFailures,
    comfyOnePassRatePercent: roundPercent(comfyAdoptions, comfyRuns),
    averageComfyDurationMs:
      comfyRuns > 0 ? Math.round(totalComfyMs / comfyRuns) : 0,
    balloonSafeZoneRuns,
    layeredRoundtripCount,
    layeredRoundtripRatioPercent: roundPercent(
      layeredRoundtripCount,
      Math.max(comfyAdoptions, layeredRoundtripCount),
    ),
    llmRuns: llmEvents.length,
    llmAdoptions: llmEvents.filter((item) => item.adopted).length,
    videoRuns: videoEvents.length,
    videoAdoptions: videoEvents.filter((item) => item.adopted).length,
    templateRows,
  };
}

export function inspectScenarioContinuityDiagnostics(
  graph: ScenarioNodeGraphDocument,
): ScenarioContinuityReport {
  const ordered = [...graph.scenes].sort(
    (left, right) => left.sceneNumber - right.sceneNumber,
  );
  const kelvinTimeline: SceneKelvinTimelinePoint[] = ordered.map((scene) => {
    const primaryCamera = scene.cuts[0]?.cameraRule ?? null;
    return {
      sceneNumber: scene.sceneNumber,
      locationName: scene.locationName,
      timeOfDay: scene.timeOfDay,
      timeLabelKo: TIME_LABELS_KO[scene.timeOfDay],
      kelvin: SCENE_TIME_KELVIN_MAP[scene.timeOfDay],
      primaryCamera,
      cameraLabelKo: primaryCamera
        ? CAMERA_LABELS_KO[primaryCamera]
        : "기본 구도",
    };
  });

  const diagnostics: ScenarioContinuityDiagnostic[] = [];
  let penalty = 0;

  for (let index = 1; index < kelvinTimeline.length; index += 1) {
    const prev = kelvinTimeline[index - 1];
    const curr = kelvinTimeline[index];
    if (!prev || !curr) continue;
    const kelvinDelta = Math.abs(curr.kelvin - prev.kelvin);
    const sameLocation =
      prev.locationName.trim().toLowerCase() ===
      curr.locationName.trim().toLowerCase();

    if (kelvinDelta >= 2200) {
      penalty += sameLocation ? 18 : 10;
      diagnostics.push({
        id: `kelvin-jump-${prev.sceneNumber}-${curr.sceneNumber}`,
        severity: "warn",
        sceneNumbers: [prev.sceneNumber, curr.sceneNumber],
        titleKo: `씬 #${prev.sceneNumber} → #${curr.sceneNumber} 색온도 급변 (${prev.kelvin}K → ${curr.kelvin}K)`,
        detailKo: sameLocation
          ? `동일 공간(${curr.locationName})에서 ${prev.timeLabelKo} 조명이 ${curr.timeLabelKo} 조명으로 직결돼요. 전환 컷이나 무드 팔레트 보정을 권장해요.`
          : resolveJosa(`${prev.timeLabelKo}(${prev.kelvin}K)에서 ${curr.timeLabelKo}(${curr.kelvin}K)(으)로 넘어가므로 배경 톤 연결 컷을 확인해 주세요.`),
      });
    }

    if (
      prev.primaryCamera === "wide-landscape-establishing" &&
      curr.primaryCamera === "extreme-closeup"
    ) {
      penalty += 8;
      diagnostics.push({
        id: `camera-jump-${prev.sceneNumber}-${curr.sceneNumber}`,
        severity: "warn",
        sceneNumbers: [prev.sceneNumber, curr.sceneNumber],
        titleKo: `씬 #${prev.sceneNumber} → #${curr.sceneNumber} 카메라 거리 급접근`,
        detailKo:
          "원경 설정 컷에서 극단 클로즈업으로 바로 점프해요. 시선 유도용 중간 바스트 컷이나 여백 마스크 확인을 권장해요.",
      });
    }
  }

  for (let index = 2; index < kelvinTimeline.length; index += 1) {
    const a = kelvinTimeline[index - 2];
    const b = kelvinTimeline[index - 1];
    const c = kelvinTimeline[index];
    if (
      a?.primaryCamera &&
      a.primaryCamera === b?.primaryCamera &&
      b.primaryCamera === c?.primaryCamera
    ) {
      penalty += 8;
      diagnostics.push({
        id: `camera-monotony-${a.sceneNumber}-${c.sceneNumber}`,
        severity: "warn",
        sceneNumbers: [a.sceneNumber, b.sceneNumber, c.sceneNumber],
        titleKo: `씬 #${a.sceneNumber}~#${c.sceneNumber} 동일 구도 3연속 반복`,
        detailKo: `${a.cameraLabelKo} 구도가 3개 씬 연속 유지돼 스크롤 리듬이 평탄해질 수 있어요.`,
      });
    }
  }

  if (diagnostics.length === 0) {
    diagnostics.push({
      id: "continuity-clean",
      severity: "good",
      sceneNumbers: kelvinTimeline.map((item) => item.sceneNumber),
      titleKo: "씬 간 색온도·카메라 호흡 안정",
      detailKo:
        "인접 씬의 시간대 색온도와 카메라 프레이밍 전환이 자연스럽게 이어져 있어요.",
    });
  }

  return {
    continuityScore: Math.max(40, 100 - penalty),
    kelvinTimeline,
    diagnostics,
  };
}

export function evaluateHybridPipelineReadiness(input: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly comfyTemplateId: ComfyWorkflowTemplateId;
  readonly comfyGuideImageName: string;
  readonly comfyFaceRefImageName: string;
  readonly hasStagedGuide: boolean;
  readonly hasStagedFace: boolean;
  readonly renderedCutCount: number;
  readonly layeredRoundtripCount: number;
}): HybridPipelineReadinessReport {
  const totalCuts = input.graph.scenes.reduce(
    (sum, scene) => sum + scene.cuts.length,
    0,
  );
  const step1Ready = input.graph.scenes.length > 0 && totalCuts > 0;
  const hasGuide =
    Boolean(input.comfyGuideImageName.trim()) || input.hasStagedGuide;
  const hasFace =
    Boolean(input.comfyFaceRefImageName.trim()) || input.hasStagedFace;
  const step2Ready =
    (input.comfyTemplateId === "controlnet-ipadapter-hybrid" &&
      hasGuide &&
      hasFace) ||
    (input.comfyTemplateId === "controlnet-lineart" && hasGuide) ||
    (input.comfyTemplateId === "ipadapter-faceid" && hasFace);
  const step3Ready =
    input.renderedCutCount > 0 || input.layeredRoundtripCount > 0;

  const steps: readonly [
    HybridPipelineReadinessStep,
    HybridPipelineReadinessStep,
    HybridPipelineReadinessStep,
  ] = [
    {
      stepCode: "01",
      titleKo: "시드·노드 적재",
      ready: step1Ready,
      detailKo: step1Ready
        ? `${input.graph.scenes.length}개 씬 · ${totalCuts}컷 프롬프트 준비됨`
        : "시나리오 씬과 콘티 컷을 먼저 생성해 주세요",
    },
    {
      stepCode: "02",
      titleKo: "선화·얼굴 가이드 잠금",
      ready: step2Ready,
      detailKo: step2Ready
        ? `${COMFY_WORKFLOW_TEMPLATES[input.comfyTemplateId].labelKo} 입력 연결됨`
        : "2D·3D 선화 가이드 또는 캐릭터 시트를 업로드해 고정해 주세요",
    },
    {
      stepCode: "03",
      titleKo: "2D 역전송·레시피 박제",
      ready: step3Ready,
      detailKo: step3Ready
        ? `렌더 ${input.renderedCutCount}컷 · 2D 역전송 ${input.layeredRoundtripCount}회 기록됨`
        : "렌더 완료 콘티를 2D 작화대로 보내 시드·체크포인트를 박제해 주세요",
    },
  ];

  return {
    completedSteps: steps.filter((step) => step.ready).length,
    totalSteps: 3,
    steps,
  };
}

function escapeCsvCell(raw: string | number | boolean): string {
  const str = String(raw);
  const safeFormula = /^[=+\-@]/u.test(str) ? `'${str}` : str;
  if (/[",\r\n]/u.test(safeFormula)) {
    return `"${safeFormula.replace(/"/gu, '""')}"`;
  }
  return safeFormula;
}

export function serializeScenarioRuntimeYieldCsv(input: {
  readonly projectId: string;
  readonly events: readonly ScenarioRuntimeYieldEvent[];
}): string {
  const safeProject = sanitizeScopeToken(input.projectId, "project");
  const summary = computeScenarioRuntimeYieldSummary(input.events);
  const rows: string[] = [
    [
      "section",
      "project_id",
      "kind_or_template",
      "scene_number",
      "target_id",
      "adopted_or_rate",
      "failed_count",
      "duration_ms",
      "safe_zone_layout",
      "roundtrip_stage_or_count",
      "recorded_at_iso",
    ].join(","),
  ];

  for (const row of summary.templateRows) {
    rows.push(
      [
        "template_summary",
        safeProject,
        row.templateId,
        0,
        `runs_${row.runs}`,
        `${row.onePassRatePercent}%`,
        row.failures,
        row.averageDurationMs,
        `safezone_${row.safeZoneMaskRuns}`,
        `roundtrip_${row.roundtripRetouches}`,
        "",
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }

  for (const item of input.events) {
    rows.push(
      [
        "event",
        safeProject,
        item.templateId ? `${item.kind}:${item.templateId}` : item.kind,
        item.sceneNumber,
        item.targetId,
        item.adopted,
        item.failed ? 1 : 0,
        item.durationMs,
        item.balloonSafeZoneLayout ?? "none",
        item.roundtripTargetStage ?? "",
        item.recordedAtIso,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }

  return `\uFEFF${rows.join("\r\n")}\r\n`;
}
