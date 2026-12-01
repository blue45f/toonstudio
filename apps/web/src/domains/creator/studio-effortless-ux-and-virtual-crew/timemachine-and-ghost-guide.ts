/**
 * ToonStudio Track-11 되돌리기 공포 0% 비파괴 타임머신 스크러버 · 첫 도구 3초 고스트 가이드.
 *
 * - 체크포인트는 parentId 기반 비파괴 분기 계보를 유지하며 append 시 기존 순서를 재정렬하지 않는다.
 * - "10분 전" 점프는 targetTs 이하의 마지막 체크포인트(없으면 0번)를 선택해 최신 헤드로 튀지 않는다.
 * - 고스트 가이드는 비유한 경과 시간(NaN/Infinity)을 완료로 fail-closed 처리하고
 *   Object.hasOwn 조회로 프로토타입 오염 키(constructor/toString/__proto__)를 차단한다.
 */

import { deepFreeze } from "./effortless-ux-catalogs";
import type {
  FirstUseGhostGuideInput,
  FirstUseGhostGuideState,
  TimeMachineCheckpoint,
  TimeMachineCheckpointInput,
  TimeMachineScrubResult,
  TimeMachineScrubTarget,
  TimeMachineTimeline,
} from "./effortless-ux-types";
import {
  clampFiniteNumber,
  sanitizeNonNegativeInt,
} from "./intent-start-jargon-and-radial-ring";

export const GHOST_GUIDE_DURATION_MS = 3000 as const;
const GHOST_GUIDE_FADE_START_MS = 2400;
const TEN_MINUTES_MS = 10 * 60 * 1000;

/** 결정론적 로컬 스냅샷 식별 해시(FNV-1a 32-bit 2중 혼합, 외부 의존성 0건). */
export function computeLocalSnapshotHash(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < seed.length; i += 1) {
    const code = seed.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `snap-${part1}${part2}`;
}

interface TimelineLookupMeta {
  readonly tenMinuteAgoIndex: number;
  readonly idToIndex: ReadonlyMap<string, number>;
}

const TIMELINE_META_CACHE = new WeakMap<TimeMachineTimeline, TimelineLookupMeta>();

/** targetTs(헤드 - 10분) 이하의 마지막 체크포인트를 반환해 동점·공백에서도 헤드 오착을 막는다. */
function computeTenMinuteAgoIndex(checkpoints: readonly TimeMachineCheckpoint[]): number {
  if (checkpoints.length <= 1) return 0;
  const headTs = checkpoints[checkpoints.length - 1].timestampMs;
  const targetTs = headTs - TEN_MINUTES_MS;
  let idx = 0;
  for (let i = 0; i < checkpoints.length; i += 1) {
    if (checkpoints[i].timestampMs <= targetTs) {
      idx = i;
    } else {
      break;
    }
  }
  return idx;
}

function buildTimelineMeta(checkpoints: readonly TimeMachineCheckpoint[]): TimelineLookupMeta {
  const idToIndex = new Map<string, number>();
  for (let i = 0; i < checkpoints.length; i += 1) {
    idToIndex.set(checkpoints[i].id, i);
  }
  return Object.freeze({
    tenMinuteAgoIndex: computeTenMinuteAgoIndex(checkpoints),
    idToIndex,
  });
}

function getOrComputeTimelineMeta(timeline: TimeMachineTimeline): TimelineLookupMeta {
  const cached = TIMELINE_META_CACHE.get(timeline);
  if (cached) return cached;
  const computed = buildTimelineMeta(timeline.checkpoints);
  TIMELINE_META_CACHE.set(timeline, computed);
  return computed;
}

function sanitizeCheckpoint(
  raw: TimeMachineCheckpointInput,
  fallbackIndex: number,
  overrideTimestampMs?: number,
  resolvedParentId?: string | null,
): TimeMachineCheckpoint {
  const timestampMs =
    typeof overrideTimestampMs === "number" && Number.isFinite(overrideTimestampMs)
      ? Math.max(0, Math.floor(overrideTimestampMs))
      : sanitizeNonNegativeInt(raw.timestampMs, fallbackIndex * 60_000);
  const layerRevision = sanitizeNonNegativeInt(raw.layerRevision, fallbackIndex);
  const id =
    typeof raw.id === "string" && raw.id.trim().length > 0
      ? raw.id.trim()
      : `cp-${fallbackIndex}`;
  const labelKo =
    typeof raw.labelKo === "string" && raw.labelKo.trim().length > 0
      ? raw.labelKo.trim()
      : `체크포인트 ${fallbackIndex + 1}`;
  const canvasPreviewNoteKo =
    typeof raw.canvasPreviewNoteKo === "string" && raw.canvasPreviewNoteKo.trim().length > 0
      ? raw.canvasPreviewNoteKo.trim()
      : labelKo;
  const snapshotHash =
    typeof raw.snapshotHash === "string" && raw.snapshotHash.trim().length > 0
      ? raw.snapshotHash.trim()
      : computeLocalSnapshotHash(`${id}:${timestampMs}:${layerRevision}`);
  const parentId =
    resolvedParentId !== undefined
      ? resolvedParentId
      : typeof raw.parentId === "string" && raw.parentId.trim().length > 0
        ? raw.parentId.trim()
        : null;

  return Object.freeze({
    id,
    timestampMs,
    labelKo,
    actionKind: raw.actionKind,
    layerRevision,
    snapshotHash,
    canvasPreviewNoteKo,
    parentId,
  });
}

