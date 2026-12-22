/// <reference types="node" />
/**
 * 테스트 보조: `.clip` 타임라인의 동작 문서("cmt " 서명), 저장된 값(`TrackValueMap`), 타임라인 표를 만든다. 배치는 설계 문서 3.14절을 따로 옮겨 쓴 것이고
 * 읽는 쪽의 코드를 쓰지 않는다.
 */

import { deflateSync } from "node:zlib";

import { encodeClipExternalChunkPayload } from "../../../packages/studio-format-gateway/src/chunked-sqlite-container";

import type { FixtureDocumentSpec, FixtureLayer, FixtureSqlValue } from "./chunked-sqlite-document-fixtures";

export type MotionVersion = "0100" | "0110";

export interface MotionNodeSpec {
  readonly name: string;
  /** 형 이름. 생략하면 값이 없는 `null`이다. */
  readonly type?: string;
  readonly value?: number | string | readonly number[] | readonly string[];
  readonly attributes?: Readonly<Record<string, string>>;
  readonly children?: readonly MotionNodeSpec[];
}

const NUMBER_BYTES: Readonly<Record<string, readonly [size: number, write: (view: DataView, value: number) => void]>> = {
  Byte: [1, (view, value) => view.setUint8(0, value)],
  SByte: [1, (view, value) => view.setInt8(0, value)],
  UInt16: [2, (view, value) => view.setUint16(0, value, true)],
  Int16: [2, (view, value) => view.setInt16(0, value, true)],
  UInt32: [4, (view, value) => view.setUint32(0, value, true)],
  Int32: [4, (view, value) => view.setInt32(0, value, true)],
  Single: [4, (view, value) => view.setFloat32(0, value, true)],
  Double: [8, (view, value) => view.setFloat64(0, value, true)],
};
const TUPLES: Readonly<Record<string, readonly [element: string, count: number]>> = { Float2: ["Single", 2], Float3: ["Single", 3], Double2: ["Double", 2], Double3: ["Double", 3] };

function numberBytes(type: string, value: number): Buffer {
  const layout = NUMBER_BYTES[type];
  if (layout === undefined) throw new Error(`모르는 형: ${type}`);
  const view = new DataView(new ArrayBuffer(layout[0]));
  layout[1](view, value);
  return Buffer.from(view.buffer);
}

const u32 = (value: number): Buffer => numberBytes("UInt32", value);
const asList = <T,>(value: T | readonly T[] | undefined): readonly T[] => (value === undefined ? [] : Array.isArray(value) ? (value as readonly T[]) : [value as T]);

/** 동작 문서를 압축하지 않은 바이트로 쓴다. 문자열 표에는 `strings`가 먼저 들고 나머지는 처음 쓰는 순서로 든다. */
export function encodeMotionDocument(root: MotionNodeSpec, version: MotionVersion = "0110", strings: readonly string[] = []): Uint8Array {
  const table = [...strings];
  const text = (value: string): Buffer => {
    let index = table.indexOf(value);
    if (index < 0) index = table.push(value) - 1;
    return u32(index);
  };
  const valueBytes = (type: string, value: MotionNodeSpec["value"]): Buffer => {
    if (type === "null") return Buffer.alloc(0);
    const list = type.endsWith("[]");
    const element = list ? type.slice(0, -2) : type;
    const values = asList<number | string>(value);
    if (element === "String") return Buffer.concat([...(list ? [u32(values.length)] : []), ...values.map((entry) => text(String(entry)))]);
    const [scalar, count] = TUPLES[element] ?? [element, 1];
    return Buffer.concat([...(list ? [u32(values.length / count)] : []), ...values.map((entry) => numberBytes(scalar, Number(entry)))]);
  };
  const node = (spec: MotionNodeSpec): Buffer => {
    const type = spec.type ?? "null";
    const head = Buffer.concat([text(spec.name), text(type), valueBytes(type, spec.value)]);
    const attributes = Object.entries(spec.attributes ?? {});
    const attributeBytes = Buffer.concat([u32(attributes.length), ...attributes.map(([name, value]) => Buffer.concat([text(name), text(value)]))]);
    const children = spec.children ?? [];
    const childBytes = Buffer.concat([u32(children.length), ...children.map(node)]);
    const positions = version === "0110" ? [u32(16), u32(12 + head.length), u32(12 + head.length + attributeBytes.length)] : [];
    return Buffer.concat([...positions, head, attributeBytes, childBytes]);
  };
  const body = node(root);
  const tableBytes = table.map((entry) => {
    const encoded = Buffer.from(entry, "utf8");
    return Buffer.concat([Buffer.of(encoded.length), encoded]);
  });
  // CRC-32 칸은 읽는 쪽이 견주지 않으므로 0으로 둔다.
  return new Uint8Array(Buffer.concat([Buffer.from(`cmt ${version}binc`, "latin1"), u32(0), u32(table.length), ...tableBytes, body]));
}

