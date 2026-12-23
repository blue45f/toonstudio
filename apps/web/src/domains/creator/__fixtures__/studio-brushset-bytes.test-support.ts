/** 프로크리에이트 브러시 묶음(ZIP)을 바이트로 만든다. 실제 읽기 경로를 끝까지 지나는 시험이 쓴다. */

import { crc32, deflateSync } from "node:zlib";

import { zipSync } from "fflate";

function join(parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length), view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(new TextEncoder().encode(type), 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

/** 8비트 회색조 PNG. */
export function grayPng(width: number, height: number, valueAt: (x: number, y: number) => number): Uint8Array {
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  const rows = Uint8Array.from({ length: height * (width + 1) }, (_, index) => {
    const x = index % (width + 1) - 1;
    return x < 0 ? 0 : valueAt(x, Math.floor(index / (width + 1)));
  });
  return join([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    pngChunk("IHDR", header), pngChunk("IDAT", new Uint8Array(deflateSync(rows))), pngChunk("IEND", new Uint8Array()),
  ]);
}

type PlistField = string | number | boolean;
type PlistFields = Readonly<{ [key: string]: PlistField | readonly string[] | PlistFields }>;

function plistDict(fields: PlistFields): string {
  const text = (value: PlistField) => (
    typeof value === "string" ? `<string>${value}</string>` : typeof value === "number" ? `<real>${value}</real>` : `<${value}/>`
  );
  const body = Object.entries(fields).map(([key, value]) => (
    `<key>${key}</key>${typeof value !== "object" ? text(value) : isTextList(value) ? `<array>${value.map(text).join("")}</array>` : plistDict(value)}`
  ));
  return `<dict>${body.join("")}</dict>`;
}

function isTextList(value: readonly string[] | PlistFields): value is readonly string[] {
  return Array.isArray(value);
}

function plist(fields: PlistFields): Uint8Array {
  return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">${plistDict(fields)}</plist>`);
}

export interface BrushsetBytesBrush {
  readonly folder: string;
  /** `Brush.archive`에 적는 값. */
  readonly settings: PlistFields;
  readonly shape?: Uint8Array;
  /** 둘째 브러시의 촉. `settings.bundledBrush`와 함께 쓴다. */
  readonly secondShape?: Uint8Array;
  readonly grain?: Uint8Array;
}

export function studioBrushsetBytes(brushes: readonly BrushsetBytesBrush[]): Uint8Array {
  return zipSync(Object.fromEntries([
    ["brushset.plist", plist({ name: "Brush Set", brushes: brushes.map(({ folder }) => folder) })],
    ...brushes.flatMap(({ folder, settings, shape, secondShape, grain }) => [
      [`${folder}/Brush.archive`, plist({ name: folder, ...settings })],
      ...(shape ? [[`${folder}/Shape.png`, shape]] : []),
      ...(secondShape ? [[`${folder}/Shape2.png`, secondShape]] : []),
      ...(grain ? [[`${folder}/Grain.png`, grain]] : []),
    ]),
  ]));
}
