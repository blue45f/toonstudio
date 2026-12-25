/**
 * 그림이 든 원고의 JSON 글을 조각으로 다룬다.
 *
 * 가져온 쪽의 그림은 한 장이 수 MB 인 `data:` 주소다. JSON.stringify 는 부를 때마다 그 글자를 모두 다시 살피고 새 글로 옮긴다.
 * 여기서는 이스케이프할 글자가 없는 긴 ASCII 문자열을 원본을 가리키는 조각으로 두고 나머지만 글로 만든다.
 * 조각을 차례로 이은 글은 JSON.stringify 가 낸 글과 같다.
 */
export interface StudioJsonSegment {
  readonly text: string;
  /** 따옴표·역슬래시·제어 문자가 없는 긴 ASCII 문자열. JSON 에도 UTF-8 에도 글자 그대로 실린다. */
  readonly verbatim: boolean;
}

export type StudioJsonSegments = readonly StudioJsonSegment[];

/** 객체를 적는 방식. 키를 거르거나 정렬하는 정본 글도 같은 조각으로 만들 수 있다. */
export interface StudioJsonForm {
  readonly keysOf: (record: object) => readonly string[];
  /** 긴 문자열이 없는 값을 통째로 적는다. */
  readonly stringify: (value: unknown) => string | undefined;
}

interface VerbatimVerdict {
  readonly text: string;
  readonly verbatim: boolean;
}

/** 이보다 짧은 문자열은 옮겨 적어도 금방이라 조각으로 나누지 않는다. */
const LONG_TEXT_MIN_LENGTH = 4_096;
/** 따옴표(0x22)·역슬래시(0x5C)를 제외한 인쇄 가능 ASCII(0x20~0x7E) 밖의 문자를 찾는다. */
const NEEDS_ESCAPE_OR_ENCODING = /[^\x20\x21\x23-\x5b\x5d-\x7e]/u;
const TEXT_ENCODER = new TextEncoder();
const MEASURE_LENGTH = 1 << 16;
const MEASURE_BYTES = new Uint8Array(MEASURE_LENGTH * 3);
const STANDARD_FORM: StudioJsonForm = {
  keysOf: (record) => Object.keys(record),
  stringify: (value) => JSON.stringify(value),
};

/** 살펴본 결과는 그 문자열을 든 객체에 붙여 둔다. 객체가 사라지면 함께 사라지므로 그림을 따로 붙잡지 않는다. */
const VERDICTS = new WeakMap<object, Map<string | number, VerbatimVerdict>>();

function isVerbatimText(owner: object, key: string | number, text: string): boolean {
  if (text.length < LONG_TEXT_MIN_LENGTH) return false;
  const verdicts = VERDICTS.get(owner) ?? new Map<string | number, VerbatimVerdict>();
  const known = verdicts.get(key);
  if (known?.text === text) return known.verbatim;
  const verbatim = !NEEDS_ESCAPE_OR_ENCODING.test(text);
  verdicts.set(key, { text, verbatim });
  VERDICTS.set(owner, verdicts);
  return verbatim;
}