/** 외부 블록의 데이터: zlib 길이와 zlib 스트림. */
export function packMotionDocument(document: Uint8Array): Uint8Array {
  const packed = deflateSync(document);
  return new Uint8Array(Buffer.concat([u32(packed.length), packed]));
}

export interface MotionCurveSpec {
  readonly name: string;
  readonly axis?: "X" | "Y";
  readonly frames: readonly number[];
  readonly values: readonly number[];
  readonly left?: readonly number[];
  readonly right?: readonly number[];
  readonly interpolations?: readonly string[];
  readonly tags?: readonly string[];
}

export interface MotionClipSpec {
  readonly time: readonly [start: number, end: number];
  /** 생략하면 `time`과 같다. */
  readonly motion?: readonly [start: number, end: number];
  readonly values?: readonly { readonly name: string; readonly value: number | readonly number[]; readonly tag?: string }[];
  readonly curves?: readonly MotionCurveSpec[];
}

const span = (name: string, [start, end]: readonly [number, number]): MotionNodeSpec => ({
  name,
  children: [
    { name: "Start", type: "Double", value: start },
    { name: "End", type: "Double", value: end },
    { name: "Rate", type: "Double", value: 60 },
  ],
});

function clipNode(clip: MotionClipSpec, version: MotionVersion): MotionNodeSpec {
  const real = version === "0110" ? "Double" : "Single";
  const pair = version === "0110" ? "Double2" : "Float2";
  const params = (clip.values ?? []).map(({ name, value, tag }): MotionNodeSpec => ({
    name: "Param",
    type: typeof value === "number" ? "Double" : pair,
    value,
    attributes: { Name: name, ...(tag === undefined ? {} : { Tag: tag }) },
  }));
  const curves = (clip.curves ?? []).map((curve): MotionNodeSpec => ({
    name: "FCurve",
    attributes: { Type: curve.name, ...(curve.axis === undefined ? {} : { Axis: curve.axis }) },
    children: [
      { name: "Frame", type: `${real}[]`, value: curve.frames },
      { name: "Value", type: `${real}[]`, value: curve.values },
      ...(curve.left === undefined ? [] : [{ name: "LeftSlope", type: `${real}[]`, value: curve.left }]),
      ...(curve.right === undefined ? [] : [{ name: "RightSlope", type: `${real}[]`, value: curve.right }]),
      ...(curve.interpolations === undefined ? [] : [{ name: "Interp", type: "String[]", value: curve.interpolations }]),
      ...(curve.tags === undefined ? [] : [{ name: "Tag", type: "String[]", value: curve.tags }]),
    ],
  }));
  return {
    name: "ActionNodeClip",
    attributes: { Name: "" },
    children: [span("TimeClip", clip.time), span("MotionClip", clip.motion ?? clip.time), { name: "AnimInfo", children: [...params, ...curves] }],
  };
}

/** 구간들을 담은 동작 문서의 뿌리. */
export const motionRoot = (clips: readonly MotionClipSpec[], version: MotionVersion = "0110"): MotionNodeSpec => ({
  name: "celsysdocument",
  attributes: { version: "1.0.0" },
  children: [
    { name: "Version-Information", children: [{ name: "Version", type: "String", value: "2.1.0" }] },
    { name: "General", attributes: { Version: "2.0.0" }, children: clips.map((clip) => clipNode(clip, version)) },
  ],
});

/** 셀을 고르는 곡선만 있는 구간. `keys`는 (키의 시각, 셀 이름)이다. */
export const celClip = (time: readonly [number, number], keys: readonly (readonly [frame: number, cel: string])[], motion?: readonly [number, number]): MotionClipSpec => ({
  time,
  ...(motion === undefined ? {} : { motion }),
  values: [{ name: "ImageCelName", value: 0, tag: keys[0]?.[1] ?? "" }],
  curves: [{ name: "ImageCelName", frames: keys.map(([frame]) => frame), values: keys.map((_, index) => index), interpolations: keys.map(() => "Constant"), tags: keys.map(([, cel]) => cel) }],
});

export interface StoredValueSpec {
  readonly name: string;
  readonly tag?: string;
  /** 0 실수, 2 정수, 3 실수 둘. 그 밖은 `raw`를 그대로 쓴다. */
  readonly type: number;
  readonly value?: readonly number[];
  readonly raw?: Uint8Array;
}

/** `TrackValueMap` BLOB(빅 엔디언). */
export function encodeStoredValues(items: readonly StoredValueSpec[]): Uint8Array {
  const big = (value: number): Buffer => Buffer.from(u32(value)).reverse();
  const text = (value: string): Buffer => Buffer.concat([big(value.length), Buffer.from(value, "utf16le").swap16()]);
  const encoded = items.map(({ name, tag = "", type, value = [], raw }) => {
    const numbers = value.map((entry) => numberBytes(type === 2 ? "Int32" : "Double", entry).reverse());
    const body = Buffer.concat([text(name), text(tag), big(type), ...(raw === undefined ? numbers : [Buffer.from(raw)])]);
    return Buffer.concat([big(body.length + 4), body]);
  });
  return new Uint8Array(Buffer.concat([big(8), big(items.length), ...encoded]));
}

