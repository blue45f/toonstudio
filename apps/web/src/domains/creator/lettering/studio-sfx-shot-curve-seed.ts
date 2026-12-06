/**
 * Studio SFX Shot-Curve Recommender & Konva Vector TextPath Layer Seed Engine.
 *
 * 역할:
 * 1) 콘티 컷별 카메라 샷(`ECU`/`CU`/`MCU`/`MS`/`WS`/`EWS`/`OTS`/`LOW`/`HIGH` 또는 한글 지문)과
 *    대사 감정선·행동 지문을 결합해 최적 효과음(`SFX_LIBRARY` 상위 3종)과 Konva 곡선 경로
 *    (`TextPathConfig`: `arcUp`/`arcDown`/`wave`/`circleUp`/`none`) 및 글자 크기를 결정론적으로 추천한다.
 * 2) 컷 프레임 내 기존 말풍선 박스와 겹치지 않는 안전 코너/액션 슬롯을 계산해 Konva `StudioKonvaTextNode`
 *    (`<KTextPath />`)와 1:1 호환되는 벡터 효과음 레이어(`buildKonvaCurvedSfxElement`)를 생성한다.
 * 3) 스토리 에디터에서 평면 효과음 텍스트를 1클릭 곡선·외곽선 타이포로 승격하거나 컷별 누락 효과음을
 *    자동 배치(`autoStyleSfxElementsInPages`)한다.
 *
 * DOM/Konva 런타임 무의존 순수 코어.
 */
