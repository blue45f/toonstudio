/**
 * 세로 웹툰 컷 타임라인 ↔ ASWF OpenTimelineIO(`Timeline.1`, 정수 24fps `RationalTime.1`)
 * 양방향 변환기 및 Fail-Closed 스키마·경계·스킴 검증기.
 */

import { isAllowedStudioAssetUri, isStrictSafeIdentifier } from "./deterministic-crypto";

export const MAX_OTIO_FPS = 240;
export const MAX_OTIO_CUTS = 2000;
export const MAX_CUT_DURATION_SECONDS = 3600;
export const MAX_TOTAL_DURATION_SECONDS = 86_400;
export const MAX_CUT_SCROLL_HEIGHT_PX = 200_000;

export interface VerticalCutDialogueCue {
  readonly lineId: string;
  readonly speaker: string;
  readonly text: string;
  readonly offsetSeconds: number;
  readonly durationSeconds: number;
}

export interface VerticalWebtoonCutInput {
  readonly cutId: string;
  readonly sequenceOrder: number;
  readonly title: string;
  readonly durationSeconds: number;
  readonly scrollHeightPx: number;
  readonly mediaUri?: string;
  readonly contentHash?: string;
  readonly dialogueCues?: readonly VerticalCutDialogueCue[];
}

export interface OtioRationalTime { readonly OTIO_SCHEMA: "RationalTime.1"; readonly value: number; readonly rate: number; }
export interface OtioTimeRange { readonly OTIO_SCHEMA: "TimeRange.1"; readonly start_time: OtioRationalTime; readonly duration: OtioRationalTime; }
export interface OtioExternalReference { readonly OTIO_SCHEMA: "ExternalReference.1"; readonly target_url: string; readonly available_range: OtioTimeRange; }
export interface OtioClipItem { readonly OTIO_SCHEMA: "Clip.1"; readonly name: string; readonly source_range: OtioTimeRange; readonly media_reference: OtioExternalReference; readonly metadata: Readonly<Record<string, unknown>>; }
export interface OtioGapItem { readonly OTIO_SCHEMA: "Gap.1"; readonly name: string; readonly source_range: OtioTimeRange; }
export type OtioLaneChild = OtioClipItem | OtioGapItem;
export interface OtioSequenceLane { readonly OTIO_SCHEMA: "Track.1"; readonly name: string; readonly kind: "Video" | "Audio"; readonly children: readonly OtioLaneChild[]; }
export interface OtioTimelineDocument {
  readonly OTIO_SCHEMA: "Timeline.1";
  readonly name: string;
  readonly global_start_time: OtioRationalTime;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly tracks: { readonly OTIO_SCHEMA: "Stack.1"; readonly name: "tracks"; readonly children: readonly OtioSequenceLane[] };
}
export interface OtioExportOptions { readonly episodeTitle: string; readonly fps?: number; readonly dagRootHash?: string; readonly cuts: readonly VerticalWebtoonCutInput[]; }
export interface OtioExportResult { readonly ok: boolean; readonly document: OtioTimelineDocument | null; readonly json: string; readonly fps: number; readonly totalFrames: number; readonly totalDurationSeconds: number; readonly clipCount: number; readonly errors: readonly string[]; }
export interface OtioValidationResult { readonly ok: boolean; readonly fps: number | null; readonly videoClipCount: number; readonly audioClipCount: number; readonly totalVideoFrames: number; readonly errors: readonly string[]; }
export interface OtioToVerticalCutsResult { readonly ok: boolean; readonly episodeTitle: string; readonly fps: number; readonly cuts: readonly VerticalWebtoonCutInput[]; readonly errors: readonly string[]; }

const makeRt = (frames: number, fps: number): OtioRationalTime => ({ OTIO_SCHEMA: "RationalTime.1", value: frames, rate: fps });
const makeRange = (startFrames: number, durationFrames: number, fps: number): OtioTimeRange => ({
  OTIO_SCHEMA: "TimeRange.1", start_time: makeRt(startFrames, fps), duration: makeRt(durationFrames, fps),
});

function isValidIntegerFps(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_OTIO_FPS;
}

function isSafeNonNegInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSafePosInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** 세로 웹툰 컷 타임라인을 ASWF OpenTimelineIO(Timeline.1, 기본 정수 24fps) JSON으로 변환한다. */
export function exportVerticalCutsToOtioJson(options: OtioExportOptions): OtioExportResult {
  const errors: string[] = [];
  const fps = options.fps ?? 24;
  if (typeof options.episodeTitle !== "string" || !options.episodeTitle.trim()) {
    errors.push("에피소드 제목이 비어 있습니다.");
  }
  if (!isValidIntegerFps(fps)) {
    errors.push(`프레임율(fps)은 1~${MAX_OTIO_FPS} 범위의 양의 정수여야 합니다: ${String(fps)}`);
  }
  if (!Array.isArray(options.cuts) || options.cuts.length === 0) {
    errors.push("변환할 세로 웹툰 컷이 1개 이상 필요합니다.");
  } else if (options.cuts.length > MAX_OTIO_CUTS) {
    errors.push(`한 타임라인의 컷 수는 최대 ${MAX_OTIO_CUTS}개까지 허용됩니다.`);
  }

  let prevOrder = -Infinity;
  let totalSecondsAccum = 0;
  const seenCutIds = new Set<string>();

  for (const cut of options.cuts ?? []) {
    if (!isStrictSafeIdentifier(cut.cutId)) {
      errors.push(`안전하지 않은 컷 ID입니다: ${String(cut.cutId)}`);
    } else if (seenCutIds.has(cut.cutId)) {
      errors.push(`중복된 컷 ID입니다: ${cut.cutId}`);
    } else {
      seenCutIds.add(cut.cutId);
    }

    if (!Number.isSafeInteger(cut.sequenceOrder) || cut.sequenceOrder <= prevOrder) {
      errors.push(`컷 순서(sequenceOrder)는 엄격히 증가하는 안전 정수여야 합니다: ${cut.cutId}`);
    } else {
      prevOrder = cut.sequenceOrder;
    }

    if (
      typeof cut.durationSeconds !== "number" ||
      !Number.isFinite(cut.durationSeconds) ||
      cut.durationSeconds <= 0 ||
      cut.durationSeconds > MAX_CUT_DURATION_SECONDS
    ) {
      errors.push(`컷 지속 시간은 (0, ${MAX_CUT_DURATION_SECONDS}]초 범위의 유한수여야 합니다: ${cut.cutId}`);
    } else {
      totalSecondsAccum += cut.durationSeconds;
      if (totalSecondsAccum > MAX_TOTAL_DURATION_SECONDS) {
        errors.push(`전체 타임라인 길이가 상한(${MAX_TOTAL_DURATION_SECONDS}초)을 초과했습니다.`);
      }
    }

    if (
      typeof cut.scrollHeightPx !== "number" ||
      !Number.isFinite(cut.scrollHeightPx) ||
      cut.scrollHeightPx <= 0 ||
      cut.scrollHeightPx > MAX_CUT_SCROLL_HEIGHT_PX
    ) {
      errors.push(`컷 세로 높이는 (0, ${MAX_CUT_SCROLL_HEIGHT_PX}]px 범위의 유한수여야 합니다: ${cut.cutId}`);
    }

    if (cut.mediaUri !== undefined && !isAllowedStudioAssetUri(cut.mediaUri)) {
      errors.push(`허용되지 않은 미디어 URI 스킴 또는 경로입니다: ${cut.cutId}`);
    }

    let prevCueEndSec = 0;
    const seenLineIds = new Set<string>();
    for (const cue of cut.dialogueCues ?? []) {
      if (!isStrictSafeIdentifier(cue.lineId) || seenLineIds.has(cue.lineId)) {
        errors.push(`안전하지 않거나 중복된 대사 큐 ID입니다: ${String(cue.lineId)}`);
        continue;
      }
      seenLineIds.add(cue.lineId);
      if (
        !Number.isFinite(cue.offsetSeconds) ||
        !Number.isFinite(cue.durationSeconds) ||
        cue.offsetSeconds < 0 ||
        cue.durationSeconds <= 0
      ) {
        errors.push(`대사 큐 시간이 유한 양수 범위를 벗어났습니다: ${cue.lineId}`);
        continue;
      }
      const cueEndSec = cue.offsetSeconds + cue.durationSeconds;
      if (cueEndSec > cut.durationSeconds + 1e-9) {
        errors.push(`대사 큐(${cue.lineId})가 컷 지속 시간(${cut.durationSeconds}초)을 초과합니다.`);
      }
      if (cue.offsetSeconds < prevCueEndSec - 1e-9) {
        errors.push(`대사 큐(${cue.lineId})가 이전 대사 큐와 겹치거나 역순입니다.`);
      }
      prevCueEndSec = Math.max(prevCueEndSec, cueEndSec);
    }
  }

  if (errors.length > 0) {
    return { ok: false, document: null, json: "", fps: isValidIntegerFps(fps) ? fps : 0, totalFrames: 0, totalDurationSeconds: 0, clipCount: 0, errors };
  }

  const videoChildren: OtioLaneChild[] = [];
  const audioChildren: OtioLaneChild[] = [];
  let videoCursor = 0;
  let audioCursor = 0;

  for (const cut of options.cuts) {
    const durFrames = Math.max(1, Math.round(cut.durationSeconds * fps));
    if (!isSafePosInt(durFrames) || !isSafeNonNegInt(videoCursor + durFrames)) {
      return { ok: false, document: null, json: "", fps, totalFrames: 0, totalDurationSeconds: 0, clipCount: 0, errors: ["프레임 계산이 안전 정수 상한을 초과했습니다."] };
    }
    const range = makeRange(0, durFrames, fps);
    videoChildren.push({
      OTIO_SCHEMA: "Clip.1",
      name: `${cut.cutId}__${cut.title}`,
      source_range: range,
      media_reference: {
        OTIO_SCHEMA: "ExternalReference.1",
        target_url: cut.mediaUri ?? `toonstudio://storyboard/cuts/${encodeURIComponent(cut.cutId)}.png`,
        available_range: range,
      },
      metadata: {
        toonstudio: {
          cutId: cut.cutId, sequenceOrder: cut.sequenceOrder, title: cut.title,
          scrollHeightPx: cut.scrollHeightPx, contentHash: cut.contentHash ?? "", noTrain: true,
        },
      },
    });

    for (const cue of cut.dialogueCues ?? []) {
      const absStart = videoCursor + Math.round(cue.offsetSeconds * fps);
      const cueDur = Math.max(1, Math.round(cue.durationSeconds * fps));
      if (!isSafeNonNegInt(absStart) || !isSafePosInt(cueDur) || absStart < audioCursor) {
        return { ok: false, document: null, json: "", fps, totalFrames: 0, totalDurationSeconds: 0, clipCount: 0, errors: [`오디오 큐(${cue.lineId}) 프레임 정렬에 실패했습니다.`] };
      }
      if (absStart > audioCursor) {
        audioChildren.push({ OTIO_SCHEMA: "Gap.1", name: `gap_${cue.lineId}`, source_range: makeRange(0, absStart - audioCursor, fps) });
        audioCursor = absStart;
      }
      const cueRange = makeRange(0, cueDur, fps);
      audioChildren.push({
        OTIO_SCHEMA: "Clip.1",
        name: `${cue.lineId}_${cue.speaker}`,
        source_range: cueRange,
        media_reference: { OTIO_SCHEMA: "ExternalReference.1", target_url: `toonstudio://storyboard/dialogue/${encodeURIComponent(cue.lineId)}.wav`, available_range: cueRange },
        metadata: { toonstudio: { cutId: cut.cutId, lineId: cue.lineId, speaker: cue.speaker, text: cue.text } },
      });
      audioCursor += cueDur;
    }
    videoCursor += durFrames;
  }

  const lanes: OtioSequenceLane[] = [{ OTIO_SCHEMA: "Track.1", name: "V1_Vertical_Storyboard", kind: "Video", children: videoChildren }];
  if (audioChildren.length > 0) lanes.push({ OTIO_SCHEMA: "Track.1", name: "A1_Dialogue_Animatic", kind: "Audio", children: audioChildren });

  const document: OtioTimelineDocument = {
    OTIO_SCHEMA: "Timeline.1",
    name: options.episodeTitle.trim(),
    global_start_time: makeRt(0, fps),
    metadata: { toonstudio: { schemaFormat: "aswf-opentimelineio", dagRootHash: options.dagRootHash ?? "", noTrain: true, fps } },
    tracks: { OTIO_SCHEMA: "Stack.1", name: "tracks", children: lanes },
  };
  return {
    ok: true, document, json: JSON.stringify(document, null, 2), fps,
    totalFrames: videoCursor, totalDurationSeconds: Number((videoCursor / fps).toFixed(4)), clipCount: videoChildren.length, errors: [],
  };
}

