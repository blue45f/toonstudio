/**
 * 컷 간 세로 스크롤 여백 전환 브리지 (`DrawEl` `kind: "rect"` 무클리핑 수직 그라데이션) 시드 · 일괄 연출 엔진.
 *
 * 웹툰 세로 스크롤 연출에서 컷 `i` 하단(`frame.y + frame.height`)과 다음 컷 상단 사이의 여백(`gutter`) 구간에
 * 프레임 클리핑(`frameClipId`)이 걸리지 않는 전체 폭(`720px`) 수직 선형 그라데이션 브리지를 배치해
 * 암전·섬광 플래시·회상 포그·시간 경과 황혼·위기 적색 전조를 자연스럽게 연결한다.
 *
 * 불변 조건:
 *  - 브리지 요소는 `type: "draw"`, `kind: "rect"`, `frameId: undefined` 이므로 `isDialogueElement` 및
 *    대사 읽기 순서·말풍선 인덱스(`collectDialogueItems`)에 일절 영향을 주지 않는다.
 *  - `gutterSourceFrameId`로 기준 컷 프레임을 추적해 사선 프레임·여백 재정렬 시에도 항상 프레임 직하단에 밀착된다.
 */
import type { StudioGradientSpec } from "../workspace/gradient-engine";
import { isEffectivelyLocked } from "../layer/layers";
import {
  DEFAULT_KONVA_CANVAS_WIDTH_PX,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import {
  collectSpatialFrames,
  inferredFrameRank,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";
import type { ScriptDialogueKind } from "./studio-script-to-panels-seed";

export type CutGutterTransitionPresetId =
  | "none"
  | "fade-black"
  | "flash-white"
  | "flashback-mist"
  | "time-dusk"
  | "crimson-tension";

export interface CutGutterTransitionPreset {
  readonly id: Exclude<CutGutterTransitionPresetId, "none">;
  readonly labelKo: string;
  readonly fillHex: string;
  readonly opacity: number;
  readonly minGutterPx: number;
  readonly gradient: StudioGradientSpec;
  readonly cliffhangerGradient: StudioGradientSpec;
}

export const CUT_GUTTER_TRANSITION_PRESET_OPTIONS: readonly {
  readonly id: CutGutterTransitionPresetId;
  readonly labelKo: string;
}[] = [
  { id: "none", labelKo: "여백 유지" },
  { id: "fade-black", labelKo: "암전 페이드" },
  { id: "flash-white", labelKo: "백색 플래시" },
  { id: "flashback-mist", labelKo: "회상 안개" },
  { id: "time-dusk", labelKo: "시간 경과 황혼" },
  { id: "crimson-tension", labelKo: "적색 위기 전조" },
] as const;

const VALID_TRANSITION_IDS = new Set<string>(
  CUT_GUTTER_TRANSITION_PRESET_OPTIONS.map((opt) => opt.id),
);

const TRANSITION_PRESETS: Readonly<
  Record<Exclude<CutGutterTransitionPresetId, "none">, CutGutterTransitionPreset>
> = {
  "fade-black": {
    id: "fade-black",
    labelKo: "암전 페이드",
    fillHex: "#090d16",
    opacity: 0.9,
    minGutterPx: 260,
    gradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#ffffff" },
        { offset: 0.38, color: "#1e293b" },
        { offset: 0.55, color: "#090d16" },
        { offset: 0.76, color: "#1e293b" },
        { offset: 1, color: "#ffffff" },
      ],
    },
    cliffhangerGradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#ffffff" },
        { offset: 0.42, color: "#1e293b" },
        { offset: 1, color: "#090d16" },
      ],
    },
  },
  "flash-white": {
    id: "flash-white",
    labelKo: "백색 플래시",
    fillHex: "#fef3c7",
    opacity: 0.88,
    minGutterPx: 140,
    gradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#fffbeb" },
        { offset: 0.35, color: "#fde68a" },
        { offset: 0.5, color: "#ffffff" },
        { offset: 0.65, color: "#fde68a" },
        { offset: 1, color: "#fffbeb" },
      ],
    },
    cliffhangerGradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#fde68a" },
        { offset: 0.55, color: "#fffbeb" },
        { offset: 1, color: "#ffffff" },
      ],
    },
  },
  "flashback-mist": {
    id: "flashback-mist",
    labelKo: "회상 안개",
    fillHex: "#cbd5e1",
    opacity: 0.78,
    minGutterPx: 240,
    gradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#ffffff" },
        { offset: 0.34, color: "#e2e8f0" },
        { offset: 0.52, color: "#94a3b8" },
        { offset: 0.72, color: "#e2e8f0" },
        { offset: 1, color: "#ffffff" },
      ],
    },
    cliffhangerGradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#ffffff" },
        { offset: 0.5, color: "#cbd5e1" },
        { offset: 1, color: "#64748b" },
      ],
    },
  },
  "time-dusk": {
    id: "time-dusk",
    labelKo: "시간 경과 황혼",
    fillHex: "#334155",
    opacity: 0.84,
    minGutterPx: 260,
    gradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#ffffff" },
        { offset: 0.3, color: "#fed7aa" },
        { offset: 0.54, color: "#4338ca" },
        { offset: 0.78, color: "#1e293b" },
        { offset: 1, color: "#ffffff" },
      ],
    },
    cliffhangerGradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#fed7aa" },
        { offset: 0.52, color: "#312e81" },
        { offset: 1, color: "#0f172a" },
      ],
    },
  },
  "crimson-tension": {
    id: "crimson-tension",
    labelKo: "적색 위기 전조",
    fillHex: "#7f1d1d",
    opacity: 0.82,
    minGutterPx: 180,
    gradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#ffffff" },
        { offset: 0.36, color: "#fecaca" },
        { offset: 0.52, color: "#7f1d1d" },
        { offset: 0.72, color: "#fecaca" },
        { offset: 1, color: "#ffffff" },
      ],
    },
    cliffhangerGradient: {
      type: "linear",
      angleDeg: 180,
      stops: [
        { offset: 0, color: "#fecaca" },
        { offset: 0.5, color: "#991b1b" },
        { offset: 1, color: "#450a0a" },
      ],
    },
  },
};