/**
 * 되돌리기 공포 0% 비파괴 타임머신 타임라인을 생성한다.
 * 체크포인트가 비어 있어도 안전한 시작 체크포인트를 자동 구성한다.
 */
export function createTimeMachineTimeline(
  checkpoints: readonly TimeMachineCheckpointInput[],
): TimeMachineTimeline {
  const rawList: readonly TimeMachineCheckpointInput[] =
    Array.isArray(checkpoints) && checkpoints.length > 0
      ? checkpoints
      : [
          {
            id: "cp-initial",
            timestampMs: 0,
            labelKo: "작업 시작 체크포인트",
            actionKind: "autosave" as const,
            layerRevision: 0,
            snapshotHash: computeLocalSnapshotHash("cp-initial:0:0"),
            canvasPreviewNoteKo: "초기 빈 캔버스 상태",
            parentId: null,
          },
        ];

  const preliminary = rawList.map((cp, idx) => ({
    raw: cp,
    sanitized: sanitizeCheckpoint(cp, idx),
  }));
  preliminary.sort((a, b) => a.sanitized.timestampMs - b.sanitized.timestampMs);

  const linked: TimeMachineCheckpoint[] = [];
  for (let i = 0; i < preliminary.length; i += 1) {
    const item = preliminary[i];
    const explicitParent = item.raw.parentId;
    const parentId =
      explicitParent !== undefined
        ? typeof explicitParent === "string" && explicitParent.trim().length > 0
          ? explicitParent.trim()
          : null
        : i === 0
          ? null
          : linked[i - 1].id;
    linked.push(
      Object.freeze({
        ...item.sanitized,
        parentId,
      }),
    );
  }

  const sorted = Object.freeze(linked);
  const headIndex = sorted.length - 1;
  const timeline: TimeMachineTimeline = Object.freeze({
    checkpoints: sorted,
    activeIndex: headIndex,
    headIndex,
    nonDestructiveBranching: true,
  });
  TIMELINE_META_CACHE.set(timeline, buildTimelineMeta(sorted));
  return timeline;
}

/**
 * 기존 미래 체크포인트를 지우거나 재정렬하지 않고 새 체크포인트를 끝에 직접 추가한다.
 * parentId는 현재 activeIndex 체크포인트를 가리켜 비파괴 분기 계보를 보존한다.
 */
export function appendTimeMachineCheckpoint(
  timeline: TimeMachineTimeline,
  checkpoint: TimeMachineCheckpointInput,
): TimeMachineTimeline {
  const baseTimeline =
    Array.isArray(timeline?.checkpoints) && timeline.checkpoints.length > 0
      ? timeline
      : createTimeMachineTimeline([]);
  const list = baseTimeline.checkpoints;
  const maxIdx = list.length - 1;
  const safeActiveIdx = Math.round(
    clampFiniteNumber(baseTimeline.activeIndex, 0, maxIdx, maxIdx),
  );
  const head = list[maxIdx];
  const activeParent = list[safeActiveIdx];

  const monotonicTs =
    typeof checkpoint.timestampMs === "number" && Number.isFinite(checkpoint.timestampMs)
      ? Math.max(Math.floor(checkpoint.timestampMs), head.timestampMs)
      : head.timestampMs;

  const resolvedParentId =
    checkpoint.parentId !== undefined
      ? typeof checkpoint.parentId === "string" && checkpoint.parentId.trim().length > 0
        ? checkpoint.parentId.trim()
        : null
      : activeParent.id;

  const nextCheckpoint = sanitizeCheckpoint(
    checkpoint,
    list.length,
    monotonicTs,
    resolvedParentId,
  );
  const nextList = Object.freeze([...list, nextCheckpoint]);
  const nextHead = nextList.length - 1;
  const nextTimeline: TimeMachineTimeline = Object.freeze({
    checkpoints: nextList,
    activeIndex: nextHead,
    headIndex: nextHead,
    nonDestructiveBranching: true,
  });
  TIMELINE_META_CACHE.set(nextTimeline, buildTimelineMeta(nextList));
  return nextTimeline;
}

