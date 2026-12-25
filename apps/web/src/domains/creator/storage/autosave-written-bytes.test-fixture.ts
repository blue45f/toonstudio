/** 자동저장이 적는 글자와 바이트를 견주는 시험의 재료. `plain…` 은 원고를 통째로 두 번 JSON 으로 적던 풀이다. */
import { createHash } from "node:crypto";

import type { StudioAutosavePayload } from "../studio-autosave";

import { studioAutosaveSqliteLastKnownGoodKey } from "./autosave-sqlite-store";
import {
  createStudioOpfsRecoveryJournal,
  type StudioOpfsRecoveryJournal,
  type StudioOpfsRecoveryJournalAdapter,
} from "./opfs-recovery-journal";

export const KEY = "golden";
export const RECOVERY_KEY = studioAutosaveSqliteLastKnownGoodKey(KEY);
export const SAVED_AT = "2026-12-23T01:02:03.000Z";
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** 시드마다 같은 0 이상 1 미만의 수열. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) | 0;
    return (state >>> 0) / 2 ** 32;
  };
}

/** 시험마다 같은 그림 주소. */
export function pictureUrl(seed: number, length: number): string {
  const random = seededRandom(seed);
  let body = "";
  while (body.length < length) body += BASE64[Math.floor(random() * 64)];
  return `data:image/png;base64,${body}`;
}

export const FIRST = pictureUrl(1, 90_000);
export const SECOND = pictureUrl(2, 70_001);
/** FIRST 와 길이가 같은 다른 그림. */
export const CHANGED = pictureUrl(3, 90_000);

export const image = (id: string, src: string, extra: object = {}) =>
  ({ id, type: "image", src, x: 10, y: 20.5, width: 320, height: 240, rotation: 0, ...extra });
export const page = (id: string, elements: unknown[]) => ({ id, canvasH: 2_000, elements });
export const saved = (seconds: number, elements: unknown[], extra: object = {}): StudioAutosavePayload =>
  ({ version: 2, savedAt: new Date(Date.parse(SAVED_AT) + seconds * 1_000).toISOString(), pagesList: [page("p1", elements)], ...extra });
export const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

/** 새 판 원고는 옛 앱이 읽지 못하도록 겉봉투(`wrapper`)에 담는다. */
export function plainText(payload: StudioAutosavePayload, wrapper?: object): string {
  return JSON.stringify(wrapper ? { ...wrapper, payload } : payload);
}

export function plainSqliteRow(payload: StudioAutosavePayload, wrapper?: object): string {
  return JSON.stringify({
    kind: "toonspectrum:studio-autosave-sqlite", version: 1, state: "snapshot", savedAt: payload.savedAt, payload: plainText(payload, wrapper),
  });
}

export function plainOpfsBytes(payload: StudioAutosavePayload, wrapper?: object): Uint8Array {
  const text = plainText(payload, wrapper);
  return new TextEncoder().encode(JSON.stringify({
    kind: "toonspectrum:studio-autosave-opfs-checkpoint", version: 1, state: "snapshot", savedAt: payload.savedAt,
    autosaveKeyDigest: sha256(KEY), payloadDigest: sha256(text), payload: text,
  }));
}

/** 이스케이프·여러 바이트 글자·짝 잃은 서로게이트처럼 적는 방식이 갈리는 글자들. */
const ODD_TEXT = [
  '"', "\\", "/", "\n", "\t", "\u0000", "\u001f", "\u007f", "\u0080", "é", "ÿ", "한글 대사", "漢字", "😀", "👩‍🎨", "\ud83d", "\ude00", "\ude00\ud83d",
  "\ue000", "\u2028\u2029", "</script>", "\\u0041", "€", "\ufeff", "\uffff",
];

