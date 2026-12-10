/**
 * /design 인쇄 원고 견본의 이름표 표(ko/en 쌍). 견본이 보여 주는 값은 모두 핵의 정본 표에서 온다.
 */
import type { Bi, PlateId, SfxId, StampKind, StatusMarkKind } from "@/shared/components/manuscript/core/print-types";

export const SPECIMEN_TITLE: Bi = { ko: "인쇄 원고 재료", en: "Print manuscript materials" };

export const PLATE_NAMES: Readonly<Record<PlateId, Bi>> = {
  vermilion: { ko: "주홍", en: "Vermilion" },
  teal: { ko: "청록", en: "Teal" },
  amber: { ko: "호박", en: "Amber" },
  blue: { ko: "파랑", en: "Blue" },
  green: { ko: "초록", en: "Green" },
};

export const PART_TITLES = {
  plates: { ko: "판 다섯 · 망점 다섯 단", en: "Five plates · five tone steps" },
  contrast: { ko: "종이 위 대비 — 판은 면에만, 선·글자는 먹", en: "Contrast on paper — plates fill faces, ink draws lines" },
  lines: { ko: "선 네 단계 · 대체 빗금", en: "Four line weights · fallback hatch" },
  labels: { ko: "망점 번짐 면 · 이름표 층(언제나 0°)", en: "Tone field · label layer (always 0°)" },
  balloons: { ko: "말풍선 다섯", en: "Five balloons" },
  sfx: { ko: "효과음 여덟", en: "Eight sound effects" },
  stamps: { ko: "도장 여덟 · 상태 일곱", en: "Eight stamps · seven status marks" },
  motion: { ko: "움직임 동사 열넷", en: "Fourteen motion verbs" },
} as const satisfies Record<string, Bi>;

export const CONTRAST_HEAD = {
  plate: { ko: "재료", en: "Material" },
  ratio: { ko: "종이 위 대비", en: "On paper" },
  use: { ko: "쓰는 곳", en: "Use" },
  ink: { ko: "먹", en: "Ink" },
  sketch: { ko: "밑그림", en: "Sketch" },
  lines: { ko: "선·글자", en: "Lines, text" },
  faces: { ko: "면만", en: "Faces only" },
  unread: { ko: "화면에서 셈", en: "Measured on screen" },
} as const satisfies Record<string, Bi>;

export const LINE_NAMES = {
  hair: { ko: "머리카락", en: "Hair" },
  line: { ko: "선", en: "Line" },
  bold: { ko: "굵은 선", en: "Bold" },
  brush: { ko: "붓", en: "Brush" },
} as const satisfies Record<string, Bi>;

export const HATCH_NAMES = {
  dense: { ko: "70% 대체 빗금", en: "70% fallback hatch" },
  light: { ko: "30% 대체 빗금", en: "30% fallback hatch" },
} as const satisfies Record<string, Bi>;

export const BALLOON_SAMPLES = [
  { kind: "say", text: { ko: "말", en: "Say" }, tail: [22, 128] },
  { kind: "shout", text: { ko: "외침!", en: "Shout!" }, tail: [80, 130] },
  { kind: "think", text: { ko: "생각", en: "Think" }, tail: [20, 132] },
  { kind: "narration", text: { ko: "나레이션", en: "Narration" }, tail: undefined },
  { kind: "whisper", text: { ko: "속삭임", en: "Whisper" }, tail: [76, 126] },
] as const;

/** 효과음 견본: 한 그림 = 판 하나라 칸마다 다른 판을 보인다. */
export const SFX_SAMPLES: readonly { readonly glyph: SfxId; readonly plate: PlateId }[] = [
  { glyph: "sseuk", plate: "vermilion" },
  { glyph: "tak", plate: "teal" },
  { glyph: "teong", plate: "blue" },
  { glyph: "tuk", plate: "amber" },
  { glyph: "chak", plate: "green" },
  { glyph: "bang", plate: "vermilion" },
  { glyph: "q", plate: "teal" },
  { glyph: "404", plate: "blue" },
];

export const STAMP_SAMPLES: readonly StampKind[] = ["estimate", "sample", "example", "simulation", "planned", "blank", "done", "saved"];
export const STATUS_SAMPLES: readonly StatusMarkKind[] = ["half", "alert", "blocked", "draft", "done", "filled", "empty"];

export const LABEL_SLOTS_TEXT = {
  nib: { ko: "펜촉", en: "Nib" },
  dots: { ko: "판 망점", en: "Plate dots" },
  hatch: { ko: "밑그림 빗금", en: "Sketch hatch" },
} as const satisfies Record<string, Bi>;
