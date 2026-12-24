/**
 * 실시간 문서가 주고받는 글자와 말풍선의 서식.
 *
 * 웹 편집기와 서버가 이 표 하나로 받을 속성과 값을 정한다. 웹이 모르는 속성은 글자 하나에만 적혀 있어도 원고 전체의 편집이 거절되고,
 * 서버만 모르는 속성은 공동 편집을 끊는다. 이상한 값은 그리는 쪽이 이미 걸러 쓰므로, 여기서는 편집기가 만드는 값보다 넉넉하게 받는다.
 */

/** 줄바꿈·도형 흘리기·기준선을 읽는 편집기가 알리는 기능 이름. */
export const STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY = "studio-crdt-text-layout-v1";
/** 구간 서식·글자 이동·외곽선 순서와 보조 꼬리의 부착 대상을 읽는 편집기가 알리는 기능 이름. */
export const STUDIO_CRDT_LETTERING_CAPABILITY = "studio-crdt-lettering-v1";
/** 글자 뒤의 색 상자와 글자의 가로·세로 비율을 읽는 편집기가 알리는 기능 이름. */
export const STUDIO_CRDT_TEXT_BOX_CAPABILITY = "studio-crdt-text-box-v1";

type Check = (value: unknown) => boolean;
interface LetteringProperty {
  readonly accepts: Check;
  /** 이 속성을 모르는 편집기는 요소를 통째로 잃으므로, 적힌 기능을 알린 편집기와만 주고받는다. `null`이면 배포된 편집기가 모두 읽는다. */
  readonly reader: string | null;
}

const MAX_NUMBER = 10_000_000;
const MAX_TEXT_LENGTH = 64 * 1024;
const MAX_ID_LENGTH = 160;
/** 편집기는 요소 하나에 64구간까지만 적는다. */
const MAX_SPANS = 256;
/** 편집기는 읽기를 80자까지만 적는다. */
const MAX_RUBY_LENGTH = 256;
/** 편집기는 보조 꼬리를 둘까지만 단다. */
const MAX_TAIL_ANCHORS = 16;

const isBoolean: Check = (value) => typeof value === "boolean";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX_NUMBER;
const isSize: Check = (value) => isNumber(value) && value >= 0;
const isLabel: Check = (value) => typeof value === "string" && value.length <= 512 && !value.includes("\0");
const oneOf = (...names: readonly string[]): Check => (value) => typeof value === "string" && names.includes(value);
const listOf = (accepts: Check, limit = Number.POSITIVE_INFINITY): Check => (value) => Array.isArray(value) && value.length <= limit && value.every(accepts);
const isPlainText = (limit: number): Check => (value) =>
  typeof value === "string" && value.length > 0 && value.length <= limit && !/\p{Cc}/u.test(value);

