import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";
import type { BubbleVariant } from "../studio-assets";

export type CutVisemeId = "closed" | "aa" | "ee" | "oo" | "fv";

export const CUT_VISEME_TO_VRM_MAP: Readonly<
  Record<
    CutVisemeId,
    { readonly aa: number; readonly ih: number; readonly ou: number; readonly ee: number; readonly oh: number }
  >
> = Object.freeze({
  closed: Object.freeze({ aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }),
  aa: Object.freeze({ aa: 0.9, ih: 0, ou: 0, ee: 0, oh: 0.15 }),
  ee: Object.freeze({ aa: 0.1, ih: 0.45, ou: 0, ee: 0.85, oh: 0 }),
  oo: Object.freeze({ aa: 0, ih: 0, ou: 0.85, ee: 0, oh: 0.65 }),
  fv: Object.freeze({ aa: 0.12, ih: 0.35, ou: 0.1, ee: 0, oh: 0 }),
});

export interface CutLipsyncKeyframe {
  readonly timeSec: number;
  readonly viseme: CutVisemeId;
  readonly openRatio: number;
  readonly charHint: string;
}

export interface CutSfxCue {
  readonly timeSec: number;
  readonly text: string;
  readonly intensity: number;
}

export interface CutVoiceTimelineSegment {
  readonly frameId: string;
  readonly startSec: number;
  readonly durationSec: number;
  readonly dialogueText: string;
  readonly speechRate: number;
  readonly speechPitch: number;
  readonly voiceHintKo: string;
  readonly lipsyncKeyframes: readonly CutLipsyncKeyframe[];
  readonly sfxCues: readonly CutSfxCue[];
}

export interface CutVoiceLipsyncTimeline {
  readonly totalDurationSec: number;
  readonly segmentCount: number;
  readonly segments: readonly CutVoiceTimelineSegment[];
  readonly reducedMotionFallback: { readonly mode: "static-captions"; readonly descriptionKo: string };
  readonly summaryKo: string;
}

interface VoiceProfile {
  readonly rate: number;
  readonly pitch: number;
  readonly openScale: number;
  readonly priority: number;
  readonly hintKo: string;
}

const DEFAULT_VOICE_PROFILE: VoiceProfile = Object.freeze({
  rate: 1.0,
  pitch: 1.0,
  openScale: 1.0,
  priority: 1,
  hintKo: "자연스러운 기본 대화 톤",
});

const BUBBLE_VOICE_PROFILES: Readonly<Partial<Record<BubbleVariant, VoiceProfile>>> = Object.freeze({
  shout: Object.freeze({ rate: 1.2, pitch: 1.18, openScale: 1.18, priority: 5, hintKo: "크고 힘찬 외침 톤" }),
  angry: Object.freeze({ rate: 1.22, pitch: 1.22, openScale: 1.2, priority: 5, hintKo: "격앙된 분노 톤" }),
  explosive: Object.freeze({ rate: 1.26, pitch: 1.25, openScale: 1.22, priority: 6, hintKo: "강렬한 충격 외침 톤" }),
  thought: Object.freeze({ rate: 0.88, pitch: 0.9, openScale: 0.65, priority: 3, hintKo: "차분한 속마음 독백 톤" }),
  "cloud-soft": Object.freeze({ rate: 0.86, pitch: 0.92, openScale: 0.62, priority: 3, hintKo: "잔잔한 회상 독백 톤" }),
  whisper: Object.freeze({ rate: 0.84, pitch: 0.86, openScale: 0.55, priority: 4, hintKo: "낮고 조용한 속삭임 톤" }),
  scared: Object.freeze({ rate: 1.08, pitch: 1.12, openScale: 0.92, priority: 4, hintKo: "떨리는 긴장 톤" }),
  box: Object.freeze({ rate: 0.95, pitch: 0.96, openScale: 0.82, priority: 2, hintKo: "담담한 해설 톤" }),
  "comic-narrative": Object.freeze({ rate: 0.95, pitch: 0.96, openScale: 0.82, priority: 2, hintKo: "차분한 지문 해설 톤" }),
  system: Object.freeze({ rate: 1.04, pitch: 1.02, openScale: 0.78, priority: 2, hintKo: "또렷한 안내 음성 톤" }),
  "digital-code": Object.freeze({ rate: 1.06, pitch: 1.04, openScale: 0.76, priority: 2, hintKo: "단정한 통신 음성 톤" }),
  heart: Object.freeze({ rate: 0.96, pitch: 1.08, openScale: 0.92, priority: 3, hintKo: "부드럽고 밝은 톤" }),
  "sparkle-magical": Object.freeze({ rate: 0.96, pitch: 1.1, openScale: 0.95, priority: 3, hintKo: "맑고 울림 있는 톤" }),
});