export function isValidGutterTransitionPresetId(
  value: unknown,
): value is CutGutterTransitionPresetId {
  return typeof value === "string" && VALID_TRANSITION_IDS.has(value);
}

export function getGutterTransitionPreset(
  presetId: CutGutterTransitionPresetId | string | undefined,
): CutGutterTransitionPreset | null {
  if (!presetId || presetId === "none") return null;
  return TRANSITION_PRESETS[presetId as Exclude<CutGutterTransitionPresetId, "none">] ?? null;
}

export function getGutterTransitionLabelKo(
  presetId: CutGutterTransitionPresetId | string | undefined,
): string {
  if (!presetId || presetId === "none") return "여백 유지";
  return getGutterTransitionPreset(presetId)?.labelKo ?? "여백 유지";
}

export function isGutterTransitionElement(el: DialogueElementLike): boolean {
  if (el.type !== "draw") return false;
  if (el.gutterTransitionPresetId) return true;
  return Boolean(el.kind === "rect" && el.name && /^\s*여백\s*브리지/u.test(el.name));
}

export interface CutGutterTransitionRecommendationInput {
  readonly cutNumber?: number;
  readonly totalCuts?: number;
  readonly directionNote?: string;
  readonly actionDirectionKo?: string;
  readonly beatRoleKo?: string;
  readonly lightingHintKo?: string;
  readonly dialogueKind?: ScriptDialogueKind | string;
  readonly dialogueText?: string;
  readonly nextDirectionNote?: string;
  readonly nextDialogueKind?: ScriptDialogueKind | string;
}

export interface CutGutterTransitionRecommendation {
  readonly presetId: CutGutterTransitionPresetId;
  readonly labelKo: string;
  readonly isFinalCut: boolean;
  readonly reasonKo: string;
}

const FADE_BLACK_REGEX =
  /(암전|어둠|침묵|정적|클리프행어|봉인|심연|꺼지|닫히|끝나|밤이\s*깊|cliffhanger|blackout)/iu;
