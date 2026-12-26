// ── 데이터 모델 & 공유 상수 ──────────────────────────────────────────

export interface AnimCelRef {
  /** 셀이 가리키는 그림 소스. page = 원고 페이지, frame = 기존 frame-animation 프레임 id, asset = IR 셀/소재 */
  readonly kind: "page" | "frame" | "asset";
  readonly id: string;
  readonly label: string;
}

export interface AnimCelClip {
  readonly id: string;
  readonly cel: AnimCelRef;
  /** 타임라인 전역 프레임 기준 시작 (0-based) */
  readonly startFrame: number;
  /** 노출 길이 (프레임 수, 1 이상). 같은 셀을 늘이거나(hold) 반복 배치하는 단위 */
  readonly durationFrames: number;
}

export interface AnimTimelineTrack {
  readonly id: string;
  readonly name: string;
  readonly clips: readonly AnimCelClip[];
  readonly muted?: boolean;
}

export interface AnimTimeline {
  readonly id: string;
  readonly name: string;
  readonly fps: number;
  /** 타임라인 전체 길이 (프레임 수). 클립이 이 길이를 넘으면 검증 오류 */
  readonly lengthFrames: number;
  readonly tracks: readonly AnimTimelineTrack[];
}

export interface AnimTimelineSet {
  readonly timelines: readonly AnimTimeline[];
  readonly activeTimelineId: string;
}

export const ANIM_TIMELINE_LIMITS = {
  maxTimelines: 8,
  maxTracksPerTimeline: 16,
  maxClipsPerTrack: 512,
  minFps: 1,
  maxFps: 60,
  maxLengthFrames: 60 * 60 * 30, // 30분 @60fps 상한 (메모리 가드)
} as const;

/** 새 타임라인 기본 길이 — studio-anim-tracks의 DEFAULT_TIMELINE_FRAME_COUNT와 같은 24(12fps 기준 2초). */
export const DEFAULT_ANIM_TIMELINE_LENGTH_FRAMES = 24;
export const DEFAULT_ANIM_TIMELINE_NAME = "타임라인 1";
export const DEFAULT_ANIM_TRACK_NAME = "레이어 1";

export function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function normalizeTimelineName(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.replace(/\s+/gu, " ").trim().slice(0, 80);
  return trimmed || fallback;
}