/** 시드마다 다른 원고. 숫자가 아닌 값·빠진 값·빈 쪽·길고 짧은 글을 섞는다. */
export function variedPayload(seed: number, savedAt: string): StudioAutosavePayload {
  const random = seededRandom(seed * 7_919 + 13);
  const int = (limit: number) => Math.floor(random() * limit);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)];
  const text = () => Array.from({ length: int(9) }, () => (random() < 0.6 ? pick(ODD_TEXT) : pick([..."abc 012-_가나"]))).join("");
  const picture = () => pictureUrl(int(6), 4_000 + int(4) * 31_000);
  const longText = () => {
    const body = picture();
    switch (int(8)) {
      case 0: { const at = int(body.length); return `${body.slice(0, at)}${pick(ODD_TEXT)}${body.slice(at)}`; }
      case 1: return `data:image/svg+xml;utf8,<svg id="${body}"/>`;
      case 2: return "가".repeat(4_500 + int(300));
      case 3: return "é".repeat(4_200);
      case 4: return `${"x".repeat(65_534 + int(4))}😀${body}`;
      case 5: return `${body}#${encodeURIComponent(JSON.stringify({ tool: "vrm-poser", pose: text() }))}`;
      default: return body;
    }
  };
  const odd = () => pick<unknown>([Number.NaN, Infinity, -Infinity, -0, 1e21, 0.1 + 0.2, null, undefined, true, "", new Date(0)]);
  const element = (index: number): unknown => {
    const base = { id: `e${seed}-${index}`, name: pick([undefined, text(), text()]), x: odd(), y: int(900) / 7, rotation: 0 };
    switch (int(6)) {
      case 0: case 1: return { ...base, type: "image", src: longText(), width: int(500), height: Number.NaN, opacity: undefined };
      case 2: return { ...base, type: "image", src: picture(), frames: Array.from({ length: int(4) }, () => ({ src: longText(), duration: odd() })), layerMask: { dataUrl: longText(), deep: [[picture()], odd(), { [text()]: picture(), 10: picture(), 9: text() }] } };
      case 3: return { ...base, type: "text", text: text(), fontSize: 24, extra: Object.assign(new Array<unknown>(3), { 1: odd() }) };
      case 4: return { ...base, type: "draw", points: Array.from({ length: 2 + int(20) * 2 }, () => pick([int(9_000) / 7, -0, 1e-7])), pressures: [], empty: {} };
      default: return { ...base, type: "bubble", text: text(), notes: [text(), undefined, longText(), odd()] };
    }
  };
  const pages = Array.from({ length: 1 + int(3) }, (_, index) => ({
    ...page(`p${index}`, Array.from({ length: int(5) }, (_unused, at) => element(at))), bg: pick([undefined, "#ffffff", text()]), bgGrad: undefined,
  }));
  return {
    version: 2, savedAt, title: pick(["제목", text() || "글"]), description: pick([undefined, text()]), pagesList: pages,
    master: pick<unknown>([undefined, { elements: [] }, { elements: [element(99)] }]),
    comments: pick<unknown>([undefined, { threads: [{ id: "t", body: text() }] }]),
    writerRoom: undefined, panelGutter: odd(), currentPageId: "p0",
  };
}

export function memoryDatabase(initial: Readonly<Record<string, string>> = {}) {
  const rows = new Map(Object.entries(initial));
  const reads: string[] = [];
  return {
    rows,
    reads,
    kvGet: async (_namespace: string, key: string): Promise<string | null> => {
      reads.push(key);
      return rows.get(key) ?? null;
    },
    kvSet: async (_namespace: string, key: string, value: string): Promise<void> => {
      rows.set(key, value);
    },
  };
}

export interface MemoryJournal {
  readonly files: Map<string, Uint8Array>;
  /** 파일을 쓰거나 지우기 직전에 기다린다. 던지면 그 작업은 하지 않은 것이다. */
  beforeMutation: (operation: "write" | "remove", path: string) => void | Promise<void>;
  readonly open: () => StudioOpfsRecoveryJournal;
}

export function memoryJournal(now: () => number = Date.now): MemoryJournal {
  const files = new Map<string, Uint8Array>();
  const adapter: StudioOpfsRecoveryJournalAdapter = {
    kind: "fake-opfs",
    read: async (path) => files.get(path)?.slice() ?? null,
    writeAtomic: async (path, bytes) => { await journal.beforeMutation("write", path); files.set(path, bytes.slice()); },
    remove: async (path) => { await journal.beforeMutation("remove", path); files.delete(path); },
    list: async (prefix) => [...files.keys()].filter((path) => path.startsWith(prefix)),
    size: async (path) => files.get(path)?.byteLength ?? null,
    estimateQuota: async () => null,
    withExclusiveLock: async (_name, _signal, operation) => operation(),
  };
  const journal: MemoryJournal = {
    files,
    beforeMutation: () => undefined,
    open: () => createStudioOpfsRecoveryJournal({
      identity: { documentId: "autosave-golden", documentVersion: 2, engineVersion: "studio-autosave-v2" }, adapter, now,
    }),
  };
  return journal;
}

/** 저널 파일에 남은 체크포인트 본문. 저장이 끝나면 하나만 남는다. */
export function checkpointBytes(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  return Buffer.concat([...files].filter(([path]) => /-c\d+\.bin$/u.test(path))
    .toSorted(([left], [right]) => (left < right ? -1 : 1)).map(([, bytes]) => bytes));
}

export const sameBytes = (left: Uint8Array, right: Uint8Array): boolean => Buffer.compare(left, right) === 0;
