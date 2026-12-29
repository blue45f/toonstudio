import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";
import { parseHexRgb, type CutRgb } from "./cut-production-types";

export type EpisodeContinuityIssueKind =
  | "time-of-day-jump"
  | "speech-level-drift"
  | "asymmetry-flip-risk"
  | "prop-drop"
  | "palette-shift";

export interface EpisodeContinuityIssue {
  readonly id: string;
  readonly kind: EpisodeContinuityIssueKind;
  readonly severity: "critical" | "warn";
  readonly frameId: string;
  readonly relatedFrameId?: string;
  readonly messageKo: string;
  readonly fixActionLabelKo: string;
}

export interface EpisodeContinuityReport {
  readonly frameCount: number;
  readonly continuityScore: number;
  readonly issues: readonly EpisodeContinuityIssue[];
  readonly summaryKo: string;
}

type SpeakerSide = "left" | "right";
type SpeechLevel = "polite" | "casual";

const DEFAULT_PROP_KEYWORDS: readonly string[] = Object.freeze(["흉터", "목걸이", "반지", "검", "안경", "우산"]);
const TIME_TRANSITION_RE = /(회상|과거|옛날|어린\s*시절|꿈|기억|다음\s*날|그날\s*밤|며칠\s*후|시간이\s*흘|한편|잠시\s*후|새벽|저녁|밤이\s*되|아침이\s*밝|\d+년\s*전|\d+년\s*후)/u;
const AXIS_REVERSAL_RE = /(반대|반전|뒤돌|돌아서|거울|마주|건너편|맞은편|교차|측면\s*전환|카메라\s*전환|시선\s*이동)/u;
const POLITE_ENDING_RE = /(습니다|ㅂ니다|세요|시오|어요|아요|해요|예요|이에요|군요|네요|까요|나요|죠|요)$/u;
const CASUAL_ENDING_RE = /(거야|이야|잖아|거든|다니까|야|어|아|해|지|래|니|냐)$/u;
const NON_SPEECH_VARIANTS = new Set<BubbleEl["variant"]>(["box", "thought", "cloud-soft", "comic-narrative", "system"]);
const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu;
const MAX_RGB_DISTANCE = Math.sqrt(3 * 255 * 255);

interface FrameBucket {
  readonly frame: FrameEl;
  readonly bubbles: BubbleEl[];
  readonly combinedText: string;
  readonly bgRgb: CutRgb | null;
  readonly bgLuminance: number | null;
  readonly bgPerceivedLuma: number | null;
}

const sortReadingOrder = <T extends { id: string; x: number; y: number }>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));

const tryParseHex = (hex: string | undefined): CutRgb | null =>
  typeof hex === "string" && HEX_COLOR_RE.test(hex.trim()) ? parseHexRgb(hex) : null;

const srgbToLinear = (c: number): number => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

const computeRelativeLuminance = (rgb: CutRgb): number =>
  0.2126 * srgbToLinear(rgb.r) + 0.7152 * srgbToLinear(rgb.g) + 0.0722 * srgbToLinear(rgb.b);

const computePerceivedLuma = (rgb: CutRgb): number =>
  (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;

const computeRgbDistance = (a: CutRgb, b: CutRgb): number =>
  Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / MAX_RGB_DISTANCE;

const isCenterInsideFrame = (cx: number, cy: number, frame: FrameEl): boolean =>
  cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height;

function findFrameByCenter(cx: number, cy: number, frames: readonly FrameEl[]): number {
  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (frame && isCenterInsideFrame(cx, cy, frame)) return i;
  }
  return -1;
}

function resolveSpeakerSide(bubble: BubbleEl): SpeakerSide | null {
  if (bubble.tail === "left" || bubble.tail === "right") return bubble.tail;
  if (bubble.tailDirection === "left" || bubble.tailDirection === "right") return bubble.tailDirection;
  return null;
}