/** 집합 안에서 겹치지 않는 이름. base가 비어 있으면 "타임라인", 겹치면 "이름 2", "이름 3"… */
export function uniqueTimelineName(set: AnimTimelineSet, base: string, excludeId?: string): string {
  const wanted = normalizeTimelineName(base, "타임라인");
  const taken = new Set(
    set.timelines.filter((t) => t.id !== excludeId).map((t) => t.name),
  );
  if (!taken.has(wanted)) return wanted;
  for (let suffix = 2; suffix <= ANIM_TIMELINE_LIMITS.maxTimelines + 1; suffix += 1) {
    const candidate = `${wanted} ${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return wanted;
}

/** 전역 프레임에서 트랙이 보여야 할 클립. 겹침이 있으면 시작이 늦은(위에 배치된) 클립이 이긴다. */
export function clipAtFrame(track: AnimTimelineTrack, frame: number): AnimCelClip | null {
  let winner: AnimCelClip | null = null;
  for (const clip of track.clips) {
    if (frame >= clip.startFrame && frame < clip.startFrame + clip.durationFrames) {
      if (!winner || clip.startFrame >= winner.startFrame) winner = clip;
    }
  }
  return winner;
}

// ── IR(AnimationGraph) 정합 ────────────────────────────────────────────

/**
 * packages/studio-project-model AnimationGraphIR와 구조적으로 동일한 그래프 모양.
 * exposures는 "노출이 바뀌는 프레임"에만 찍는다(IR resolveExposedCel의 hold 의미론:
 * 해당 프레임 이하 가장 최근 노출이 이긴다). 빈 구간은 celId:null 노출로 닫는다.
 */
export interface AnimationGraphShape {
  version: 1;
  fps: number;
  durationFrames: number;
  levels: { id: string; name: string; cels: { id: string; label: string }[] }[];
  exposures: { frame: number; levelId: string; celId: string | null }[];
  camera: { x: never[]; y: never[]; scale: never[]; rotationDeg: never[] };
  audio: never[];
}

/** 타임라인 → AnimationGraph 모양. resolveTimelineFrame 결과와 프레임 단위로 일치한다. */
export function timelineToAnimationGraph(timeline: AnimTimeline): AnimationGraphShape {
  const levels = timeline.tracks.map((track) => {
    const seen = new Set<string>();
    const cels: { id: string; label: string }[] = [];
    for (const clip of track.clips) {
      if (seen.has(clip.cel.id)) continue;
      seen.add(clip.cel.id);
      cels.push({ id: clip.cel.id, label: clip.cel.label });
    }
    return { id: track.id, name: track.name, cels };
  });
  const exposures: AnimationGraphShape["exposures"] = [];
  for (const track of timeline.tracks) {
    let current: string | null | undefined;
    for (let frame = 0; frame < timeline.lengthFrames; frame += 1) {
      const celId = track.muted ? null : clipAtFrame(track, frame)?.cel.id ?? null;
      if (current === undefined || celId !== current) {
        exposures.push({ frame, levelId: track.id, celId });
        current = celId;
      }
    }
  }
  return {
    version: 1,
    fps: timeline.fps,
    durationFrames: timeline.lengthFrames,
    levels,
    exposures,
    camera: { x: [], y: [], scale: [], rotationDeg: [] },
    audio: [],
  };
}

/**
 * AnimationGraph 모양 → 타임라인 1개. 노출(hold 의미론)을 구간 클립으로 되접는다:
 * celId가 바뀌는 지점마다 이전 클립을 닫고, null 구간은 클립 없이 비운다.
 * IR 셀은 scene node 참조라 kind:"asset"으로 둔다. 순수.
 */
export function fromAnimationGraph(
  graph: {
    fps: number;
    durationFrames: number;
    levels: readonly { id: string; name: string; cels: readonly { id: string; label: string }[] }[];
    exposures: readonly { frame: number; levelId: string; celId: string | null }[];
  },
  init: { timelineId: string; name?: string; makeClipId: (levelId: string, index: number) => string },
): AnimTimeline {
  const tracks: AnimTimelineTrack[] = graph.levels.map((level) => {
    const labelByCelId = new Map(level.cels.map((cel) => [cel.id, cel.label]));
    const sorted = graph.exposures
      .filter((e) => e.levelId === level.id)
      .sort((a, b) => a.frame - b.frame);
    const clips: AnimCelClip[] = [];
    let open: { celId: string; startFrame: number } | null = null;
    const close = (endFrame: number) => {
      if (open && endFrame > open.startFrame) {
        clips.push({
          id: init.makeClipId(level.id, clips.length),
          cel: { kind: "asset", id: open.celId, label: labelByCelId.get(open.celId) ?? open.celId },
          startFrame: open.startFrame,
          durationFrames: endFrame - open.startFrame,
        });
      }
      open = null;
    };
    for (const exposure of sorted) {
      if (open && exposure.celId === open.celId) continue;
      close(exposure.frame);
      if (exposure.celId !== null) open = { celId: exposure.celId, startFrame: exposure.frame };
    }
    close(graph.durationFrames);
    return { id: level.id, name: level.name, clips };
  });
  return {
    id: init.timelineId,
    name: normalizeTimelineName(init.name, DEFAULT_ANIM_TIMELINE_NAME),
    fps: Math.round(clamp(graph.fps, ANIM_TIMELINE_LIMITS.minFps, ANIM_TIMELINE_LIMITS.maxFps)),
    lengthFrames: Math.max(1, Math.round(graph.durationFrames)),
    tracks,
  };
}

// ── 저장 / 재열기 (정규화) ──────────────────────────────────────────────

function normalizeCelRef(value: unknown): AnimCelRef | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const kind = record.kind === "page" || record.kind === "asset" ? record.kind : "frame";
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id) return null;
  return { kind, id, label: typeof record.label === "string" ? record.label : id };
}

function normalizeClip(value: unknown, lengthFrames: number): AnimCelClip | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const cel = normalizeCelRef(record.cel);
  if (!id || !cel) return null;
  const startFrame = Math.round(clamp(Number(record.startFrame), 0, Math.max(0, lengthFrames - 1)));
  if (!Number.isFinite(startFrame)) return null;
  const durationFrames = Math.max(
    1,
    Math.min(Math.floor(Number(record.durationFrames)) || 1, lengthFrames - startFrame),
  );
  return { id, cel, startFrame, durationFrames };
}

function normalizeTimeline(value: unknown): AnimTimeline | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  if (!id) return null;
  const fps = Math.round(
    clamp(Number(record.fps) || 12, ANIM_TIMELINE_LIMITS.minFps, ANIM_TIMELINE_LIMITS.maxFps),
  );
  const lengthFrames = Math.round(
    clamp(Number(record.lengthFrames) || DEFAULT_ANIM_TIMELINE_LENGTH_FRAMES, 1, ANIM_TIMELINE_LIMITS.maxLengthFrames),
  );
  const rawTracks = Array.isArray(record.tracks) ? record.tracks : [];
  const tracks: AnimTimelineTrack[] = [];
  const seenTrackIds = new Set<string>();
  for (const rawTrack of rawTracks) {
    if (tracks.length >= ANIM_TIMELINE_LIMITS.maxTracksPerTimeline) break;
    if (!rawTrack || typeof rawTrack !== "object" || Array.isArray(rawTrack)) continue;
    const trackRecord = rawTrack as Record<string, unknown>;
    const trackId = typeof trackRecord.id === "string" ? trackRecord.id.trim() : "";
    if (!trackId || seenTrackIds.has(trackId)) continue;
    seenTrackIds.add(trackId);
    const rawClips = Array.isArray(trackRecord.clips) ? trackRecord.clips : [];
    const clips: AnimCelClip[] = [];
    const seenClipIds = new Set<string>();
    for (const rawClip of rawClips) {
      if (clips.length >= ANIM_TIMELINE_LIMITS.maxClipsPerTrack) break;
      const clip = normalizeClip(rawClip, lengthFrames);
      if (!clip || seenClipIds.has(clip.id)) continue;
      seenClipIds.add(clip.id);
      clips.push(clip);
    }
    tracks.push({
      id: trackId,
      name: normalizeTimelineName(trackRecord.name, DEFAULT_ANIM_TRACK_NAME),
      clips,
      ...(trackRecord.muted === true ? { muted: true } : {}),
    });
  }
  return {
    id,
    name: normalizeTimelineName(record.name, DEFAULT_ANIM_TIMELINE_NAME),
    fps,
    lengthFrames,
    tracks,
  };
}

/**
 * 저장된 값(과거·부분·손상 포함)을 안전한 집합으로 정규화. 유효한 타임라인이 하나도
 * 없으면 null — 호출측이 레거시 프레임 목록 마이그레이션으로 폴백하는 신호다.
 * 이름 중복은 unique 규칙으로 풀어 재열기만으로 duplicate-name 경고가 뜨지 않게 한다. 순수.
 */
export function normalizeTimelineSet(value: unknown): AnimTimelineSet | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const rawTimelines = Array.isArray(record.timelines) ? record.timelines : [];
  const timelines: AnimTimeline[] = [];
  const seenIds = new Set<string>();
  for (const raw of rawTimelines) {
    if (timelines.length >= ANIM_TIMELINE_LIMITS.maxTimelines) break;
    const timeline = normalizeTimeline(raw);
    if (!timeline || seenIds.has(timeline.id)) continue;
    seenIds.add(timeline.id);
    timelines.push(timeline);
  }
  if (timelines.length === 0) return null;
  const deduped: AnimTimeline[] = [];
  for (const timeline of timelines) {
    const partial: AnimTimelineSet = { timelines: deduped, activeTimelineId: timeline.id };
    deduped.push({ ...timeline, name: uniqueTimelineName(partial, timeline.name) });
  }
  const activeTimelineId =
    typeof record.activeTimelineId === "string" &&
    deduped.some((t) => t.id === record.activeTimelineId)
      ? record.activeTimelineId
      : deduped[0]!.id;
  return { timelines: deduped, activeTimelineId };
}

/** 문서 JSON에 그대로 넣을 수 있는 직렬화(정규화된 복사본). 순수. */
export function serializeTimelineSet(set: AnimTimelineSet): AnimTimelineSet {
  return JSON.parse(JSON.stringify(set)) as AnimTimelineSet;
}

/** JSON 문자열 → 집합. 파싱 실패·무효면 null. 순수. */
export function parseTimelineSet(json: string): AnimTimelineSet | null {
  try {
    return normalizeTimelineSet(JSON.parse(json) as unknown);
  } catch {
    return null;
  }
}
