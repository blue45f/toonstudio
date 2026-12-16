/**
 * 캐릭터 정체성 앵커 — 고정 특징과 가변 속성을 나눠 관리하는 공통 기반.
 *
 * 캐릭터 카드·삼면도 시트·바이블이 각자 외형 설명을 들고 있으면 컷마다
 * 설명이 조금씩 달라진다. 앵커는 그중 "바뀌면 다른 사람이 되는 것"만
 * 고정 토큰으로 뽑아 두고, 각도·표정·조명·포즈·의상 버전처럼 컷마다
 * 바뀌는 값은 가변 속성으로 따로 둔다.
 *
 * - 고정 토큰: 머리 모양·색, 눈, 흉터·점 같은 식별 요소, 의상 핵심,
 *   색 팔레트(색상 코드), 체형
 * - 가변 속성: 각도, 표정, 조명, 포즈, 의상 버전
 * - 지시문 조립은 고정 토큰을 항상 넣고 가변 속성만 갈아 끼운다.
 *
 * 전부 순수 함수다. 저장·네트워크·생성 호출은 이 모듈이 하지 않는다.
 */

export type FixedTraitCategory =
  | "hair"
  | "eyes"
  | "mark"
  | "outfit-core"
  | "palette"
  | "build"
  | "extra";

export const FIXED_TRAIT_CATEGORY_LABELS: Readonly<Record<FixedTraitCategory, string>> = {
  hair: "머리",
  eyes: "눈",
  mark: "식별 요소",
  "outfit-core": "의상 핵심",
  palette: "색 팔레트",
  build: "체형",
  extra: "그 밖의 고정 특징",
};

/** 팔레트 색 한 칸. code 는 `#RRGGBB` 또는 `oklch(...)` 문자열이다. */
export interface IdentityPaletteColor {
  readonly part: string;
  readonly code: string;
}

/** 바뀌면 다른 사람이 되는 고정 특징 묶음. */
export interface IdentityFixedTraits {
  readonly hairStyle: string;
  readonly hairColor: string;
  readonly eyes: string;
  /** 흉터·점·문신·고정 소품처럼 그 사람을 알아보는 요소. */
  readonly marks: readonly string[];
  /** 의상이 바뀌어도 남는 핵심(실루엣·대표 소품·고정 장식). */
  readonly outfitCore: string;
  readonly palette: readonly IdentityPaletteColor[];
  readonly build: string;
  /** 위 칸에 안 들어가는 고정 특징. */
  readonly extra: readonly string[];
  /** 어떤 컷에서도 하면 안 되는 것. 일관성 점검이 이 말을 찾는다. */
  readonly prohibitions: readonly string[];
}

export interface CharacterIdentityAnchor {
  readonly characterId: string;
  readonly name: string;
  /** 컷 설명에서 이 캐릭터를 부르는 짧은 호출명. 예: `@seoa` */
  readonly handle: string;
  readonly fixed: IdentityFixedTraits;
  /** 고를 수 있는 의상 버전 이름. 비어 있으면 의상 핵심만 쓴다. */
  readonly outfitVersions: readonly string[];
}

/** 컷마다 바뀌는 값. 비워 두면 그 항목은 지시문에 넣지 않는다. */
export interface IdentityVariableAttributes {
  readonly angle: string;
  readonly expression: string;
  readonly lighting: string;
  readonly pose: string;
  readonly outfitVersion: string;
}

export const EMPTY_VARIABLE_ATTRIBUTES: IdentityVariableAttributes = Object.freeze({
  angle: "",
  expression: "",
  lighting: "",
  pose: "",
  outfitVersion: "",
});

export interface VariableOption {
  readonly id: string;
  readonly label: string;
  /** 지시문에 그대로 들어가는 조각. */
  readonly fragment: string;
}

export const ANGLE_OPTIONS: readonly VariableOption[] = [
  { id: "front", label: "정면", fragment: "정면 각도" },
  { id: "three-quarter", label: "반측면", fragment: "반측면 각도" },
  { id: "side", label: "측면", fragment: "측면 각도" },
  { id: "back", label: "뒷모습", fragment: "뒷모습 각도" },
  { id: "high", label: "하이앵글", fragment: "위에서 내려다보는 각도" },
  { id: "low", label: "로우앵글", fragment: "아래에서 올려다보는 각도" },
  { id: "close-up", label: "얼굴 클로즈업", fragment: "얼굴 클로즈업" },
];

export const EXPRESSION_OPTIONS: readonly VariableOption[] = [
  { id: "neutral", label: "무표정", fragment: "무표정" },
  { id: "smile", label: "웃음", fragment: "밝게 웃는 표정" },
  { id: "anger", label: "분노", fragment: "화난 표정" },
  { id: "sadness", label: "슬픔", fragment: "슬픈 표정" },
  { id: "surprise", label: "놀람", fragment: "놀란 표정" },
  { id: "serious", label: "진지", fragment: "진지한 표정" },
];