function classifySpeechLevel(text: string): SpeechLevel | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes("\"") || trimmed.includes("“")) return null;
  let detected: SpeechLevel | null = null;
  for (const rawClause of trimmed.split(/[.!?\n…]+/u)) {
    const clause = rawClause.replace(/[~'"”’)\]]+$/gu, "").trim();
    if (clause.length < 2) continue;
    if (POLITE_ENDING_RE.test(clause)) detected = "polite";
    else if (CASUAL_ENDING_RE.test(clause)) detected = "casual";
  }
  return detected;
}

function resolveDominantSide(bubbles: readonly BubbleEl[]): SpeakerSide | null {
  let hasLeft = false;
  let hasRight = false;
  for (const bubble of bubbles) {
    if (NON_SPEECH_VARIANTS.has(bubble.variant)) continue;
    const side = resolveSpeakerSide(bubble);
    if (side === "left") hasLeft = true;
    if (side === "right") hasRight = true;
  }
  if (hasLeft && !hasRight) return "left";
  if (hasRight && !hasLeft) return "right";
  return null;
}

function hasIntraFrameFlipRisk(bucket: FrameBucket): boolean {
  const directional = bucket.bubbles
    .filter((b) => !NON_SPEECH_VARIANTS.has(b.variant))
    .map((b) => ({ side: resolveSpeakerSide(b), centerX: b.x + b.width * 0.5 }))
    .filter((item): item is { side: SpeakerSide; centerX: number } => item.side !== null);
  if (directional.length < 2) return false;
  if (!directional.some((d) => d.side === "left") || !directional.some((d) => d.side === "right")) return false;
  const sorted = [...directional].sort((a, b) => a.centerX - b.centerX);
  const leftMost = sorted[0];
  const rightMost = sorted[sorted.length - 1];
  if (!leftMost || !rightMost) return false;
  return (
    (leftMost.side === "right" && rightMost.side === "left")
    || rightMost.centerX - leftMost.centerX <= Math.max(40, bucket.frame.width * 0.18)
  );
}

function buildFrameBuckets(elements: readonly El[]): readonly FrameBucket[] {
  const hiddenFrameIds = new Set(elements.filter((el): el is FrameEl => el.type === "frame" && Boolean(el.hidden)).map((f) => f.id));
  const frames = sortReadingOrder(elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden));
  const frameIndexById = new Map(frames.map((frame, idx) => [frame.id, idx]));
  const bubblesByFrame: BubbleEl[][] = frames.map(() => []);
  const textsByFrame: TextEl[][] = frames.map(() => []);

  for (const el of elements) {
    if (el.hidden || el.type === "draw") continue;
    if (el.type === "bubble") {
      const idx = findFrameByCenter(el.x + el.width * 0.5, el.y + el.height * 0.5, frames);
      if (idx >= 0) bubblesByFrame[idx]?.push(el);
    } else if (el.type === "text") {
      if (typeof el.frameClipId === "string" && hiddenFrameIds.has(el.frameClipId)) continue;
      const mapped = typeof el.frameClipId === "string" ? frameIndexById.get(el.frameClipId) : undefined;
      const textHeight = Math.max(el.fontSize || 20, 1) * Math.max(el.lineHeight ?? 1.2, 1);
      const idx = mapped ?? findFrameByCenter(el.x + el.width * 0.5, el.y + textHeight * 0.5, frames);
      if (idx >= 0) textsByFrame[idx]?.push(el);
    }
  }

  return frames.map((frame, i) => {
    const bubbles = sortReadingOrder(bubblesByFrame[i] ?? []);
    const texts = sortReadingOrder(textsByFrame[i] ?? []);
    const bgRgb = tryParseHex(frame.bgColor) ?? tryParseHex(frame.bg);
    const combinedText = [
      ...bubbles.map((b) => b.text.trim()),
      ...texts.map((t) => t.text.trim()),
      frame.storyBeat?.summary?.trim() ?? "",
    ].filter(Boolean).join(" ");
    return {
      frame,
      bubbles,
      combinedText,
      bgRgb,
      bgLuminance: bgRgb ? computeRelativeLuminance(bgRgb) : null,
      bgPerceivedLuma: bgRgb ? computePerceivedLuma(bgRgb) : null,
    };
  });
}