function checkRationalTime(node: unknown, label: string, positiveValue: boolean, errors: string[]): { value: number; rate: number } | null {
  if (!node || typeof node !== "object") { errors.push(`${label}: RationalTime 객체가 아닙니다.`); return null; }
  const rt = node as Record<string, unknown>;
  if (rt.OTIO_SCHEMA !== "RationalTime.1") { errors.push(`${label}: OTIO_SCHEMA는 RationalTime.1이어야 합니다.`); return null; }
  if (!isValidIntegerFps(rt.rate)) { errors.push(`${label}: rate는 1~${MAX_OTIO_FPS} 정수 프레임율이어야 합니다.`); return null; }
  if (positiveValue) {
    if (!isSafePosInt(rt.value)) { errors.push(`${label}: value는 양의 안전 정수여야 합니다.`); return null; }
    return { value: rt.value, rate: rt.rate };
  }
  if (!isSafeNonNegInt(rt.value)) { errors.push(`${label}: value는 음이 아닌 안전 정수여야 합니다.`); return null; }
  return { value: rt.value, rate: rt.rate };
}

/** ASWF OpenTimelineIO(Timeline.1) 스키마·정수 프레임율·안전 정수·스킴·순서를 엄격 검증한다. */
export function validateOtioTimelineSchema(input: unknown): OtioValidationResult {
  const errors: string[] = [];
  let parsed: unknown = input;
  if (typeof input === "string") {
    try { parsed = JSON.parse(input); } catch {
      return { ok: false, fps: null, videoClipCount: 0, audioClipCount: 0, totalVideoFrames: 0, errors: ["OTIO JSON 파싱에 실패했습니다."] };
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, fps: null, videoClipCount: 0, audioClipCount: 0, totalVideoFrames: 0, errors: ["OTIO 루트 문서가 객체가 아닙니다."] };
  }
  const root = parsed as Record<string, unknown>;
  if (root.OTIO_SCHEMA !== "Timeline.1") errors.push(`루트 OTIO_SCHEMA는 Timeline.1이어야 합니다: ${String(root.OTIO_SCHEMA)}`);
  if (typeof root.name !== "string" || !root.name.trim()) errors.push("Timeline.1 문서에 name이 필요합니다.");
  const globalStart = checkRationalTime(root.global_start_time, "global_start_time", false, errors);
  const baseFps = globalStart?.rate ?? null;

  const stack = root.tracks as Record<string, unknown> | undefined;
  if (!stack || typeof stack !== "object" || stack.OTIO_SCHEMA !== "Stack.1" || !Array.isArray(stack.children) || stack.children.length === 0) {
    errors.push("tracks 필드는 1개 이상의 시퀀스 레이어를 가진 Stack.1이어야 합니다.");
    return { ok: false, fps: baseFps, videoClipCount: 0, audioClipCount: 0, totalVideoFrames: 0, errors };
  }

  let videoClipCount = 0;
  let audioClipCount = 0;
  let totalVideoFrames = 0;

  for (let i = 0; i < stack.children.length; i += 1) {
    const lane = stack.children[i] as Record<string, unknown>;
    if (!lane || lane.OTIO_SCHEMA !== "Track.1" || (lane.kind !== "Video" && lane.kind !== "Audio") || !Array.isArray(lane.children)) {
      errors.push(`시퀀스 레이어 #${i}: 유효한 Track.1 구조가 아닙니다.`);
      continue;
    }
    if (lane.children.length > MAX_OTIO_CUTS * 2) {
      errors.push(`시퀀스 레이어 #${i}: 항목 수가 상한을 초과했습니다.`);
      continue;
    }
    let prevOrder = -Infinity;
    for (let j = 0; j < lane.children.length; j += 1) {
      const item = lane.children[j] as Record<string, unknown>;
      if (item?.OTIO_SCHEMA !== "Clip.1" && item?.OTIO_SCHEMA !== "Gap.1") {
        errors.push(`레이어 #${i} 항목 #${j}: Clip.1 또는 Gap.1만 허용됩니다.`);
        continue;
      }
      const range = item.source_range as Record<string, unknown> | undefined;
      if (!range || range.OTIO_SCHEMA !== "TimeRange.1") { errors.push(`레이어 #${i} 항목 #${j}: TimeRange.1이 필요합니다.`); continue; }
      const st = checkRationalTime(range.start_time, `lane[${i}].item[${j}].start`, false, errors);
      const dur = checkRationalTime(range.duration, `lane[${i}].item[${j}].dur`, true, errors);
      if (st && dur && (st.rate !== dur.rate || (baseFps !== null && dur.rate !== baseFps))) {
        errors.push(`레이어 #${i} 항목 #${j}: 타임라인 기준 프레임율과 불일치합니다.`);
      }
      if (item.OTIO_SCHEMA === "Clip.1") {
        const ref = item.media_reference as Record<string, unknown> | undefined;
        if (!ref || ref.OTIO_SCHEMA !== "ExternalReference.1" || typeof ref.target_url !== "string" || !isAllowedStudioAssetUri(ref.target_url)) {
          errors.push(`레이어 #${i} 클립 #${j}: 허용 스킴의 ExternalReference.1 target_url이 필요합니다.`);
        }
        if (lane.kind === "Video") {
          videoClipCount += 1;
          if (dur) {
            if (!isSafeNonNegInt(totalVideoFrames + dur.value) || (totalVideoFrames + dur.value) / dur.rate > MAX_TOTAL_DURATION_SECONDS) {
              errors.push("영상 총 프레임 수가 허용 상한을 초과했습니다.");
            } else {
              totalVideoFrames += dur.value;
            }
          }
          const meta = (item.metadata as Record<string, unknown> | undefined)?.toonstudio as Record<string, unknown> | undefined;
          if (meta && typeof meta.sequenceOrder === "number") {
            if (!Number.isSafeInteger(meta.sequenceOrder) || meta.sequenceOrder <= prevOrder) errors.push(`영상 클립 #${j}: 컷 순서가 오름차순이 아닙니다.`);
            prevOrder = meta.sequenceOrder;
          }
        } else {
          audioClipCount += 1;
        }
      }
    }
  }
  return { ok: errors.length === 0, fps: baseFps, videoClipCount, audioClipCount, totalVideoFrames, errors };
}