import { isEffectivelyLocked } from "../studio-layers";
import {
  createSfxTextConfig,
  SFX_LIBRARY,
  type SfxCategory,
  type SfxPreset,
} from "../studio-sfx-presets";
import {
  DEFAULT_KONVA_CANVAS_WIDTH_PX,
  KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import {
  collectSpatialFrames,
  inferredFrameRank,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";
import {
  buildTextPathData,
  estimateTextPathAdvanceWidth,
  normalizeTextPath,
  textPathShapeLabel,
  type TextPathConfig,
  type TextPathShape,
} from "./studio-text-path";

export type CanonicalShotCode =
  | "EWS"
  | "WS"
  | "MS"
  | "MCU"
  | "CU"
  | "ECU"
  | "OTS"
  | "LOW"
  | "HIGH";

export type SfxSafeCornerSlot =
  | "top-right"
  | "bottom-right"
  | "bottom-left"
  | "top-left"
  | "mid-right"
  | "mid-left";

export interface CutSfxRecommendationInput {
  readonly cameraShotCode?: CanonicalShotCode | string | null;
  readonly directionNote?: string;
  readonly dialogueKind?: string;
  readonly dialogueText?: string;
  readonly actionDirectionKo?: string;
}

export interface CutSfxRecommendation {
  readonly resolvedShotCode: CanonicalShotCode;
  readonly primaryPreset: SfxPreset;
  readonly candidates: readonly SfxPreset[];
  readonly textPath: TextPathConfig;
  readonly fontSize: number;
  readonly preferredSlot: SfxSafeCornerSlot;
  readonly reasonKo: string;
}

export interface BuildKonvaCurvedSfxInput {
  readonly elementId: string;
  readonly frameElementId?: string;
  readonly frame: ViewportSafeRect;
  readonly occupiedBoxes?: readonly ViewportSafeRect[];
  readonly order?: number;
  readonly cutNumber?: number;
  readonly presetId?: string;
  readonly rawSfxText?: string;
  readonly overrideShape?: TextPathShape;
  readonly recommendationInput?: CutSfxRecommendationInput;
}

export interface AutoStyleSfxPagesResult {
  readonly pages: readonly DialoguePageLike[];
  readonly styledCount: number;
  readonly injectedCount: number;
  readonly lockedSkipped: number;
}

const PRESET_BY_ID = new Map<string, SfxPreset>(SFX_LIBRARY.map((p) => [p.id, p]));

const SHOT_ACOUSTIC_BLUEPRINTS: Readonly<
  Record<
    CanonicalShotCode,
    {
      readonly presetIds: readonly [string, string, string];
      readonly textPath: TextPathConfig;
      readonly fontSize: number;
      readonly slot: SfxSafeCornerSlot;
      readonly tagKo: string;
    }
  >
> = {
  LOW: {
    presetIds: ["sfx-dudung", "sfx-kwakwang", "sfx-kung"],
    textPath: { shape: "arcUp", curve: 78 },
    fontSize: 64,
    slot: "bottom-right",
    tagKo: "LOW 상승 압박",
  },
  ECU: {
    presetIds: ["sfx-dugun", "sfx-jirit", "sfx-heumchit"],
    textPath: { shape: "wave", curve: 62 },
    fontSize: 52,
    slot: "bottom-right",
    tagKo: "ECU 내면 밀착",
  },
  CU: {
    presetIds: ["sfx-umjjil", "sfx-banjjak", "sfx-dugun"],
    textPath: { shape: "circleUp", curve: 58 },
    fontSize: 54,
    slot: "top-right",
    tagKo: "CU 감정 집중",
  },
  MCU: {
    presetIds: ["sfx-tadak", "sfx-sarak", "sfx-haa"],
    textPath: { shape: "arcUp", curve: 52 },
    fontSize: 50,
    slot: "bottom-right",
    tagKo: "MCU 호흡 밀착",
  },
  MS: {
    presetIds: ["sfx-hwik", "sfx-syuuk", "sfx-tadak"],
    textPath: { shape: "arcUp", curve: 58 },
    fontSize: 56,
    slot: "bottom-right",
    tagKo: "MS 동작 리듬",
  },
  HIGH: {
    presetIds: ["sfx-cheolleong", "sfx-ossak", "sfx-jjaekkak"],
    textPath: { shape: "arcDown", curve: 66 },
    fontSize: 54,
    slot: "top-right",
    tagKo: "HIGH 부감 낙하",
  },
  OTS: {
    presetIds: ["sfx-ssae", "sfx-deolkeong", "sfx-jirit"],
    textPath: { shape: "arcDown", curve: 58 },
    fontSize: 52,
    slot: "bottom-left",
    tagKo: "OTS 시선 교차",
  },
  WS: {
    presetIds: ["sfx-hwing", "sfx-chwaaa", "sfx-goyo"],
    textPath: { shape: "wave", curve: 50 },
    fontSize: 56,
    slot: "top-right",
    tagKo: "WS 공간 공기감",
  },
  EWS: {
    presetIds: ["sfx-ureureung", "sfx-jeongmak", "sfx-hwing"],
    textPath: { shape: "wave", curve: 54 },
    fontSize: 58,
    slot: "top-left",
    tagKo: "EWS 전경 울림",
  },
};

const KEYWORD_CUE_RULES: readonly {
  readonly regex: RegExp;
  readonly presetId: string;
  readonly overridePath?: TextPathConfig;
}[] = [
  { regex: /콰광|폭발|붕괴|충격|박살/u, presetId: "sfx-kwakwang", overridePath: { shape: "arcUp", curve: 86 } },
  { regex: /쾅|충돌|내리치|문을\s*차/u, presetId: "sfx-kwang", overridePath: { shape: "arcUp", curve: 80 } },
  { regex: /유리|깨지|쨍그랑|균열/u, presetId: "sfx-jjaeng", overridePath: { shape: "arcUp", curve: 74 } },
  { regex: /등불|불빛|푸른빛|빛나|점등|반짝|섬광/u, presetId: "sfx-banjjak", overridePath: { shape: "circleUp", curve: 64 } },
  { regex: /두근|심장|맥박|숨을\s*삼키/u, presetId: "sfx-dugun", overridePath: { shape: "wave", curve: 64 } },
  { regex: /발소리|달려|급히|복도|계단|타닥/u, presetId: "sfx-tadak", overridePath: { shape: "arcUp", curve: 56 } },
  { regex: /비|빗줄기|쏟아지|후두둑/u, presetId: "sfx-hududuk", overridePath: { shape: "arcDown", curve: 54 } },
  { regex: /바람|돌풍|휘몰아|휘이잉/u, presetId: "sfx-hwing", overridePath: { shape: "wave", curve: 68 } },
  { regex: /봉인|문|자물쇠|열리|덜컹/u, presetId: "sfx-deolkeong", overridePath: { shape: "arcDown", curve: 60 } },
  { regex: /경보|기계|신호|점멸|삐빅/u, presetId: "sfx-beep", overridePath: { shape: "none", curve: 50 } },
  { regex: /정적|고요|침묵|숨죽/u, presetId: "sfx-jeongmak", overridePath: { shape: "wave", curve: 36 } },
  { regex: /오싹|소름|서늘|암부|사각지대/u, presetId: "sfx-ossak", overridePath: { shape: "wave", curve: 58 } },
];

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) * 0.5;
  return Math.min(max, Math.max(min, value));
}