export const LIGHTING_OPTIONS: readonly VariableOption[] = [
  { id: "daylight", label: "낮 자연광", fragment: "낮 자연광" },
  { id: "sunset", label: "노을", fragment: "노을빛" },
  { id: "night", label: "밤", fragment: "밤 조명" },
  { id: "indoor", label: "실내등", fragment: "실내 조명" },
  { id: "backlight", label: "역광", fragment: "역광" },
];

export const POSE_OPTIONS: readonly VariableOption[] = [
  { id: "standing", label: "서 있기", fragment: "서 있는 자세" },
  { id: "sitting", label: "앉기", fragment: "앉은 자세" },
  { id: "running", label: "달리기", fragment: "달리는 자세" },
  { id: "reaching", label: "손 뻗기", fragment: "손을 뻗는 자세" },
  { id: "looking-back", label: "돌아보기", fragment: "돌아보는 자세" },
];

/** 고정 토큰 한 개. 지시문 조립과 점검, 패널 표시가 같은 목록을 쓴다. */
export interface FixedTraitToken {
  readonly id: string;
  readonly category: FixedTraitCategory;
  readonly label: string;
  readonly value: string;
}

export interface IdentityAnchorInput {
  readonly characterId: string;
  readonly name: string;
  readonly handle?: string;
  readonly fixed?: Partial<IdentityFixedTraits>;
  readonly outfitVersions?: readonly string[];
}

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function cleanList(values: readonly string[] | undefined): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values ?? []) {
    const value = clean(raw);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return Object.freeze(out);
}

/**
 * 색상 코드를 한 모양으로 맞춘다. `#rgb`·`#rrggbb` 는 대문자 6자리로,
 * `oklch(...)` 는 공백만 정리해 그대로 둔다. 그 밖의 값은 null.
 */
export function normalizePaletteCode(raw: string): string | null {
  const value = clean(raw);
  const short = /^#([0-9a-fA-F]{3})$/.exec(value);
  if (short) {
    const [r, g, b] = short[1].toUpperCase().split("");
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toUpperCase();
  if (/^oklch\([^()]+\)$/i.test(value)) return value.toLowerCase();
  return null;
}

function cleanPalette(
  colors: readonly IdentityPaletteColor[] | undefined,
): readonly IdentityPaletteColor[] {
  const seenParts = new Set<string>();
  const out: IdentityPaletteColor[] = [];
  for (const color of colors ?? []) {
    const part = clean(color.part);
    const code = normalizePaletteCode(color.code);
    if (!part || !code || seenParts.has(part)) continue;
    seenParts.add(part);
    out.push(Object.freeze({ part, code }));
  }
  return Object.freeze(out);
}

/** 이름이나 id에서 호출명을 만든다. 영문·숫자가 없으면 id를 쓴다. */
export function normalizeIdentityHandle(raw: string, fallbackId: string): string {
  const slug = clean(raw)
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug) return `@${slug}`;
  const fallback = clean(fallbackId)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return fallback ? `@${fallback}` : "@character";
}

/** 입력값을 정리해 앵커를 만든다. 빈 칸은 빈 채로 두고 지어내지 않는다. */
export function createIdentityAnchor(input: IdentityAnchorInput): CharacterIdentityAnchor {
  const characterId = clean(input.characterId) || "character";
  const name = clean(input.name) || characterId;
  const fixed = input.fixed ?? {};
  return Object.freeze({
    characterId,
    name,
    handle: normalizeIdentityHandle(input.handle ?? name, characterId),
    fixed: Object.freeze({
      hairStyle: clean(fixed.hairStyle),
      hairColor: clean(fixed.hairColor),
      eyes: clean(fixed.eyes),
      marks: cleanList(fixed.marks),
      outfitCore: clean(fixed.outfitCore),
      palette: cleanPalette(fixed.palette),
      build: clean(fixed.build),
      extra: cleanList(fixed.extra),
      prohibitions: cleanList(fixed.prohibitions),
    }),
    outfitVersions: cleanList(input.outfitVersions),
  });
}

/** 앵커에서 고정 토큰 목록을 뽑는다. 빈 칸은 토큰을 만들지 않는다. */
export function fixedTraitTokens(anchor: CharacterIdentityAnchor): readonly FixedTraitToken[] {
  const { fixed } = anchor;
  const tokens: FixedTraitToken[] = [];
  const push = (category: FixedTraitCategory, label: string, value: string) => {
    if (value) tokens.push({ id: `${category}:${label}`, category, label, value });
  };
  push("hair", "머리 모양", fixed.hairStyle);
  push("hair", "머리 색", fixed.hairColor);
  push("eyes", "눈", fixed.eyes);
  fixed.marks.forEach((mark, index) => push("mark", `식별 요소 ${index + 1}`, mark));
  push("outfit-core", "의상 핵심", fixed.outfitCore);
  for (const color of fixed.palette) push("palette", color.part, color.code);
  push("build", "체형", fixed.build);
  fixed.extra.forEach((item, index) => push("extra", `고정 특징 ${index + 1}`, item));
  return Object.freeze(tokens);
}