/** 검증된 OTIO 타임라인 JSON을 다시 세로 웹툰 컷 타임라인으로 복원한다. */
export function importOtioJsonToVerticalCuts(input: string | unknown): OtioToVerticalCutsResult {
  const validation = validateOtioTimelineSchema(input);
  if (!validation.ok || validation.fps === null) return { ok: false, episodeTitle: "", fps: 0, cuts: [], errors: validation.errors };
  const doc = (typeof input === "string" ? JSON.parse(input) : input) as OtioTimelineDocument;
  const videoLane = doc.tracks.children.find((lane) => lane.kind === "Video");
  if (!videoLane) return { ok: false, episodeTitle: doc.name, fps: validation.fps, cuts: [], errors: ["영상 레이어를 찾을 수 없습니다."] };

  const cuts: VerticalWebtoonCutInput[] = [];
  let orderFallback = 1;
  for (const child of videoLane.children) {
    if (child.OTIO_SCHEMA !== "Clip.1") continue;
    const meta = (child.metadata.toonstudio as Record<string, unknown> | undefined) ?? {};
    const rawCutId = typeof meta.cutId === "string" ? meta.cutId : child.name.split("__")[0] ?? `cut-${orderFallback}`;
    if (!isStrictSafeIdentifier(rawCutId)) {
      return { ok: false, episodeTitle: doc.name, fps: validation.fps, cuts: [], errors: [`복원할 컷 ID가 안전하지 않습니다: ${rawCutId}`] };
    }
    const rawScroll = typeof meta.scrollHeightPx === "number" && Number.isFinite(meta.scrollHeightPx) && meta.scrollHeightPx > 0 && meta.scrollHeightPx <= MAX_CUT_SCROLL_HEIGHT_PX ? meta.scrollHeightPx : 1280;
    cuts.push({
      cutId: rawCutId,
      sequenceOrder: typeof meta.sequenceOrder === "number" && Number.isSafeInteger(meta.sequenceOrder) ? meta.sequenceOrder : orderFallback,
      title: typeof meta.title === "string" && meta.title.trim() ? meta.title : child.name,
      durationSeconds: Number((child.source_range.duration.value / child.source_range.duration.rate).toFixed(4)),
      scrollHeightPx: rawScroll,
      mediaUri: child.media_reference.target_url,
      contentHash: typeof meta.contentHash === "string" && meta.contentHash.length > 0 ? meta.contentHash : undefined,
    });
    orderFallback += 1;
  }
  return { ok: true, episodeTitle: doc.name, fps: validation.fps, cuts, errors: [] };
}