function getPresetSafe(id: string): SfxPreset {
  return PRESET_BY_ID.get(id) ?? SFX_LIBRARY[0]!;
}

export function isValidSfxPresetId(id: unknown): id is string {
  return typeof id === "string" && PRESET_BY_ID.has(id);
}

/** 명시 샷 코드 또는 한글 연출 지문에서 표준 카메라 샷 코드를 추론한다. */
export function inferCameraShotFromDirection(
  shotCodeOrDirection?: string | null,
): CanonicalShotCode {
  const raw = (shotCodeOrDirection ?? "").trim();
  if (!raw) return "MS";
  const upper = raw.toUpperCase();
  for (const code of ["EWS", "ECU", "MCU", "OTS", "LOW", "HIGH", "WS", "CU", "MS"] as const) {
    if (new RegExp(`\\b${code}\\b`, "u").test(upper)) return code;
  }
  if (/익스트림\s*클로즈|눈동자/u.test(raw)) return "ECU";
  if (/미디엄\s*클로즈/u.test(raw)) return "MCU";
  if (/클로즈업/u.test(raw)) return "CU";
  if (/로우\s*앵글|앙각|올려다/u.test(raw)) return "LOW";
  if (/하이\s*앵글|부감|탑다운|오버헤드/u.test(raw)) return "HIGH";
  if (/오버\s*더\s*숄더|어깨\s*너머/u.test(raw)) return "OTS";
  if (/익스트림\s*와이드|원경|전경/u.test(raw)) return "EWS";
  if (/와이드|롱\s*샷/u.test(raw)) return "WS";
  return "MS";
}

/**
 * 컷의 카메라 샷, 대사 종류(`speech|thought|shout|narration|sfx`), 대사·액션 지문을 분석해
 * 상위 3개 효과음 프리셋과 Konva 곡선 경로(`TextPathConfig`)를 결정론적으로 추천한다.
 */
export function recommendCutSfxCurvePreset(
  input: CutSfxRecommendationInput,
): CutSfxRecommendation {
  const resolvedShotCode = inferCameraShotFromDirection(
    input.cameraShotCode || input.directionNote,
  );
  const shotPlan = SHOT_ACOUSTIC_BLUEPRINTS[resolvedShotCode];
  const combinedCorpus = [
    input.directionNote ?? "",
    input.actionDirectionKo ?? "",
    input.dialogueText ?? "",
  ].join(" ");

  let matchedRulePreset: SfxPreset | null = null;
  let matchedPathOverride: TextPathConfig | undefined;

  for (const rule of KEYWORD_CUE_RULES) {
    if (rule.regex.test(combinedCorpus)) {
      matchedRulePreset = getPresetSafe(rule.presetId);
      matchedPathOverride = rule.overridePath;
      break;
    }
  }

  if (!matchedRulePreset && input.dialogueKind === "shout") {
    matchedRulePreset = getPresetSafe("sfx-kwang");
    matchedPathOverride = { shape: "arcUp", curve: 84 };
  } else if (!matchedRulePreset && input.dialogueKind === "thought") {
    matchedRulePreset = getPresetSafe("sfx-dugun");
    matchedPathOverride = { shape: "wave", curve: 58 };
  }

  const orderedIds: string[] = [];
  if (matchedRulePreset) orderedIds.push(matchedRulePreset.id);
  for (const id of shotPlan.presetIds) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }
  const candidates = orderedIds.slice(0, 3).map(getPresetSafe);
  const primaryPreset = candidates[0] ?? SFX_LIBRARY[0]!;
  const textPath = normalizeTextPath(matchedPathOverride ?? shotPlan.textPath);
  const fontSize = input.dialogueKind === "shout" ? Math.max(60, shotPlan.fontSize) : shotPlan.fontSize;
  const shapeLabel = textPathShapeLabel(textPath.shape);

  return {
    resolvedShotCode,
    primaryPreset,
    candidates,
    textPath,
    fontSize,
    preferredSlot: shotPlan.slot,
    reasonKo: `${shotPlan.tagKo} · ${primaryPreset.text} (${shapeLabel} 곡률 ${textPath.curve})`,
  };
}