// ---------------------------------------------------------------------------
// 타임라인 표
// ---------------------------------------------------------------------------

export interface TimelineItemSpec {
  /** 항목이 가리키는 레이어의 `MainId`. */
  readonly layerId: number;
  readonly kind?: number;
  readonly option?: number;
  /** 배정도 문서의 구간들. null이면 칸이 NULL이다. */
  readonly double?: readonly MotionClipSpec[] | null;
  readonly single?: readonly MotionClipSpec[] | null;
  readonly stored?: Uint8Array | null;
  /** `Track` 행의 칸을 바꾼다. */
  readonly overrides?: Readonly<Record<string, FixtureSqlValue>>;
}

export interface TimelineSpec {
  readonly items: readonly TimelineItemSpec[];
  readonly frame?: number;
  readonly rate?: number;
  readonly enable?: number;
  /** 표를 다 만든 뒤에 부른다. */
  readonly after?: (run: TimelineRun) => void;
}

export type TimelineRun = (sql: string, ...params: FixtureSqlValue[]) => void;

/** 픽스처 레이어의 `LayerUuid`(`buildClipDocument`의 기본값)를 16바이트로 바꾼 것. */
export const fixtureLayerUuidBytes = (layerId: number): Uint8Array => new Uint8Array(Buffer.from(`00000000000040008000${layerId.toString().padStart(12, "0")}`, "hex"));

const motionExternalId = (item: number, version: MotionVersion): string => `extrnlid${`${version === "0110" ? "d" : "c"}${item.toString(16)}`.padEnd(32, "0")}`;

export function insertTimelineRow(run: TimelineRun, table: string, row: Readonly<Record<string, FixtureSqlValue>>): void {
  const names = Object.keys(row);
  run(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, ...names.map((name) => row[name]!));
}

/** 타임라인 하나(`MainId` 1)와 항목들(`MainId` 11부터)을 가진 문서. */
export function timelineDocument(layers: readonly FixtureLayer[], spec: TimelineSpec): FixtureDocumentSpec {
  const payloads: Uint8Array[] = [];
  const cell = (item: number, version: MotionVersion, clips: readonly MotionClipSpec[] | null | undefined): Uint8Array | null => {
    if (clips === null || clips === undefined) return null;
    const externalId = motionExternalId(item, version);
    payloads.push(encodeClipExternalChunkPayload({ externalId, data: packMotionDocument(encodeMotionDocument(motionRoot(clips, version), version)) }));
    return new TextEncoder().encode(externalId);
  };
  const rows = spec.items.map((item, index) => ({
    MainId: 11 + index,
    ItemId: 1,
    TrackNextIndex: index + 1 < spec.items.length ? 12 + index : 0,
    TrackKind: item.kind ?? 2000,
    TrackOptionFlag: item.option ?? 0x100,
    LayerUuidWithTrack: fixtureLayerUuidBytes(item.layerId),
    TrackActionMixer2: cell(11 + index, "0110", item.double),
    TrackActionMixer: cell(11 + index, "0100", item.single),
    TrackValueMap: item.stored ?? null,
    ...item.overrides,
  }));
  return {
    layers,
    rawExtaPayloads: payloads,
    afterBuild: (run) => {
      const key = "_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER";
      run("CREATE TABLE Project(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, ProjectCanvas INTEGER, ProjectCutBank INTEGER)");
      run(`CREATE TABLE AnimationCutBank(${key}, FirstTimeLine INTEGER, CurrentIndex INTEGER, Enable INTEGER)`);
      run(`CREATE TABLE TimeLine(${key}, NextTimeLine INTEGER, FirstTrack INTEGER, CurrentFrame INTEGER, StartFrame INTEGER, EndFrame INTEGER, FrameRate REAL)`);
      run(`CREATE TABLE Track(${key}, ItemId INTEGER, TrackNextIndex INTEGER, TrackKind INTEGER, TrackOptionFlag INTEGER, LayerUuidWithTrack BLOB, TrackActionMixer2 BLOB, TrackActionMixer BLOB, TrackValueMap BLOB)`);
      insertTimelineRow(run, "Project", { ProjectCanvas: 1, ProjectCutBank: 2 });
      insertTimelineRow(run, "AnimationCutBank", { MainId: 2, FirstTimeLine: 1, CurrentIndex: 0, Enable: spec.enable ?? 1 });
      insertTimelineRow(run, "TimeLine", { MainId: 1, NextTimeLine: 0, FirstTrack: rows.length === 0 ? 0 : 11, CurrentFrame: spec.frame ?? 0, StartFrame: 0, EndFrame: 24, FrameRate: spec.rate ?? 24 });
      for (const row of rows) insertTimelineRow(run, "Track", row);
      spec.after?.(run);
    },
  };
}