/**
 * 슬라이더 비율(0..1), 직전 점프(parentId 추적), 10분 전 점프, 직접 인덱스로 O(1) 비파괴 복구를 수행한다.
 * 과거 시점으로 이동해도 이후 작업 이력은 단 한 건도 삭제되지 않는다.
 */
export function scrubTimeMachineSnapshot(
  timeline: TimeMachineTimeline,
  target: TimeMachineScrubTarget,
): TimeMachineScrubResult {
  const safeTimeline =
    Array.isArray(timeline?.checkpoints) && timeline.checkpoints.length > 0
      ? timeline
      : createTimeMachineTimeline([]);
  const list = safeTimeline.checkpoints;
  const maxIndex = Math.max(0, list.length - 1);
  const safeActiveIndex = Math.round(
    clampFiniteNumber(safeTimeline.activeIndex, 0, maxIndex, maxIndex),
  );
  const meta = getOrComputeTimelineMeta(safeTimeline);

  let selectedIndex: number;
  if (target.mode === "ratio") {
    const ratio = clampFiniteNumber(target.ratio, 0, 1, 1);
    selectedIndex = Math.round(ratio * maxIndex);
  } else if (target.mode === "step-back") {
    const current = list[safeActiveIndex];
    if (current.parentId !== null) {
      const parentIdx = meta.idToIndex.get(current.parentId);
      selectedIndex =
        typeof parentIdx === "number" && parentIdx >= 0 && parentIdx <= maxIndex
          ? parentIdx
          : Math.max(0, safeActiveIndex - 1);
    } else {
      selectedIndex = Math.max(0, safeActiveIndex - 1);
    }
  } else if (target.mode === "jump-10-min-ago") {
    selectedIndex = Math.max(0, Math.min(maxIndex, meta.tenMinuteAgoIndex));
  } else {
    selectedIndex = Math.round(clampFiniteNumber(target.index, 0, maxIndex, maxIndex));
  }

  const selectedCheckpoint = list[selectedIndex];
  const headCheckpoint = list[maxIndex];
  const normalizedRatio = maxIndex === 0 ? 1 : Number((selectedIndex / maxIndex).toFixed(3));
  const elapsedMinutesFromHead = Number(
    Math.max(0, (headCheckpoint.timestampMs - selectedCheckpoint.timestampMs) / 60_000).toFixed(1),
  );

  const nextTimeline: TimeMachineTimeline = Object.freeze({
    checkpoints: list,
    activeIndex: selectedIndex,
    headIndex: maxIndex,
    nonDestructiveBranching: true,
  });
  TIMELINE_META_CACHE.set(nextTimeline, meta);

  const statusSummaryKo =
    selectedIndex === maxIndex
      ? `최신 상태 · ${selectedCheckpoint.labelKo} (이력 ${list.length}건 보존)`
      : `${elapsedMinutesFromHead}분 전 시점 미리보기 · ${selectedCheckpoint.labelKo} (원본 이력 ${list.length}건 손실 없음)`;

  return Object.freeze({
    timeline: nextTimeline,
    selectedCheckpoint,
    selectedIndex,
    normalizedRatio,
    elapsedMinutesFromHead,
    originalHistoryPreserved: true,
    lookupComplexity: "O(1)",
    statusSummaryKo,
  });
}

interface GhostGuideCopy {
  readonly headlineKo: string;
  readonly gestureCueKo: string;
}

const DEFAULT_GHOST_GUIDE_COPY: GhostGuideCopy = deepFreeze({
  headlineKo: "가볍게 한 번 눌러 바로 시작해 보세요",
  gestureCueKo: "두 손가락 탭으로 언제든 되돌릴 수 있습니다.",
});

export const GHOST_GUIDE_COPY_BY_TOOL: Readonly<Record<string, GhostGuideCopy>> = deepFreeze({
  "tool-pen": {
    headlineKo: "그대로 선을 그어 보세요",
    gestureCueKo: "두 손가락 탭으로 언제든 방금 선을 되돌립니다.",
  },
  "tool-gap-fill": {
    headlineKo: "선 안쪽을 한 번만 톡 찍으세요",
    gestureCueKo: "작은 선화 틈새는 자동으로 막고 채워집니다.",
  },
  "tool-balloon-add": {
    headlineKo: "대사를 입력할 위치를 가볍게 눌러 보세요",
    gestureCueKo: "말풍선 크기와 어절 줄바꿈이 자동으로 맞춰집니다.",
  },
  "radial-ring": {
    headlineKo: "펜 버튼을 길게 눌러 4방향 퀵 링을 여세요",
    gestureCueKo: "손가락 반경 안에서 자주 쓰는 4가지 동작만 바로 고릅니다.",
  },
  "solo-crew-delegate": {
    headlineKo: "가상 팀원 제안은 적용 전까지 원본을 건드리지 않습니다",
    gestureCueKo: "결과를 보고 적용 또는 되돌리기만 누르세요.",
  },
  "solo-timemachine": {
    headlineKo: "슬라이더를 끌어 과거 작업 시점을 미리 보세요",
    gestureCueKo: "뒤로 돌아가도 최신 작업 기록은 사라지지 않습니다.",
  },
});