/** 고정 토큰이 몇 칸 채워졌는지. 패널의 완성도 표시용이다. */
export function identityAnchorCompleteness(anchor: CharacterIdentityAnchor): {
  readonly filled: number;
  readonly total: number;
  readonly missingLabels: readonly string[];
} {
  const { fixed } = anchor;
  const slots: readonly (readonly [string, boolean])[] = [
    ["머리 모양", Boolean(fixed.hairStyle)],
    ["머리 색", Boolean(fixed.hairColor)],
    ["눈", Boolean(fixed.eyes)],
    ["식별 요소", fixed.marks.length > 0],
    ["의상 핵심", Boolean(fixed.outfitCore)],
    ["색 팔레트", fixed.palette.length > 0],
    ["체형", Boolean(fixed.build)],
  ];
  const missingLabels = slots.filter(([, filled]) => !filled).map(([label]) => label);
  return {
    filled: slots.length - missingLabels.length,
    total: slots.length,
    missingLabels: Object.freeze(missingLabels),
  };
}

export interface AssemblePromptOptions {
  /** 이번 컷에서 일어나는 일. 고정·가변 뒤에 붙는다. */
  readonly scene?: string;
}

/**
 * 생성 지시문을 조립한다.
 * 고정 토큰은 가변 속성이 무엇이든 항상 들어가고, 가변 속성은 값이
 * 있는 것만 붙는다. 같은 앵커에서 각도만 바꾸면 고정 부분은 글자
 * 하나까지 같다.
 */
export function assembleIdentityPrompt(
  anchor: CharacterIdentityAnchor,
  variable: IdentityVariableAttributes = EMPTY_VARIABLE_ATTRIBUTES,
  options: AssemblePromptOptions = {},
): string {
  const tokens = fixedTraitTokens(anchor);
  const fixedLine =
    tokens.length > 0
      ? tokens.map((token) => `${token.label}: ${token.value}`).join(", ")
      : "고정 특징 미입력";
  const variableParts = [
    clean(variable.angle),
    clean(variable.expression),
    clean(variable.lighting),
    clean(variable.pose),
    clean(variable.outfitVersion) ? `의상: ${clean(variable.outfitVersion)}` : "",
  ].filter(Boolean);
  const lines = [
    `${anchor.name} (${anchor.handle})`,
    `[고정 특징] ${fixedLine}`,
  ];
  if (variableParts.length > 0) lines.push(`[이번 컷] ${variableParts.join(", ")}`);
  const scene = clean(options.scene);
  if (scene) lines.push(`[장면] ${scene}`);
  if (anchor.fixed.prohibitions.length > 0) {
    lines.push(`[하지 않기] ${anchor.fixed.prohibitions.join(", ")}`);
  }
  return lines.join("\n");
}

export const IDENTITY_ANCHOR_SERIALIZE_VERSION = 1;

export interface SerializedIdentityAnchor {
  readonly version: typeof IDENTITY_ANCHOR_SERIALIZE_VERSION;
  readonly anchor: CharacterIdentityAnchor;
}

/** 저장·공유용 JSON 문자열. 읽을 때는 parseIdentityAnchor를 쓴다. */
export function serializeIdentityAnchor(anchor: CharacterIdentityAnchor): string {
  const payload: SerializedIdentityAnchor = {
    version: IDENTITY_ANCHOR_SERIALIZE_VERSION,
    anchor,
  };
  return JSON.stringify(payload, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

function stringListField(record: Record<string, unknown>, key: string): readonly string[] {
  const value = record[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * serializeIdentityAnchor 결과를 되읽는다. 모양이 다르거나 버전이
 * 맞지 않으면 null을 돌려주고, 부분적으로 깨진 칸은 비워서 살린다.
 */
export function parseIdentityAnchor(raw: string): CharacterIdentityAnchor | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== IDENTITY_ANCHOR_SERIALIZE_VERSION) return null;
  const anchor = parsed.anchor;
  if (!isRecord(anchor)) return null;
  const fixed = isRecord(anchor.fixed) ? anchor.fixed : {};
  const paletteRaw = Array.isArray(fixed.palette) ? fixed.palette : [];
  const palette = paletteRaw.flatMap((entry) =>
    isRecord(entry)
      ? [{ part: stringField(entry, "part"), code: stringField(entry, "code") }]
      : [],
  );
  return createIdentityAnchor({
    characterId: stringField(anchor, "characterId"),
    name: stringField(anchor, "name"),
    handle: stringField(anchor, "handle"),
    outfitVersions: stringListField(anchor, "outfitVersions"),
    fixed: {
      hairStyle: stringField(fixed, "hairStyle"),
      hairColor: stringField(fixed, "hairColor"),
      eyes: stringField(fixed, "eyes"),
      marks: stringListField(fixed, "marks"),
      outfitCore: stringField(fixed, "outfitCore"),
      palette,
      build: stringField(fixed, "build"),
      extra: stringListField(fixed, "extra"),
      prohibitions: stringListField(fixed, "prohibitions"),
    },
  });
}