const FLASH_WHITE_REGEX =
  /(섬광|번쩍|플래시|폭발|각성|깨어나|눈부신|하얗게|빛이\s*터|충격파|flash|burst)/iu;
const FLASHBACK_MIST_REGEX =
  /(회상|과거|기억|옛날|어린\s*시절|그날|꿈속|독백|아득|안개|flashback|memory)/iu;
const TIME_DUSK_REGEX =
  /(잠시\s*후|다음\s*날|시간이\s*흐|얼마\s*후|황혼|석양|새벽|한편|장소\s*전환|이튿날)/iu;
const CRIMSON_TENSION_REGEX =
  /(위기|살기|추격|기습|경고|함정|붉은|피빛|배신|위협|절체절명|danger|ambush)/iu;

/**
 * 현재 컷과 다음 컷의 감정·시간·조명 단서를 분석해 컷 하단 스크롤 전환 브리지 프리셋을 추천한다.
 */
export function recommendCutGutterTransition(
  input: CutGutterTransitionRecommendationInput,
): CutGutterTransitionRecommendation {
  const isFinalCut =
    typeof input.cutNumber === "number" &&
    typeof input.totalCuts === "number" &&
    input.totalCuts >= 2 &&
    input.cutNumber === input.totalCuts;

  const corpus = [
    input.beatRoleKo,
    input.lightingHintKo,
    input.directionNote,
    input.actionDirectionKo,
    input.dialogueText,
    input.nextDirectionNote,
  ]
    .filter(Boolean)
    .join(" ");

  if (FLASH_WHITE_REGEX.test(corpus)) {
    return {
      presetId: "flash-white",
      labelKo: TRANSITION_PRESETS["flash-white"].labelKo,
      isFinalCut,
      reasonKo: "각성·섬광·충격 비트에 맞춘 백색 플래시 전환",
    };
  }
  if (CRIMSON_TENSION_REGEX.test(corpus)) {
    return {
      presetId: "crimson-tension",
      labelKo: TRANSITION_PRESETS["crimson-tension"].labelKo,
      isFinalCut,
      reasonKo: "급박한 위기·기습 긴장감을 높이는 적색 전조 브리지",
    };
  }
  if (TIME_DUSK_REGEX.test(corpus) || input.dialogueKind === "narration") {
    return {
      presetId: "time-dusk",
      labelKo: TRANSITION_PRESETS["time-dusk"].labelKo,
      isFinalCut,
      reasonKo: "시간 경과·내레이션 호흡을 잇는 황혼 그라데이션 브리지",
    };
  }
  if (
    FLASHBACK_MIST_REGEX.test(corpus) ||
    input.dialogueKind === "thought" ||
    input.nextDialogueKind === "thought"
  ) {
    return {
      presetId: "flashback-mist",
      labelKo: TRANSITION_PRESETS["flashback-mist"].labelKo,
      isFinalCut,
      reasonKo: "속마음·회상 진입을 부드럽게 감싸는 포그 브리지",
    };
  }
  if (isFinalCut || FADE_BLACK_REGEX.test(corpus)) {
    return {
      presetId: "fade-black",
      labelKo: TRANSITION_PRESETS["fade-black"].labelKo,
      isFinalCut,
      reasonKo: isFinalCut
        ? "마지막 컷 클리프행어 여운을 남기는 하단 암전 페이드"
        : "정적·암전 연출을 위한 컷 간 블랙 페이드 브리지",
    };
  }
  if (input.dialogueKind === "shout") {
    return {
      presetId: "flash-white",
      labelKo: TRANSITION_PRESETS["flash-white"].labelKo,
      isFinalCut,
      reasonKo: "외침 대사 직후 시선 탄성을 주는 섬광 브리지",
    };
  }

  return {
    presetId: "none",
    labelKo: "여백 유지",
    isFinalCut,
    reasonKo: "동일 장면 연속 대화를 위한 순백 호흡 여백",
  };
}

/**
 * Konva `DrawEl`(`kind: "rect"`, 무클리핑 전체 폭 선형 그라데이션) 호환 컷 간 전환 브리지 요소를 생성한다.
 */