const GHOST_GUIDE_SHORT_ALIASES: Readonly<Record<string, string>> = deepFreeze({
  pen: "tool-pen",
  "gap-fill": "tool-gap-fill",
  balloon: "tool-balloon-add",
  "balloon-add": "tool-balloon-add",
  "virtual-crew": "solo-crew-delegate",
  "crew-delegate": "solo-crew-delegate",
  timemachine: "solo-timemachine",
});

function lookupGhostGuideCopy(toolId: string): GhostGuideCopy {
  if (Object.hasOwn(GHOST_GUIDE_COPY_BY_TOOL, toolId)) {
    return GHOST_GUIDE_COPY_BY_TOOL[toolId];
  }
  if (Object.hasOwn(GHOST_GUIDE_SHORT_ALIASES, toolId)) {
    const mapped = GHOST_GUIDE_SHORT_ALIASES[toolId];
    if (Object.hasOwn(GHOST_GUIDE_COPY_BY_TOOL, mapped)) {
      return GHOST_GUIDE_COPY_BY_TOOL[mapped];
    }
  }
  const stripped = toolId.replace(/^(?:tool|solo|pro)-/u, "");
  if (Object.hasOwn(GHOST_GUIDE_SHORT_ALIASES, stripped)) {
    const mapped = GHOST_GUIDE_SHORT_ALIASES[stripped];
    if (Object.hasOwn(GHOST_GUIDE_COPY_BY_TOOL, mapped)) {
      return GHOST_GUIDE_COPY_BY_TOOL[mapped];
    }
  }
  return DEFAULT_GHOST_GUIDE_COPY;
}

/**
 * 첫 도구 사용 시 3초(3000ms) 동안만 차분하게 안내하고 자동으로 사라지는 고스트 가이드 상태 머신.
 * 비유한 경과 시간(NaN/Infinity)은 완료 상태로 안전하게 닫는다(fail-closed).
 */
export function resolveFirstUseGhostGuide(
  input: FirstUseGhostGuideInput,
): FirstUseGhostGuideState {
  const toolId =
    typeof input.toolId === "string" && input.toolId.trim().length > 0
      ? input.toolId.trim()
      : "tool-pen";
  const copy = lookupGhostGuideCopy(toolId);
  const prefersReducedMotion = Boolean(input.prefersReducedMotion);

  if (input.hasUsedToolBefore || input.manuallyDismissed) {
    return Object.freeze({
      toolId,
      visible: false,
      phase: "dismissed",
      durationMs: GHOST_GUIDE_DURATION_MS,
      remainingMs: 0,
      headlineKo: copy.headlineKo,
      gestureCueKo: copy.gestureCueKo,
      prefersReducedMotion,
    });
  }

  // NaN, Infinity, -Infinity 등 비유한 시간은 영구 노출을 막기 위해 완료(completed)로 fail-closed 처리한다.
  if (
    typeof input.elapsedMs !== "number" ||
    !Number.isFinite(input.elapsedMs) ||
    input.elapsedMs >= GHOST_GUIDE_DURATION_MS
  ) {
    return Object.freeze({
      toolId,
      visible: false,
      phase: "completed",
      durationMs: GHOST_GUIDE_DURATION_MS,
      remainingMs: 0,
      headlineKo: copy.headlineKo,
      gestureCueKo: copy.gestureCueKo,
      prefersReducedMotion,
    });
  }

  const safeElapsedMs = Math.max(0, input.elapsedMs);
  const remainingMs = Math.max(0, Math.round(GHOST_GUIDE_DURATION_MS - safeElapsedMs));
  const phase =
    !prefersReducedMotion && safeElapsedMs >= GHOST_GUIDE_FADE_START_MS
      ? "fading"
      : "active-ghost";

  return Object.freeze({
    toolId,
    visible: true,
    phase,
    durationMs: GHOST_GUIDE_DURATION_MS,
    remainingMs,
    headlineKo: copy.headlineKo,
    gestureCueKo: copy.gestureCueKo,
    prefersReducedMotion,
  });
}