const VISEME_OPEN_RATIO: Readonly<Record<CutVisemeId, number>> = Object.freeze({
  closed: 0,
  fv: 0.22,
  ee: 0.48,
  oo: 0.56,
  aa: 0.86,
});

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const BILABIAL_INITIALS = new Set([6, 7, 8, 17]); // ㅁ, ㅂ, ㅃ, ㅍ
const BILABIAL_CODAS = new Set([16, 17, 18, 26]); // ㅁ, ㅂ, ㅄ, ㅍ
const AA_MEDIALS = new Set([0, 2, 4, 6, 9]); // ㅏ, ㅑ, ㅓ, ㅕ, ㅘ
const OO_MEDIALS = new Set([8, 12, 13, 14, 17, 18]); // ㅗ, ㅛ, ㅜ, ㅝ, ㅠ, ㅡ
const SILENCE_RE = /^[\s.,!?;:~…·'"()[\]{}\-–—]+$/u;
const SFX_LEXICON_RE = /^(쿵|쾅|팡|휙|탁|짝|철컥|두근|번쩍|쏴아|우르릉|딸랑|삐빅|뚝|퍽|탕|촤악|콰앙|콰광|스윽|훅|뚜둑|삐이|칙|푸슉|끼익|덜컹|터엉|띠링|찰칵|부웅|휘익|우당탕)+[!~…\s]*$/u;

const roundTo = (v: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
const sortReadingOrder = <T extends { id: string; x: number; y: number }>(items: T[]): T[] =>
  items.sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));

function isCenterInsideFrame(cx: number, cy: number, frame: FrameEl): boolean {
  return cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height;
}

function isSfxTextElement(el: TextEl): boolean {
  const trimmed = el.text.trim();
  if (!trimmed) return false;
  if (el.sfxPresetId || (el.stroke && (el.strokeWidth ?? 0) > 0)) return true;
  return trimmed.length <= 12 && SFX_LEXICON_RE.test(trimmed);
}

function computeSfxIntensity(el: TextEl): number {
  const bangBoost = Math.min(0.25, (el.text.trim().match(/!/gu)?.length ?? 0) * 0.08);
  const sizeBoost = clamp(((el.fontSize || 24) - 18) / 48, 0, 0.35);
  const strokeBoost = el.stroke && (el.strokeWidth ?? 0) > 0 ? clamp((el.strokeWidth ?? 0) / 10, 0.08, 0.2) : 0;
  const boldBoost = el.fontStyle?.includes("bold") ? 0.08 : 0;
  return roundTo(clamp(0.32 + bangBoost + sizeBoost + strokeBoost + boldBoost, 0.2, 1), 2);
}

function decomposeCharToVisemes(ch: string): readonly CutVisemeId[] {
  if (SILENCE_RE.test(ch)) return ["closed"];
  const code = ch.codePointAt(0) ?? 0;
  if (code >= HANGUL_START && code <= HANGUL_END) {
    const idx = code - HANGUL_START;
    const initial = Math.floor(idx / 588);
    const medial = Math.floor((idx % 588) / 28);
    const coda = idx % 28;
    const seq: CutVisemeId[] = [];
    if (BILABIAL_INITIALS.has(initial)) seq.push("fv");
    seq.push(AA_MEDIALS.has(medial) ? "aa" : OO_MEDIALS.has(medial) ? "oo" : "ee");
    if (BILABIAL_CODAS.has(coda)) seq.push("fv");
    return seq;
  }
  if (/[ㅏㅑㅓㅕ]/u.test(ch)) return ["aa"];
  if (/[ㅣㅔㅐㅖㅒ]/u.test(ch)) return ["ee"];
  if (/[ㅗㅛㅜㅠㅡ]/u.test(ch)) return ["oo"];
  if (/[ㅁㅂㅃㅍ]/u.test(ch)) return ["fv"];
  const lower = ch.toLowerCase();
  if (lower === "a") return ["aa"];
  if (lower === "e" || lower === "i" || lower === "y") return ["ee"];
  if (lower === "o" || lower === "u") return ["oo"];
  if ("fvmbp".includes(lower)) return ["fv"];
  return ["closed"];
}