export function buildKonvaGutterTransitionElement(params: {
  readonly elementId: string;
  readonly sourceFrameId: string;
  readonly cutNumber: number;
  readonly isFinalCut?: boolean;
  readonly frame: ViewportSafeRect;
  readonly gutterAfterPx: number;
  readonly canvasWidth?: number;
  readonly presetId: CutGutterTransitionPresetId;
}): DialogueElementLike | null {
  const preset = getGutterTransitionPreset(params.presetId);
  if (!preset) return null;

  const width = Math.max(320, Math.round(params.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX));
  const y = Math.round(params.frame.y + params.frame.height);
  const height = Math.max(96, Math.round(params.gutterAfterPx));
  const isFinal = params.isFinalCut === true;
  const targetLabel = isFinal
    ? `컷 ${params.cutNumber} 엔딩`
    : `컷 ${params.cutNumber}→${params.cutNumber + 1}`;

  return {
    id: params.elementId,
    type: "draw",
    kind: "rect",
    name: `여백 브리지 · ${targetLabel} ${preset.labelKo}`,
    x: 0,
    y,
    width,
    height,
    points: [0, y, width, y + height],
    fill: preset.fillHex,
    gradient: isFinal ? preset.cliffhangerGradient : preset.gradient,
    // 저장 규칙은 굵기 0인 획을 받지 않는다. 보이지 않는 선이라 굵기는 모양에 영향이 없다.
    stroke: "transparent",
    strokeWidth: 1,
    opacity: preset.opacity,
    gutterTransitionPresetId: preset.id,
    gutterSourceFrameId: params.sourceFrameId,
  };
}

export interface AutoApplyGutterTransitionsResult {
  readonly pages: readonly DialoguePageLike[];
  readonly injectedCount: number;
  readonly updatedCount: number;
  readonly removedCount: number;
  readonly lockedSkipped: number;
}

/**
 * 스토리 에디터 1-클릭 연출: 대상 페이지의 컷 간 여백 구간을 분석해 무클리핑 수직 전환 그라데이션 브리지를
 * 일괄 배치·갱신한다(잠긴 프레임/브리지 보호 및 실행취소 완전 호환).
 */