function collectTimeAndAxisIssues(buckets: readonly FrameBucket[], issues: EpisodeContinuityIssue[]): void {
  for (let i = 0; i < buckets.length; i += 1) {
    const curr = buckets[i];
    if (!curr) continue;
    const currHasReversal = AXIS_REVERSAL_RE.test(curr.combinedText);

    if (!currHasReversal && hasIntraFrameFlipRisk(curr)) {
      issues.push({
        id: `asymmetry-flip-risk:${curr.frame.id}:intra`,
        kind: "asymmetry-flip-risk",
        severity: "warn",
        frameId: curr.frame.id,
        messageKo: "같은 컷 안에서 말풍선 꼬리 방향이 서로 엇갈려 화자 위치가 헷갈릴 수 있어요.",
        fixActionLabelKo: "말풍선 꼬리 방향 맞추기",
      });
    }
    if (i === 0) continue;
    const prev = buckets[i - 1];
    if (!prev) continue;

    if (prev.bgLuminance !== null && curr.bgLuminance !== null) {
      const diff = Math.abs(prev.bgLuminance - curr.bgLuminance);
      const hasTimeCue = TIME_TRANSITION_RE.test(prev.combinedText) || TIME_TRANSITION_RE.test(curr.combinedText);
      if (diff >= 0.52 && !hasTimeCue) {
        issues.push({
          id: `time-of-day-jump:${prev.frame.id}:${curr.frame.id}`,
          kind: "time-of-day-jump",
          severity: diff >= 0.72 ? "critical" : "warn",
          frameId: curr.frame.id,
          relatedFrameId: prev.frame.id,
          messageKo: `직전 컷과 배경 밝기 차이(${diff.toFixed(2)})가 커서 시간대 전환 표시가 필요해 보여요.`,
          fixActionLabelKo: "인접 컷 밝기 맞추기",
        });
      }
    }

    const prevDir = resolveDominantSide(prev.bubbles);
    const currDir = resolveDominantSide(curr.bubbles);
    const hasReversalCue = currHasReversal || AXIS_REVERSAL_RE.test(prev.combinedText);
    const alreadyFlagged = issues.some((it) => it.kind === "asymmetry-flip-risk" && it.frameId === curr.frame.id);
    if (prevDir && currDir && prevDir !== currDir && !hasReversalCue && !alreadyFlagged) {
      issues.push({
        id: `asymmetry-flip-risk:${prev.frame.id}:${curr.frame.id}`,
        kind: "asymmetry-flip-risk",
        severity: "warn",
        frameId: curr.frame.id,
        relatedFrameId: prev.frame.id,
        messageKo: "직전 컷과 말풍선 꼬리 방향이 반전되어 시선축이 뒤집힌 것처럼 보일 수 있어요.",
        fixActionLabelKo: "말풍선 꼬리 방향 정렬",
      });
    }
  }
}

function collectSpeechLevelIssues(buckets: readonly FrameBucket[], issues: EpisodeContinuityIssue[]): void {
  const lastBySide = new Map<SpeakerSide, { readonly level: SpeechLevel; readonly frameId: string; readonly frameIndex: number }>();
  for (let i = 0; i < buckets.length; i += 1) {
    const bucket = buckets[i];
    if (!bucket) continue;
    const isFlashback = TIME_TRANSITION_RE.test(bucket.combinedText);
    for (const bubble of bucket.bubbles) {
      if (NON_SPEECH_VARIANTS.has(bubble.variant)) continue;
      const side = resolveSpeakerSide(bubble);
      const level = classifySpeechLevel(bubble.text);
      if (!side || !level) continue;
      const prev = lastBySide.get(side);
      if (prev && prev.level !== level && !isFlashback && i - prev.frameIndex <= 2) {
        const directionLabel = prev.level === "polite" ? "존댓말에서 반말" : "반말에서 존댓말";
        issues.push({
          id: `speech-level-drift:${prev.frameId}:${bucket.frame.id}:${side}:${bubble.id}`,
          kind: "speech-level-drift",
          severity: i - prev.frameIndex <= 1 ? "critical" : "warn",
          frameId: bucket.frame.id,
          relatedFrameId: prev.frameId,
          messageKo: `${side === "left" ? "왼쪽" : "오른쪽"} 화자 구역 말투가 ${directionLabel}로 갑자기 바뀌었어요.`,
          fixActionLabelKo: "말투 어미 통일하기",
        });
      }
      lastBySide.set(side, { level, frameId: bucket.frame.id, frameIndex: i });
    }
  }
}

