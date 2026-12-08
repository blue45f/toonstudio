/**
 * Studio Motion FX — 작품 doc 정규화(`readWorkFx`) 순수 코어 리프.
 *
 * 초기 진입 그래프(`studio-creator-work-project.ts`)가 무거운 파티클·오디오·렌더
 * 프리셋 본문을 끌고 들어오지 않도록 스키마 정규화와 허용 ID 집합만 분리한다.
 */

export type SeqMarkAnim = "focus" | "flash" | "zoompulse" | "shake";

export interface WorkCutFx {
  reveal: string;
  emphasis: string;
  sfx?: { preset: string };
  bgmShift?: { mood: string };
  seq?: WorkCutSeq;
}

export interface WorkCutSeqMark {
  x: number;
  y: number;
  w: number;
  h: number;
  delayMs: number;
  anim: SeqMarkAnim;
}

export interface WorkCutSeq {
  marks: WorkCutSeqMark[];
}

/** 컷당 연출 마크 상한 — 과밀 오버레이(가독성·성능)를 막는 직렬화 규약. */
export const SEQ_MAX_MARKS = 8;
/** 마크 지연 상한(ms) — 컷 하나에서 10초 넘게 기다리는 연출은 스크롤 리듬을 깬다. */
export const SEQ_MAX_DELAY_MS = 10000;

export interface WorkFxSettings {
  reveal: string;
  ambient: string;
  bgmMood: string;
  bgmUrl: string;
  bgmVolume: number;
  cuts: WorkCutFx[];
}

export const DEFAULT_WORK_FX: WorkFxSettings = {
  reveal: "none",
  ambient: "none",
  bgmMood: "",
  bgmUrl: "",
  bgmVolume: 0.5,
  cuts: [],
};

export const REVEAL_WORK_FX_IDS = [
  "none",
  "fade",
  "fade-up",
  "zoom-in",
  "zoom-out",
  "slide-in",
  "slide-right",
  "drop",
  "rotate-in",
  "blur-in",
] as const;

export const EMPHASIS_WORK_FX_IDS = [
  "none",
  "shake",
  "punch",
  "flash",
  "pop",
  "tilt",
] as const;

export const SFX_STINGER_WORK_FX_IDS = [
  "heartbeat",
  "thud",
  "whoosh",
  "sparkle",
  "tension",
  "hit",
  "droplet",
  "fanfare",
] as const;

export const AMBIENT_WORK_FX_IDS = [
  "none",
  "rain",
  "snow",
  "petals",
  "sparkle",
  "embers",
  "bokeh",
  "leaves",
  "pollen",
  "stars",
  "dust",
] as const;

export const SEQ_MARK_WORK_FX_ANIMS: readonly SeqMarkAnim[] = [
  "focus",
  "flash",
  "zoompulse",
  "shake",
];

const REVEAL_ID_SET = new Set<string>(REVEAL_WORK_FX_IDS);
const EMPHASIS_ID_SET = new Set<string>(EMPHASIS_WORK_FX_IDS);
const SFX_STINGER_ID_SET = new Set<string>(SFX_STINGER_WORK_FX_IDS);
const AMBIENT_ID_SET = new Set<string>(AMBIENT_WORK_FX_IDS);
const SEQ_MARK_ANIM_SET = new Set<string>(SEQ_MARK_WORK_FX_ANIMS);

function isRevealId(v: unknown): v is string {
  return typeof v === "string" && REVEAL_ID_SET.has(v);
}

function isEmphasisId(v: unknown): v is string {
  return typeof v === "string" && EMPHASIS_ID_SET.has(v);
}

function isSfxStingerId(v: unknown): v is string {
  return typeof v === "string" && SFX_STINGER_ID_SET.has(v);
}

function isAmbientId(v: unknown): v is string {
  return typeof v === "string" && AMBIENT_ID_SET.has(v);
}