function isPlainContainer(value: object): boolean {
  if (Array.isArray(value)) return true;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * 긴 문자열이 든 객체를 찾는다. 놓친 값은 JSON.stringify 가 통째로 적으므로 글은 언제나 같다.
 * 숫자로 시작하는 배열은 좌표·필압 목록이라 들여다보지 않는다. 첫 칸을 `value[0]` 으로 읽으면 V8 이 최적화하면서
 * 열어 둔 원고의 숫자 목록을 자리를 두 배 쓰고 느린 형식으로 바꿔 버리므로 `at` 으로 읽는다.
 */
function holdsVerbatimText(value: object, holders: Map<object, boolean>): boolean {
  const known = holders.get(value);
  if (known !== undefined) return known;
  if (!isPlainContainer(value)) return false;
  let found = false;
  const inspect = (key: string | number, entry: unknown): void => {
    // 안에 객체가 든 것만 표시해 둔다. 순환 참조가 되돌아오면 그 표시에서 멈춘다.
    if (typeof entry === "string" ? isVerbatimText(value, key, entry)
      : typeof entry === "object" && entry !== null && holdsVerbatimText(entry, holders.set(value, false))) found = true;
  };
  if (!Array.isArray(value)) for (const key of Object.keys(value)) inspect(key, Reflect.get(value, key));
  else if (typeof value.at(0) !== "number") value.forEach((entry, index) => inspect(index, entry));
  if (!found || typeof Reflect.get(value, "toJSON") === "function") return false;
  holders.set(value, true);
  return true;
}

/** `value` 의 JSON 글을 조각으로 낸다. 이으면 `form.stringify(value)` 와 같다. */
export function stringifyStudioJsonSegments(value: object, form: StudioJsonForm = STANDARD_FORM): StudioJsonSegments {
  const holders = new Map<object, boolean>();
  const segments: StudioJsonSegment[] = [];
  let text = "";

  const writeEntry = (owner: object, key: string | number, name: string, entry: unknown): boolean => {
    if (typeof entry === "string" && isVerbatimText(owner, key, entry)) {
      segments.push({ text: `${text}${name}"`, verbatim: false }, { text: entry, verbatim: true });
      text = '"';
      return true;
    }
    if (typeof entry === "object" && entry !== null && holders.get(entry)) {
      text += name;
      writeHolder(entry);
      return true;
    }
    const written = form.stringify(entry);
    if (written === undefined) return false;
    text += `${name}${written}`;
    return true;
  };
  const writeHolder = (holder: object): void => {
    // 적는 중에는 표시를 내려 둔다. 순환 참조가 되돌아오면 `form.stringify` 가 평소처럼 거절한다.
    holders.set(holder, false);
    if (Array.isArray(holder)) {
      text += "[";
      for (const [index, entry] of holder.entries()) {
        const comma = index === 0 ? "" : ",";
        if (!writeEntry(holder, index, comma, entry)) text += `${comma}null`;
      }
      text += "]";
    } else {
      let separator = "{";
      for (const key of form.keysOf(holder)) {
        if (writeEntry(holder, key, `${separator}${JSON.stringify(key)}:`, Reflect.get(holder, key))) separator = ",";
      }
      text += separator === "{" ? "{}" : "}";
    }
    holders.set(holder, true);
  };

  if (holdsVerbatimText(value, holders)) writeHolder(value);
  else {
    const written = form.stringify(value);
    if (written === undefined) throw new TypeError("JSON 으로 적을 수 없는 값이에요.");
    text = written;
  }
  segments.push({ text, verbatim: false });
  return segments;
}

/** `JSON.stringify({ ...record, [key]: 글 })` 의 조각. 이미 조각으로 만든 글을 맨 끝 문자열 값으로 담는다. */
export function nestStudioJsonSegments(
  record: Readonly<Record<string, unknown>>,
  key: string,
  segments: StudioJsonSegments,
): StudioJsonSegments {
  const shell = JSON.stringify({ ...record, [key]: "" });
  return [
    { text: shell.slice(0, -2), verbatim: false },
    ...segments.map((segment) => (segment.verbatim
      ? segment
      : { text: JSON.stringify(segment.text).slice(1, -1), verbatim: false })),
    { text: shell.slice(-2), verbatim: false },
  ];
}

export function joinStudioJsonSegments(segments: StudioJsonSegments): string {
  return segments.map(({ text }) => text).join("");
}

/** UTF-8 로 적은 크기. 글을 통째로 바이트로 옮기지 않고 작은 버퍼로 나눠 센다. */
export function studioUtf8ByteLength(text: string): number {
  let byteLength = 0;
  for (let start = 0; start < text.length;) {
    // 서로게이트 쌍을 가르면 짝 잃은 글자 둘로 세므로 앞 글자에서 끊는다.
    const last = text.charCodeAt(start + MEASURE_LENGTH - 1);
    const end = start + (last >= 0xd800 && last <= 0xdbff ? MEASURE_LENGTH - 1 : MEASURE_LENGTH);
    byteLength += TEXT_ENCODER.encodeInto(text.slice(start, end), MEASURE_BYTES).written;
    start = end;
  }
  return byteLength;
}

export function studioJsonSegmentsByteLength(segments: StudioJsonSegments): number {
  return segments.reduce(
    (total, { text, verbatim }) => total + (verbatim ? text.length : studioUtf8ByteLength(text)),
    0,
  );
}

/**
 * 이은 글의 UTF-8 바이트. 긴 조각을 옮긴 자리는 `encoded` 에 적어 두어, 같은 조각이 든 다른 글은 문자열을 다시 읽지 않고
 * 그 바이트를 복사한다.
 */
export function encodeStudioJsonSegments(
  segments: StudioJsonSegments,
  encoded = new Map<StudioJsonSegment, Uint8Array>(),
): Uint8Array<ArrayBuffer> {
  const parts = segments.map((segment) => ({
    segment,
    bytes: segment.verbatim ? encoded.get(segment) : TEXT_ENCODER.encode(segment.text),
  }));
  const output = new Uint8Array(
    parts.reduce((total, { segment, bytes }) => total + (bytes?.byteLength ?? segment.text.length), 0),
  );
  let offset = 0;
  for (const { segment, bytes } of parts) {
    const target = output.subarray(offset, offset + (bytes?.byteLength ?? segment.text.length));
    if (bytes) target.set(bytes);
    else {
      const { read, written } = TEXT_ENCODER.encodeInto(segment.text, target);
      // 그대로 실릴 글이 아니면 뒤따르는 바이트가 어긋난다. 그런 글은 적지 않는다.
      if (read !== segment.text.length || written !== target.byteLength) throw new RangeError("ASCII 가 아닌 글을 그대로 실을 수 없어요.");
      encoded.set(segment, target);
    }
    offset += target.byteLength;
  }
  return output;
}

/** 이은 글이 `text` 와 한 글자도 다르지 않은지 본다. 비교하려고 글을 새로 만들지 않는다. */
export function studioJsonSegmentsEqual(segments: StudioJsonSegments, text: string): boolean {
  if (segments.reduce((total, segment) => total + segment.text.length, 0) !== text.length) return false;
  let offset = 0;
  return segments.every((segment) => {
    const start = offset;
    offset += segment.text.length;
    return text.slice(start, offset) === segment.text;
  });
}

/** 방금 해석한 값에서 자리표를 원본 문자열로 바꾼다. */
function restoreVerbatimText(value: unknown, mark: string, originals: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return value.startsWith(mark) ? originals.get(value) ?? value : value;
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      // 좌표 목록이 길어 숫자는 부르지 않고 넘긴다.
      if (typeof value[index] !== "number") value[index] = restoreVerbatimText(value[index], mark, originals);
    }
  } else {
    for (const key of Object.keys(value)) Reflect.set(value, key, restoreVerbatimText(Reflect.get(value, key), mark, originals));
  }
  return value;
}

/** 이은 글을 JSON.parse 한 값. 긴 조각은 다시 읽지 않고 원본 문자열을 그대로 꽂는다. */
export function parseStudioJsonSegments(segments: StudioJsonSegments): unknown {
  // 자리표는 글 어디에도 없는 머리로 시작하므로 원고의 문자열과 섞이지 않는다.
  let mark = "\uE000";
  while (segments.some(({ text, verbatim }) => !verbatim && text.includes(mark))) mark += "\uE000";
  const originals = new Map<string, string>();
  const skeleton = segments.map(({ text, verbatim }) => {
    if (!verbatim) return text;
    const slot = `${mark}${originals.size}`;
    originals.set(slot, text);
    return slot;
  }).join("");
  return restoreVerbatimText(JSON.parse(skeleton), mark, originals);
}