function collectPropDropIssues(
  buckets: readonly FrameBucket[],
  keywords: readonly string[],
  issues: EpisodeContinuityIssue[],
): void {
  for (const rawKw of keywords) {
    const keyword = rawKw.trim();
    if (!keyword) continue;
    let lastSeen = -1;
    let reported = false;
    for (let i = 0; i < buckets.length; i += 1) {
      const bucket = buckets[i];
      if (!bucket) continue;
      if (bucket.combinedText.includes(keyword)) {
        lastSeen = i;
        reported = false;
      } else if (lastSeen >= 0 && !reported && i - lastSeen >= 2) {
        const source = buckets[lastSeen];
        if (source) {
          issues.push({
            id: `prop-drop:${source.frame.id}:${bucket.frame.id}:${keyword}`,
            kind: "prop-drop",
            severity: "warn",
            frameId: bucket.frame.id,
            relatedFrameId: source.frame.id,
            messageKo: `앞 컷에 나왔던 '${keyword}' 언급이 2컷 연속 빠져 소품 누락 위험이 있어요.`,
            fixActionLabelKo: `'${keyword}' 묘사 다시 확인하기`,
          });
          reported = true;
        }
      }
    }
  }
}

function collectPaletteShiftIssues(
  buckets: readonly FrameBucket[],
  lockedPaletteHexes: readonly string[] | undefined,
  issues: EpisodeContinuityIssue[],
): void {
  const paletteRgb = (lockedPaletteHexes ?? []).map(tryParseHex).filter((rgb): rgb is CutRgb => rgb !== null);
  if (paletteRgb.length === 0) return;
  for (const bucket of buckets) {
    const bgRgb = bucket.bgRgb;
    if (!bgRgb || bucket.bgPerceivedLuma === null) continue;
    if (bucket.bgPerceivedLuma < 0.18 || bucket.bgPerceivedLuma > 0.88) continue;
    const minDist = paletteRgb.reduce((best, ref) => Math.min(best, computeRgbDistance(bgRgb, ref)), 1);
    if (minDist > 0.25) {
      issues.push({
        id: `palette-shift:${bucket.frame.id}`,
        kind: "palette-shift",
        severity: minDist > 0.45 ? "critical" : "warn",
        frameId: bucket.frame.id,
        messageKo: `중간 명도 컷 배경이 잠금 팔레트와 거리(${minDist.toFixed(2)})만큼 벌어졌어요.`,
        fixActionLabelKo: "잠금 팔레트 색으로 맞추기",
      });
    }
  }
}

/** 연속된 컷의 시간대 밝기·말투·시선축·소품·배경 팔레트 일관성을 점검한다. */
export function auditEpisodeContinuity(
  elements: readonly El[],
  options?: { readonly lockedPaletteHexes?: readonly string[]; readonly trackedPropKeywords?: readonly string[] },
): EpisodeContinuityReport {
  const buckets = buildFrameBuckets(elements);
  if (buckets.length === 0) {
    return { frameCount: 0, continuityScore: 100, issues: [], summaryKo: "표시 중인 컷이 없어 연속성을 점검하지 않았어요." };
  }
  const issues: EpisodeContinuityIssue[] = [];
  collectTimeAndAxisIssues(buckets, issues);
  collectSpeechLevelIssues(buckets, issues);
  collectPropDropIssues(buckets, options?.trackedPropKeywords ?? DEFAULT_PROP_KEYWORDS, issues);
  collectPaletteShiftIssues(buckets, options?.lockedPaletteHexes, issues);

  const criticalCount = issues.filter((it) => it.severity === "critical").length;
  const warnCount = issues.length - criticalCount;
  const continuityScore = Math.max(0, Math.min(100, Math.round(100 - criticalCount * 18 - warnCount * 8)));
  const summaryKo = issues.length === 0
    ? `총 ${buckets.length}개 컷을 점검했고 연속성 이상이 보이지 않아요 (점수 ${continuityScore}/100).`
    : `총 ${buckets.length}개 컷에서 긴급 ${criticalCount}건, 주의 ${warnCount}건을 찾았어요 (점수 ${continuityScore}/100).`;
  return { frameCount: buckets.length, continuityScore, issues, summaryKo };
}