function intersectionArea(a: ViewportSafeRect, b: ViewportSafeRect): number {
  const overlapW = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapH = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (overlapW <= 0 || overlapH <= 0) return 0;
  return overlapW * overlapH;
}

/** 컷 프레임 내 말풍선들과 겹침 면적이 최소(0 우선)인 효과음 배치 좌표를 선택한다. */
export function solveNonOverlappingSfxBox(
  frame: ViewportSafeRect,
  occupiedBoxes: readonly ViewportSafeRect[],
  boxWidth: number,
  boxHeight: number,
  preferredSlot: SfxSafeCornerSlot = "bottom-right",
): { readonly x: number; readonly y: number; readonly slot: SfxSafeCornerSlot } {
  const pad = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX + 6;
  const w = Math.min(boxWidth, Math.max(120, frame.width - pad * 2));
  const h = Math.min(boxHeight, Math.max(64, frame.height - pad * 2));
  const leftX = Math.round(frame.x + pad);
  const rightX = Math.round(Math.max(leftX, frame.x + frame.width - pad - w));
  const topY = Math.round(frame.y + pad + 8);
  const midY = Math.round(frame.y + (frame.height - h) * 0.52);
  const bottomY = Math.round(Math.max(topY, frame.y + frame.height - pad - h - 10));

  const slotCoords: Record<SfxSafeCornerSlot, { x: number; y: number }> = {
    "bottom-right": { x: rightX, y: bottomY },
    "top-right": { x: rightX, y: topY },
    "bottom-left": { x: leftX, y: bottomY },
    "top-left": { x: leftX, y: topY },
    "mid-right": { x: rightX, y: midY },
    "mid-left": { x: leftX, y: midY },
  };

  const orderedSlots: SfxSafeCornerSlot[] = [
    preferredSlot,
    "bottom-right",
    "top-right",
    "bottom-left",
    "top-left",
    "mid-right",
    "mid-left",
  ].filter((slot, idx, arr): slot is SfxSafeCornerSlot => arr.indexOf(slot) === idx);

  let bestSlot = preferredSlot;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < orderedSlots.length; i += 1) {
    const slot = orderedSlots[i]!;
    const pt = slotCoords[slot];
    const candidateRect: ViewportSafeRect = { x: pt.x, y: pt.y, width: w, height: h };
    const overlap = occupiedBoxes.reduce(
      (sum, occ) =>
        sum +
        intersectionArea(candidateRect, {
          x: occ.x - 10,
          y: occ.y - 10,
          width: occ.width + 20,
          height: occ.height + 20,
        }),
      0,
    );
    const penalty = overlap + i * 2;
    if (penalty < bestScore) {
      bestScore = penalty;
      bestSlot = slot;
    }
    if (overlap === 0) break;
  }

  return { ...slotCoords[bestSlot], slot: bestSlot };
}

function matchPresetByRawText(rawText: string | undefined): SfxPreset | null {
  if (!rawText) return null;
  const cleaned = rawText.replace(/[!?.~…\s-]+/gu, "").trim();
  if (!cleaned) return null;
  const exact = SFX_LIBRARY.find(
    (p) => p.label === cleaned || p.text.replace(/[!?.~…\s-]+/gu, "") === cleaned,
  );
  if (exact) return exact;
  return (
    SFX_LIBRARY.find(
      (p) => cleaned.includes(p.label) || p.label.includes(cleaned),
    ) ?? null
  );
}