function isSeqMarkAnim(v: unknown): v is SeqMarkAnim {
  return typeof v === "string" && SEQ_MARK_ANIM_SET.has(v);
}

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function readSeqMark(v: unknown): WorkCutSeqMark | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!isSeqMarkAnim(o.anim)) return null;
  if (!isFiniteNumber(o.x) || !isFiniteNumber(o.y) || !isFiniteNumber(o.w) || !isFiniteNumber(o.h)) {
    return null;
  }
  const x = clamp01(o.x);
  const y = clamp01(o.y);
  const w = Math.min(1 - x, Math.max(0, o.w));
  const h = Math.min(1 - y, Math.max(0, o.h));
  if (w <= 0 || h <= 0) return null;
  const delayMs = isFiniteNumber(o.delayMs)
    ? Math.round(Math.min(SEQ_MAX_DELAY_MS, Math.max(0, o.delayMs)))
    : 0;
  return { x, y, w, h, delayMs, anim: o.anim };
}

function readCutSeq(v: unknown): WorkCutFx["seq"] {
  if (!v || typeof v !== "object") return undefined;
  const marks = (v as Record<string, unknown>).marks;
  if (!Array.isArray(marks)) return undefined;
  const out: WorkCutSeqMark[] = [];
  for (const m of marks) {
    const mark = readSeqMark(m);
    if (mark) out.push(mark);
    if (out.length >= SEQ_MAX_MARKS) break;
  }
  return out.length > 0 ? { marks: out } : undefined;
}

function readCutSfx(v: unknown): WorkCutFx["sfx"] {
  if (!v || typeof v !== "object") return undefined;
  const preset = (v as Record<string, unknown>).preset;
  return isSfxStingerId(preset) ? { preset } : undefined;
}

function readCutBgmShift(v: unknown): WorkCutFx["bgmShift"] {
  if (!v || typeof v !== "object") return undefined;
  const mood = (v as Record<string, unknown>).mood;
  return typeof mood === "string" && mood !== "" ? { mood } : undefined;
}

function normalizeCutFx(v: unknown): WorkCutFx {
  if (!v || typeof v !== "object") return { reveal: "", emphasis: "none" };
  const o = v as Record<string, unknown>;
  const cut: WorkCutFx = {
    reveal: o.reveal === "" || isRevealId(o.reveal) ? (o.reveal as string) : "",
    emphasis: isEmphasisId(o.emphasis) ? o.emphasis : "none",
  };
  const sfx = readCutSfx(o.sfx);
  if (sfx) cut.sfx = sfx;
  const bgmShift = readCutBgmShift(o.bgmShift);
  if (bgmShift) cut.bgmShift = bgmShift;
  const seq = readCutSeq(o.seq);
  if (seq) cut.seq = seq;
  return cut;
}

/**
 * 작품 doc(자유 JSON)에서 fx 설정을 안전하게 읽어 정규화한다.
 * 누락·잘못된 값은 기본값으로 채운다(하위호환 — 구버전 작품엔 fx가 없다).
 */
export function readWorkFx(doc: unknown): WorkFxSettings {
  const fx = (doc as { fx?: unknown } | null | undefined)?.fx;
  if (!fx || typeof fx !== "object") return { ...DEFAULT_WORK_FX };
  const o = fx as Record<string, unknown>;
  return {
    reveal: isRevealId(o.reveal) ? o.reveal : DEFAULT_WORK_FX.reveal,
    ambient: isAmbientId(o.ambient) ? o.ambient : DEFAULT_WORK_FX.ambient,
    bgmMood: typeof o.bgmMood === "string" ? o.bgmMood : DEFAULT_WORK_FX.bgmMood,
    bgmUrl: typeof o.bgmUrl === "string" ? o.bgmUrl : DEFAULT_WORK_FX.bgmUrl,
    bgmVolume: typeof o.bgmVolume === "number" ? clamp01(o.bgmVolume) : DEFAULT_WORK_FX.bgmVolume,
    cuts: Array.isArray(o.cuts) ? o.cuts.map(normalizeCutFx) : [],
  };
}