type Fields = Readonly<Record<string, Check>>;
/** `required`의 칸이 모두 있고, 여기 적은 칸만 있는 객체인지. */
const isRecordOf = (required: Fields, optional: Fields = {}) => {
  const fields = new Map([...Object.entries(required), ...Object.entries(optional)]);
  return (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.keys(required).every((key) => Object.hasOwn(value, key))
    && Object.entries(value).every(([key, field]) => fields.get(key)?.(field) === true);
};

const isOffset: Check = (value) => isNumber(value) && Number.isInteger(value) && value >= 0 && value <= MAX_TEXT_LENGTH;
/**
 * 글의 구간마다 적은 값의 목록. 구간이 글보다 길어도 받는다. 서식을 단 뒤 글을 줄이는 흔한 편집이 막히지 않아야 하고, 그리는 쪽은 넘친 구간을 버린다.
 */
const spansOf = (required: Fields, optional?: Fields): Check => {
  const isSpan = isRecordOf({ start: isOffset, end: isOffset, ...required }, optional);
  return listOf((value) => isSpan(value) && Number(value.start) < Number(value.end), MAX_SPANS);
};

const FONT_STYLE = oneOf("normal", "bold", "italic", "bold italic");
const layout = (accepts: Check): LetteringProperty => ({ accepts, reader: STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY });
const lettering = (accepts: Check): LetteringProperty => ({ accepts, reader: STUDIO_CRDT_LETTERING_CAPABILITY });
const textBox = (accepts: Check): LetteringProperty => ({ accepts, reader: STUDIO_CRDT_TEXT_BOX_CAPABILITY });
const everyReader = (accepts: Check): LetteringProperty => ({ accepts, reader: null });

const RANGE_FORMATS = lettering(spansOf({}, { fontSize: isSize, fontStyle: FONT_STYLE, textColor: isLabel }));
const RUBY_SPANS = everyReader(spansOf({ ruby: isPlainText(MAX_RUBY_LENGTH) }));
/** 글자와 말풍선에서 줄의 모양을 바꾸는 값. `dynamicText`는 줄 길이를 고르게 나눈다. */
const LINE_FIT = { textHorizontalRatio: textBox(isSize), textVerticalRatio: textBox(isSize), dynamicText: textBox(isBoolean) };

const PROPERTIES: Readonly<Record<"text" | "bubble", Readonly<Record<string, LetteringProperty>>>> = {
  text: {
    wrapInBox: layout(isBoolean),
    flowInsideCircle: layout(isBoolean),
    flowInsideTriangle: layout(isBoolean),
    flowEllipseHeight: layout(isNumber),
    flowShapeId: layout((value) => typeof value === "string" && value.length <= MAX_ID_LENGTH && !value.includes("\0")),
    baselineShift: layout(isNumber),
    dominantBaseline: layout(oneOf("alphabetic", "central", "hanging", "ideographic")),
    alignmentBaseline: layout(oneOf("alphabetic", "central", "hanging")),
    flowShiftX: lettering(isNumber),
    flowShiftY: lettering(isNumber),
    paintOrder: lettering(oneOf("fill", "stroke")),
    glyphOffsets: lettering(listOf(isRecordOf({ dx: isNumber, dy: isNumber }))),
    sfxPresetId: lettering(isPlainText(MAX_ID_LENGTH)),
    textBackgroundEnabled: textBox(isBoolean),
    textBackgroundColor: textBox(isLabel),
    textBackgroundAlpha: textBox(isSize),
    textBackgroundPaddingPx: textBox(isSize),
    ...LINE_FIT,
    rangeFormats: RANGE_FORMATS,
    rubySpans: RUBY_SPANS,
  },
  bubble: {
    ...LINE_FIT,
    extraTailAnchorIds: lettering(listOf(isPlainText(MAX_ID_LENGTH), MAX_TAIL_ANCHORS)),
    extraTailAnchorPoints: lettering(listOf(isRecordOf({ x: isNumber, y: isNumber }), MAX_TAIL_ANCHORS)),
    rangeFormats: RANGE_FORMATS,
    rubySpans: RUBY_SPANS,
    starPoints: everyReader(isNumber),
    outlineStyle: everyReader(oneOf("rough", "wobbly")),
  },
};

/** 요소 종류마다 이 표가 맡는 속성의 이름. */
export const STUDIO_CRDT_LETTERING_KEYS = {
  text: Object.keys(PROPERTIES.text),
  bubble: Object.keys(PROPERTIES.bubble),
} as const;

/** 서식의 값이 맞는지. 이 표에 없는 속성은 참으로 답하고, 받을지와 값은 부르는 쪽이 정한다. */
export function isValidStudioCrdtLettering(type: string, key: string, value: unknown): boolean {
  if (type !== "text" && type !== "bubble") return true;
  const properties = PROPERTIES[type];
  return !Object.hasOwn(properties, key) || properties[key]?.accepts(value) === true;
}

/** 실시간 기록의 한 칸(`prop:paintOrder`처럼 적는다)을 읽는 데 필요한 기능 이름. 누구나 읽거나 이 표에 없는 속성이면 `null`이다. */
export function studioCrdtLetteringReader(recordKey: string | null): string | null {
  const property = recordKey?.match(/^(?:base|prop|unset):(.+)$/u)?.[1];
  if (property === undefined) return null;
  const properties = Object.values(PROPERTIES).find((known) => Object.hasOwn(known, property));
  return properties?.[property]?.reader ?? null;
}