export function autoApplyGutterTransitionsInPages(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
  } = {},
): AutoApplyGutterTransitionsResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let injectedCount = 0;
  let updatedCount = 0;
  let removedCount = 0;
  let lockedSkipped = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    if (frames.length === 0) return page;

    const frameMetaById = new Map<string, DialogueElementLike>();
    const existingBridgeByFrameId = new Map<string, DialogueElementLike>();

    for (const el of page.elements) {
      if (el.type === "frame") {
        frameMetaById.set(el.id, el);
      } else if (isGutterTransitionElement(el) && el.gutterSourceFrameId) {
        existingBridgeByFrameId.set(el.gutterSourceFrameId, el);
      }
    }

    const dialoguesByRank = new Map<number, DialogueElementLike[]>();
    for (const el of page.elements) {
      if (el.type !== "bubble" && el.type !== "text") continue;
      const rank = inferredFrameRank(el, frames);
      if (rank < 0 || rank >= frames.length) continue;
      const bucket = dialoguesByRank.get(rank) ?? [];
      bucket.push(el);
      dialoguesByRank.set(rank, bucket);
    }

    const handledBridgeIds = new Set<string>();
    const bridgeByFrameId = new Map<string, DialogueElementLike>();
    let pageChanged = false;

    frames.forEach((frame, rank) => {
      const frameMeta = frameMetaById.get(frame.id);
      const existing = existingBridgeByFrameId.get(frame.id);
      if (
        (frameMeta && isEffectivelyLocked(frameMeta, groups)) ||
        (existing && isEffectivelyLocked(existing, groups))
      ) {
        lockedSkipped += 1;
        return;
      }

      const cutDialogues = dialoguesByRank.get(rank) ?? [];
      const nextFrame = frames[rank + 1];
      const nextFrameMeta = nextFrame ? frameMetaById.get(nextFrame.id) : undefined;
      const nextDialogues = dialoguesByRank.get(rank + 1) ?? [];

      const kindOf = (items: readonly DialogueElementLike[]) => {
        const primary = items.find((d) => d.type === "bubble") ?? items[0];
        if (!primary) return "speech";
        if (primary.variant === "shout" || primary.variant === "explosive") return "shout";
        if (primary.variant === "thought" || primary.variant === "cloud-soft") return "thought";
        if (primary.type === "text" && !primary.sfxPresetId) return "narration";
        return "speech";
      };

      const rec = recommendCutGutterTransition({
        cutNumber: rank + 1,
        totalCuts: frames.length,
        directionNote: frameMeta?.name ?? "",
        dialogueKind: kindOf(cutDialogues),
        dialogueText: cutDialogues.map((d) => d.text ?? "").join(" "),
        nextDirectionNote: nextFrameMeta?.name ?? "",
        nextDialogueKind: nextFrame ? kindOf(nextDialogues) : undefined,
      });

      const isFinalCut = rank === frames.length - 1;
      const rawGap = nextFrame
        ? Math.max(96, nextFrame.y - (frame.y + frame.height))
        : (frameMeta?.gutterAfterPx ?? 280);

      if (rec.presetId === "none") {
        if (existing) {
          handledBridgeIds.add(existing.id);
          removedCount += 1;
          pageChanged = true;
        }
        return;
      }

      const built = buildKonvaGutterTransitionElement({
        elementId: existing?.id ?? `${page.id}-gutter-bridge-${rank + 1}`,
        sourceFrameId: frame.id,
        cutNumber: rank + 1,
        isFinalCut,
        frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
        gutterAfterPx: rawGap,
        canvasWidth,
        presetId: rec.presetId,
      });
      if (!built) return;

      if (existing) {
        handledBridgeIds.add(existing.id);
        const same =
          existing.gutterTransitionPresetId === built.gutterTransitionPresetId &&
          existing.y === built.y &&
          existing.height === built.height;
        if (!same) {
          updatedCount += 1;
          pageChanged = true;
        }
        bridgeByFrameId.set(frame.id, { ...existing, ...built });
      } else {
        injectedCount += 1;
        pageChanged = true;
        bridgeByFrameId.set(frame.id, built);
      }
    });

    if (!pageChanged) return page;
    anyPageChanged = true;

    // 각 프레임과 그 자식들 뒤에 해당 컷의 무클리핑 여백 브리지를 배치
    const lastIndexByFrameRank = new Map<number, number>();
    const filtered = page.elements.filter((el) => !handledBridgeIds.has(el.id));
    filtered.forEach((el, idx) => {
      if (el.type === "frame") {
        const r = frames.findIndex((f) => f.id === el.id);
        if (r >= 0) lastIndexByFrameRank.set(r, idx);
      } else {
        const r = inferredFrameRank(el, frames);
        if (r >= 0 && r < frames.length) lastIndexByFrameRank.set(r, idx);
      }
    });

    const bridgesAfterIdx = new Map<number, DialogueElementLike[]>();
    frames.forEach((frame, rank) => {
      const bridge = bridgeByFrameId.get(frame.id);
      if (!bridge) return;
      const targetIdx = lastIndexByFrameRank.get(rank) ?? filtered.length - 1;
      const list = bridgesAfterIdx.get(targetIdx) ?? [];
      list.push(bridge);
      bridgesAfterIdx.set(targetIdx, list);
    });

    const ordered: DialogueElementLike[] = [];
    filtered.forEach((el, idx) => {
      ordered.push(el);
      const after = bridgesAfterIdx.get(idx);
      if (after) ordered.push(...after);
    });

    const existingCanvasH = (page as DialoguePageLike & { readonly canvasH?: number }).canvasH;
    const maxBottom = ordered.reduce((acc, el) => {
      const ey = typeof el.y === "number" ? el.y : 0;
      const eh = typeof el.height === "number" ? el.height : 120;
      return Math.max(acc, ey + eh);
    }, 0);

    return {
      ...page,
      ...(typeof existingCanvasH === "number"
        ? { canvasH: Math.max(existingCanvasH, maxBottom + 120) }
        : {}),
      elements: ordered,
    };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    injectedCount,
    updatedCount,
    removedCount,
    lockedSkipped,
  };
}
