import { createSha256Portable, sha256HexPortable } from "../studio-sha256";

import type { StudioJsonSegments } from "./studio-json-segments";

/** 그림처럼 긴 ASCII 구간. 글자 대신 길이와 SHA-256 를 적는다. */
export interface StudioKeyValueOutlineRun {
  readonly length: number;
  readonly sha256: string;
}

/**
 * 저장된 글이 어떠해야 하는지 적은 목록. 차례로 이으면 글 전체가 된다. 짧은 부분은 글 그대로 적어 한 글자까지 견주고,
 * 긴 구간은 길이와 SHA-256 으로 견준다. CRC-32 는 같은 길이의 다른 그림을 구별하지 못할 수 있다. 그림이 든 원고를 스레드 사이로 옮기지 않으려고 쓴다.
 */
export type StudioKeyValueOutline = readonly (string | StudioKeyValueOutlineRun)[];

const TEXT_ENCODER = new TextEncoder();
const WINDOW_LENGTH = 1 << 16;

function sha256OfAsciiText(text: string): string {
  const window = new Uint8Array(WINDOW_LENGTH);
  const digest = createSha256Portable();
  for (let start = 0; start < text.length; start += WINDOW_LENGTH) {
    const { written } = TEXT_ENCODER.encodeInto(text.slice(start, start + WINDOW_LENGTH), window);
    digest.update(window.subarray(0, written));
  }
  return digest.finalizeHex();
}

/** Yield to the event loop without retaining a large temporary byte buffer. */
function yieldHashWork(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel === "undefined") { setTimeout(resolve, 0); return; }
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(); };
    channel.port2.postMessage(null);
  });
}

async function sha256OfAsciiTextYielding(text: string, isCurrent: () => boolean): Promise<string> {
  const window = new Uint8Array(WINDOW_LENGTH);
  const digest = createSha256Portable();
  let sliceStart = performance.now();
  for (let start = 0; start < text.length; start += WINDOW_LENGTH) {
    if (!isCurrent()) throw new Error("autosave outline superseded");
    const { written } = TEXT_ENCODER.encodeInto(text.slice(start, start + WINDOW_LENGTH), window);
    digest.update(window.subarray(0, written));
    if (performance.now() - sliceStart >= 8 && start + WINDOW_LENGTH < text.length) {
      await yieldHashWork();
      sliceStart = performance.now();
    }
  }
  return digest.finalizeHex();
}

/**
 * 조각으로 만든 글을 목록으로 적는다. 앞서 적은 그림의 SHA-256 은 기억해 두어 새로 들어온 그림만 계산한다.
 * 기억은 마지막에 적은 글의 그림만 붙잡는다.
 */
interface StudioKeyValueOutliner {
  (segments: StudioJsonSegments): StudioKeyValueOutline;
  buildAsync(segments: StudioJsonSegments, isCurrent?: () => boolean): Promise<StudioKeyValueOutline>;
  retain(segments: StudioJsonSegments): void;
}

export function createStudioKeyValueOutliner(): StudioKeyValueOutliner {
  type Measured = StudioKeyValueOutlineRun & { readonly text: string };
  type Cache = ReadonlyMap<number, readonly Measured[]>;
  let known: Cache = new Map(), epoch = 0;

  function* measure(segments: StudioJsonSegments, previous: Cache): Generator<string, { outline: StudioKeyValueOutline; used: Cache }, string> {
    const used = new Map<number, Measured[]>();
    const outline: (string | StudioKeyValueOutlineRun)[] = [];
    for (const { text, verbatim } of segments) {
      if (!verbatim) { outline.push(text); continue; }
      const alike = used.get(text.length) ?? [];
      const measured = [...alike, ...previous.get(text.length) ?? []].find((entry) => entry.text === text)
        ?? { text, length: text.length, sha256: yield text };
      if (!alike.includes(measured)) used.set(text.length, [...alike, measured]);
      outline.push({ length: measured.length, sha256: measured.sha256 });
    }
    return { outline, used };
  }

  const outlineOf = (segments: StudioJsonSegments): StudioKeyValueOutline => {
    const task = measure(segments, known);
    let next = task.next();
    while (!next.done) next = task.next(sha256OfAsciiText(next.value));
    known = next.value.used;
    epoch += 1;
    return next.value.outline;
  };
  outlineOf.buildAsync = async (segments: StudioJsonSegments, isCurrent = () => true): Promise<StudioKeyValueOutline> => {
    const capturedEpoch = epoch, task = measure(segments, known);
    let next = task.next();
    while (!next.done) next = task.next(await sha256OfAsciiTextYielding(next.value, isCurrent));
    if (!isCurrent()) throw new Error("autosave outline superseded");
    // Another snapshot can prune this cache during a yield. Never bring its old pictures back.
    if (epoch === capturedEpoch) { known = next.value.used; epoch += 1; }
    return next.value.outline;
  };
  // Release image strings no longer in the current snapshot immediately, without re-hashing.
  outlineOf.retain = (segments: StudioJsonSegments): void => {
    const retained = new Set(segments.filter(({ verbatim }) => verbatim).map(({ text }) => text));
    known = new Map([...known].flatMap(([length, entries]) => {
      const kept = entries.filter(({ text }) => retained.has(text));
      return kept.length ? [[length, kept] as const] : [];
    }));
    epoch += 1;
  };
  return outlineOf;
}

function isUint(value: unknown, maximum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;
}

export function isStudioKeyValueOutline(value: unknown): value is StudioKeyValueOutline {
  return Array.isArray(value) && value.every((part: unknown) => typeof part === "string"
    || (typeof part === "object" && part !== null
      && isUint(Reflect.get(part, "length"), Number.MAX_SAFE_INTEGER)
      && typeof Reflect.get(part, "sha256") === "string" && /^[a-f0-9]{64}$/u.test(Reflect.get(part, "sha256"))));
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

/** 저장된 글의 UTF-8 바이트가 적은 대로인지 본다. */
export function matchesStudioKeyValueOutline(stored: Uint8Array, outline: StudioKeyValueOutline): boolean {
  let offset = 0;
  const take = (byteLength: number): Uint8Array => stored.subarray(offset, offset += byteLength);
  return outline.every((part) => {
    if (typeof part === "string") {
      const text = TEXT_ENCODER.encode(part);
      return sameBytes(take(text.byteLength), text);
    }
    const run = take(part.length);
    return run.byteLength === part.length && sha256HexPortable(run) === part.sha256;
  }) && offset === stored.byteLength;
}