/** 효과음 요소인지 판별한다 (`sfxPresetId` 보유 또는 이름이 `효과음`으로 시작하는 텍스트 요소). */
export function isSfxTextElement(el: DialogueElementLike): boolean {
  if (el.type !== "text") return false;
  if (el.sfxPresetId) return true;
  return Boolean(el.name && /^\s*효과음/u.test(el.name));
}

/** Konva `StudioKonvaTextNode`와 동일한 곡선 SVG path `d`를 생성한다(프리뷰·검증 공유). */
export function buildSfxElementSvgPathData(el: DialogueElementLike): string {
  const fontSize = el.fontSize ?? 54;
  const text = el.text ?? "";
  const cfg = normalizeTextPath(el.textPath ?? { shape: "arcUp", curve: 60 });
  const advance = estimateTextPathAdvanceWidth({
    text,
    fontSize,
    fontFamily: el.font ?? "Black Han Sans",
    fontStyle: el.fontStyle ?? "bold",
    letterSpacing: el.letterSpacing ?? 0,
  });
  const baseWidth = Math.max(el.width ?? 220, Math.ceil(advance));
  return buildTextPathData(cfg, baseWidth, fontSize, advance);
}

/**
 * 카메라 샷·감정 추천 또는 지정 프리셋으로 Konva 2D `<KTextPath />` 호환 효과음 요소를 생성한다.
 */
export function buildKonvaCurvedSfxElement(
  input: BuildKonvaCurvedSfxInput,
): DialogueElementLike {
  const rec = recommendCutSfxCurvePreset(input.recommendationInput ?? {});
  const explicitPreset =
    (input.presetId ? PRESET_BY_ID.get(input.presetId) : undefined) ??
    matchPresetByRawText(input.rawSfxText) ??
    rec.primaryPreset;

  const text = (input.rawSfxText?.trim() || explicitPreset.text).trim();
  const fontSize = rec.fontSize;
  const effectivePath: TextPathConfig = input.overrideShape
    ? normalizeTextPath({
        shape: input.overrideShape,
        curve: input.overrideShape === "none" ? 50 : rec.textPath.curve,
      })
    : rec.textPath;

  const advance = estimateTextPathAdvanceWidth({
    text,
    fontSize,
    fontFamily: explicitPreset.style.font ?? "Black Han Sans",
    fontStyle: explicitPreset.style.fontStyle ?? "bold",
    letterSpacing: explicitPreset.style.letterSpacing ?? 0,
  });
  const width = Math.round(clamp(Math.max(210, advance + 28), 180, Math.max(200, input.frame.width - 48)));
  const height = Math.round(fontSize * 1.9);

  const placed = solveNonOverlappingSfxBox(
    input.frame,
    input.occupiedBoxes ?? [],
    width,
    height,
    rec.preferredSlot,
  );
  const baseCfg = createSfxTextConfig(explicitPreset, placed.x, placed.y);

  return {
    id: input.elementId,
    type: "text",
    name: `효과음 · ${explicitPreset.label}`,
    frameId: input.frameElementId,
    order: input.order ?? 99,
    x: placed.x,
    y: placed.y,
    width,
    height,
    text,
    fontSize,
    fill: baseCfg.fill,
    fillType: baseCfg.fillType,
    gradientColorStart: baseCfg.gradientColorStart,
    gradientColorEnd: baseCfg.gradientColorEnd,
    gradientDirection: baseCfg.gradientDirection,
    stroke: baseCfg.stroke ?? "#241004",
    strokeWidth: baseCfg.strokeWidth ?? 6,
    font: baseCfg.font ?? "Black Han Sans",
    fontStyle: baseCfg.fontStyle ?? "bold",
    letterSpacing: baseCfg.letterSpacing ?? 1,
    rotation: baseCfg.rotation,
    shadowColor: baseCfg.shadowColor,
    shadowBlur: baseCfg.shadowBlur,
    shadowOpacity: baseCfg.shadowOpacity,
    textPath: effectivePath,
    sfxPresetId: explicitPreset.id,
    sfxCategory: explicitPreset.category as SfxCategory,
  };
}

/**
 * 페이지 내 평면 효과음 요소를 컷 연출에 맞는 곡선·외곽선 Konva `TextPath`로 승격하고,
 * `injectMissingPerCut: true`일 때 효과음이 없는 컷 프레임에 추천 곡선 효과음을 자동 추가한다.
 */