function selectVoiceProfile(bubbles: readonly BubbleEl[]): VoiceProfile {
  return bubbles.reduce<VoiceProfile>((best, bubble) => {
    const candidate = BUBBLE_VOICE_PROFILES[bubble.variant] ?? DEFAULT_VOICE_PROFILE;
    return candidate.priority > best.priority ? candidate : best;
  }, DEFAULT_VOICE_PROFILE);
}

function buildLipsyncKeyframes(
  dialogueText: string,
  durationSec: number,
  openScale: number,
): readonly CutLipsyncKeyframe[] {
  const chars = Array.from(dialogueText);
  if (chars.length === 0 || dialogueText.trim().length === 0) {
    return [{ timeSec: 0, viseme: "closed", openRatio: 0, charHint: "" }];
  }
  const speakingEndSec = Math.max(0.2, durationSec - 0.15);
  const slotSec = speakingEndSec / chars.length;
  const keyframes: CutLipsyncKeyframe[] = [];
  let lastTime = -1;

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] ?? "";
    const visemes = decomposeCharToVisemes(ch);
    const subStep = slotSec / visemes.length;
    for (let j = 0; j < visemes.length; j += 1) {
      const viseme = visemes[j] ?? "closed";
      const rawTime = Math.min(speakingEndSec, i * slotSec + j * subStep);
      const timeSec = keyframes.length === 0 ? roundTo(rawTime, 3) : roundTo(Math.max(lastTime + 0.001, rawTime), 3);
      if (timeSec > durationSec) continue;
      lastTime = timeSec;
      const openRatio = viseme === "closed" ? 0 : roundTo(clamp(VISEME_OPEN_RATIO[viseme] * openScale, 0.1, 1), 3);
      keyframes.push({ timeSec, viseme, openRatio, charHint: ch });
    }
  }
  const tail = keyframes[keyframes.length - 1];
  if (!tail || tail.viseme !== "closed") {
    keyframes.push({ timeSec: roundTo(Math.min(durationSec, Math.max(lastTime + 0.02, speakingEndSec)), 3), viseme: "closed", openRatio: 0, charHint: "" });
  }
  return keyframes;
}

function buildSfxCues(sfxTexts: readonly TextEl[], frame: FrameEl, durationSec: number): readonly CutSfxCue[] {
  const frameHeight = Math.max(frame.height, 1);
  return sfxTexts.map((el, index) => {
    const relY = clamp((el.y - frame.y) / frameHeight, 0, 0.92);
    const ratio = clamp(relY * 0.65 + ((index + 0.5) / sfxTexts.length) * 0.35, 0.05, 0.9);
    return { timeSec: roundTo(durationSec * ratio, 2), text: el.text.trim(), intensity: computeSfxIntensity(el) };
  });
}

function findFrameByCenter(cx: number, cy: number, frames: readonly FrameEl[]): number {
  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (frame && isCenterInsideFrame(cx, cy, frame)) return i;
  }
  return -1;
}