export function autoStyleSfxElementsInPages(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
    readonly injectMissingPerCut?: boolean;
  } = {},
): AutoStyleSfxPagesResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let styledCount = 0;
  let injectedCount = 0;
  let lockedSkipped = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    const frameElementById = new Map<string, DialogueElementLike>();
    for (const el of page.elements) {
      if (el.type === "frame") frameElementById.set(el.id, el);
    }

    const sfxCountByRank = new Map<number, number>();
    let pageChanged = false;

    const upgradedElements = page.elements.map((el) => {
      if (!isSfxTextElement(el)) return el;
      const rank = inferredFrameRank(el, frames);
      sfxCountByRank.set(rank, (sfxCountByRank.get(rank) ?? 0) + 1);

      if (isEffectivelyLocked(el, groups)) {
        lockedSkipped += 1;
        return el;
      }

      const matchedFrame = frames[rank];
      const frameRect: ViewportSafeRect = matchedFrame
        ? {
            x: matchedFrame.x,
            y: matchedFrame.y,
            width: matchedFrame.width,
            height: matchedFrame.height,
          }
        : { x: 48, y: Math.max(0, (el.y ?? 140) - 32), width: canvasWidth - 96, height: 520 };
      const frameMeta = matchedFrame ? frameElementById.get(matchedFrame.id) : undefined;
      const siblingBubbles = page.elements
        .filter((sib) => sib.id !== el.id && sib.type === "bubble" && inferredFrameRank(sib, frames) === rank)
        .map((sib) => ({
          x: sib.x ?? 80,
          y: sib.y ?? 140,
          width: sib.width ?? 300,
          height: sib.height ?? 96,
        }));

      const built = buildKonvaCurvedSfxElement({
        elementId: el.id,
        frameElementId: el.frameId ?? matchedFrame?.id,
        frame: frameRect,
        occupiedBoxes: siblingBubbles,
        order: el.order ?? 99,
        presetId: el.sfxPresetId,
        rawSfxText: el.text,
        recommendationInput: {
          directionNote: frameMeta?.name ?? "",
          dialogueText: el.text,
        },
      });

      pageChanged = true;
      styledCount += 1;
      return { ...el, ...built };
    });

    const injectedElements: DialogueElementLike[] = [];
    if (options.injectMissingPerCut) {
      frames.forEach((frame, rank) => {
        if ((sfxCountByRank.get(rank) ?? 0) > 0) return;
        const frameMeta = frameElementById.get(frame.id);
        if (frameMeta && isEffectivelyLocked(frameMeta, groups)) {
          lockedSkipped += 1;
          return;
        }
        const frameDialogues = upgradedElements.filter(
          (el) => (el.type === "bubble" || el.type === "text") && inferredFrameRank(el, frames) === rank,
        );
        const occupied = frameDialogues.map((d) => ({
          x: d.x ?? 80,
          y: d.y ?? 140,
          width: d.width ?? 300,
          height: d.height ?? 96,
        }));
        const primaryDlg = frameDialogues[0];
        const sfxEl = buildKonvaCurvedSfxElement({
          elementId: `${page.id}-auto-sfx-${rank + 1}`,
          frameElementId: frame.id,
          frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
          occupiedBoxes: occupied,
          order: frameDialogues.length + 1,
          cutNumber: rank + 1,
          recommendationInput: {
            directionNote: frameMeta?.name ?? "",
            dialogueKind:
              primaryDlg?.type === "bubble" && primaryDlg.variant === "shout"
                ? "shout"
                : primaryDlg?.type === "bubble" && primaryDlg.variant === "thought"
                  ? "thought"
                  : "speech",
            dialogueText: frameDialogues.map((d) => d.text ?? "").join(" "),
          },
        });
        injectedElements.push(sfxEl);
        injectedCount += 1;
        pageChanged = true;
      });
    }

    if (!pageChanged) return page;
    anyPageChanged = true;
    return { ...page, elements: [...upgradedElements, ...injectedElements] };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    styledCount,
    injectedCount,
    lockedSkipped,
  };
}