/** 보이는 프레임·말풍선·효과음 요소를 정렬해 결정론적 음성·립싱크 타임라인을 만든다. */
export function buildCutVoiceAndLipsyncTimeline(
  elements: readonly El[],
  options?: { readonly minCutDurationSec?: number; readonly baseCharsPerSec?: number },
): CutVoiceLipsyncTimeline {
  const minCutDurationSec = clamp(options?.minCutDurationSec ?? 1.8, 0.4, 30);
  const baseCharsPerSec = clamp(options?.baseCharsPerSec ?? 6.5, 1, 25);
  const frames = sortReadingOrder(elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden));
  const reducedMotionFallback = {
    mode: "static-captions" as const,
    descriptionKo: "움직임 줄이기 설정 시 립싱크 애니메이션 대신 정적 대사 자막과 컷별 체류 시간만 표시합니다.",
  };

  if (frames.length === 0) {
    return {
      totalDurationSec: 0,
      segmentCount: 0,
      segments: [],
      reducedMotionFallback,
      summaryKo: "표시 중인 컷이 없어 음성·립싱크 타임라인을 만들지 않았어요.",
    };
  }

  const frameIndexById = new Map(frames.map((frame, idx) => [frame.id, idx]));
  const bubblesByFrame: BubbleEl[][] = frames.map(() => []);
  const dialogueTextsByFrame: TextEl[][] = frames.map(() => []);
  const sfxTextsByFrame: TextEl[][] = frames.map(() => []);

  for (const el of elements) {
    if (el.hidden || el.type === "draw") continue;
    if (el.type === "bubble") {
      const idx = findFrameByCenter(el.x + el.width * 0.5, el.y + el.height * 0.5, frames);
      if (idx >= 0) bubblesByFrame[idx]?.push(el);
    } else if (el.type === "text") {
      const mapped = typeof el.frameClipId === "string" ? frameIndexById.get(el.frameClipId) : undefined;
      const textHeight = Math.max(el.fontSize || 20, 1) * Math.max(el.lineHeight ?? 1.2, 1);
      const idx = mapped ?? findFrameByCenter(el.x + el.width * 0.5, el.y + textHeight * 0.5, frames);
      if (idx < 0) continue;
      if (isSfxTextElement(el)) sfxTextsByFrame[idx]?.push(el);
      else if (el.text.trim().length > 0) dialogueTextsByFrame[idx]?.push(el);
    }
  }

  const segments: CutVoiceTimelineSegment[] = [];
  let cursorSec = 0;
  let totalKeyframes = 0;
  let totalSfxCues = 0;

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (!frame) continue;
    const bubbles = sortReadingOrder(bubblesByFrame[i] ?? []);
    const dialogueTexts = sortReadingOrder(dialogueTextsByFrame[i] ?? []);
    const sfxTexts = sortReadingOrder(sfxTextsByFrame[i] ?? []);
    const dialogueText = [...bubbles, ...dialogueTexts].map((item) => item.text.trim()).filter(Boolean).join(" ");
    const voiceProfile = selectVoiceProfile(bubbles);
    const spokenChars = dialogueText.replace(/\s+/gu, "").length;
    const speechDuration = spokenChars > 0 ? spokenChars / (baseCharsPerSec * voiceProfile.rate) + 0.55 : 0;
    const sfxPad = sfxTexts.length > 0 ? Math.min(1.2, sfxTexts.length * 0.35) : 0;
    const durationSec = roundTo(Math.max(minCutDurationSec, speechDuration + sfxPad), 2);
    const startSec = roundTo(cursorSec, 2);
    const lipsyncKeyframes = buildLipsyncKeyframes(dialogueText, durationSec, voiceProfile.openScale);
    const sfxCues = buildSfxCues(sfxTexts, frame, durationSec);

    segments.push({
      frameId: frame.id,
      startSec,
      durationSec,
      dialogueText,
      speechRate: voiceProfile.rate,
      speechPitch: voiceProfile.pitch,
      voiceHintKo: voiceProfile.hintKo,
      lipsyncKeyframes,
      sfxCues,
    });
    cursorSec = roundTo(startSec + durationSec, 2);
    totalKeyframes += lipsyncKeyframes.length;
    totalSfxCues += sfxCues.length;
  }

  const totalDurationSec = roundTo(cursorSec, 2);
  return {
    totalDurationSec,
    segmentCount: segments.length,
    segments,
    reducedMotionFallback,
    summaryKo: `총 ${segments.length}개 컷 · 약 ${totalDurationSec.toFixed(1)}초 분량의 립싱크 키프레임 ${totalKeyframes}개와 효과음 큐 ${totalSfxCues}개를 구성했어요.`,
  };
}
