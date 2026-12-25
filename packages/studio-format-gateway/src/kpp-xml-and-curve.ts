/**
 * Dependency-free XML parser and Krita sensor curve resampler for `.kpp` presets.
 */

import { decodeNumericCharacterReference } from "./xml-character-reference";

export type KppParseErrorCode =
  | "not-png"
  | "truncated"
  | "crc-mismatch"
  | "missing-preset"
  | "unsupported-compression"
  | "malformed-preset";

export class KppParseError extends Error {
  constructor(
    message: string,
    readonly code: KppParseErrorCode,
  ) {
    super(message);
    this.name = "KppParseError";
  }
}

// ---------------------------------------------------------------------------
// Mini XML parser (elements + attributes + text content)
// ---------------------------------------------------------------------------
// svg.ts carries a sibling parser, but it is module-private and discards text
// content, which KPP params depend on — hence this local implementation.

export interface KppXmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: KppXmlElement[];
  text: string;
}

const XML_NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (whole, body: string) => {
    if (body.startsWith("#")) return decodeNumericCharacterReference(body) ?? whole; // 범위 밖·대리쌍 참조는 원문 그대로
    return Object.hasOwn(XML_NAMED_ENTITIES, body) ? XML_NAMED_ENTITIES[body] : whole; // 소유 속성만: `constructor` 등 Object.prototype 키 제외
  });
}

function xmlFail(message: string): never {
  throw new KppParseError(`preset XML: ${message}`, "malformed-preset");
}

const XML_NAME_CHAR = /[A-Za-z0-9_.:-]/;

function isXmlWhitespace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function readXmlName(text: string, at: number): { name: string; next: number } {
  let index = at;
  while (index < text.length && XML_NAME_CHAR.test(text[index] ?? "")) {
    index += 1;
  }
  if (index === at) xmlFail(`expected an XML name at offset ${at}`);
  return { name: text.slice(at, index), next: index };
}

function readXmlAttributes(
  text: string,
  at: number,
  attrs: Record<string, string>,
): number {
  let index = at;
  for (;;) {
    while (isXmlWhitespace(text[index])) index += 1;
    const ch = text[index];
    if (ch === undefined) xmlFail("unexpected end of input inside a tag");
    if (ch === ">" || ch === "/") return index;
    const name = readXmlName(text, index);
    index = name.next;
    while (isXmlWhitespace(text[index])) index += 1;
    if (text[index] !== "=") xmlFail(`attribute "${name.name}" is missing "="`);
    index += 1;
    while (isXmlWhitespace(text[index])) index += 1;
    const quote = text[index];
    if (quote !== '"' && quote !== "'") {
      xmlFail(`attribute "${name.name}" value must be quoted`);
    }
    const valueEnd = text.indexOf(quote, index + 1);
    if (valueEnd < 0) xmlFail(`unterminated value for attribute "${name.name}"`);
    attrs[name.name] = decodeXmlEntities(text.slice(index + 1, valueEnd));
    index = valueEnd + 1;
  }
}

export function parseKppXml(text: string): KppXmlElement {
  const stack: KppXmlElement[] = [];
  let root: KppXmlElement | null = null;
  let index = 0;

  const appendText = (raw: string): void => {
    const parent = stack[stack.length - 1];
    if (parent && raw.length > 0) parent.text += decodeXmlEntities(raw);
  };

  while (index < text.length) {
    const lt = text.indexOf("<", index);
    if (lt < 0) {
      appendText(text.slice(index));
      break;
    }
    appendText(text.slice(index, lt));
    const next = text[lt + 1];
    if (next === "!") {
      if (text.startsWith("<!--", lt)) {
        const end = text.indexOf("-->", lt + 4);
        if (end < 0) xmlFail("unterminated comment");
        index = end + 3;
      } else if (text.startsWith("<![CDATA[", lt)) {
        const end = text.indexOf("]]>", lt + 9);
        if (end < 0) xmlFail("unterminated CDATA section");
        const parent = stack[stack.length - 1];
        if (parent) parent.text += text.slice(lt + 9, end);
        index = end + 3;
      } else {
        const end = text.indexOf(">", lt);
        if (end < 0) xmlFail("unterminated markup declaration");
        index = end + 1;
      }
      continue;
    }
    if (next === "?") {
      const end = text.indexOf("?>", lt + 2);
      if (end < 0) xmlFail("unterminated processing instruction");
      index = end + 2;
      continue;
    }
    if (next === "/") {
      const { name, next: afterName } = readXmlName(text, lt + 2);
      let cursor = afterName;
      while (isXmlWhitespace(text[cursor])) cursor += 1;
      if (text[cursor] !== ">") xmlFail(`malformed closing tag </${name}>`);
      index = cursor + 1;
      const open = stack.pop();
      if (open === undefined) xmlFail(`closing tag </${name}> without a matching open tag`);
      if (open.tag !== name) xmlFail(`closing tag </${name}> does not match <${open.tag}>`);
      continue;
    }
    const { name, next: afterName } = readXmlName(text, lt + 1);
    const element: KppXmlElement = { tag: name, attrs: {}, children: [], text: "" };
    let cursor = readXmlAttributes(text, afterName, element.attrs);
    const selfClosing = text[cursor] === "/";
    if (selfClosing) cursor += 1;
    if (text[cursor] !== ">") xmlFail(`malformed tag <${element.tag}>`);
    index = cursor + 1;

    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(element);
    } else if (root === null) {
      root = element;
    } else {
      xmlFail("multiple root elements");
    }
    if (!selfClosing) stack.push(element);
  }

  const unclosed = stack[stack.length - 1];
  if (unclosed) xmlFail(`unclosed tag <${unclosed.tag}>`);
  if (root === null) xmlFail("no root element found");
  return root;
}

export function findXmlElement(root: KppXmlElement, tag: string): KppXmlElement | null {
  if (root.tag === tag) return root;
  for (const child of root.children) {
    const found = findXmlElement(child, tag);
    if (found) return found;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Krita sensor curves — "x,y;x,y;..." point lists, sampled into IR LUTs
// ---------------------------------------------------------------------------

const CURVE_LUT_TAPS = 8;

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function parseCurvePoints(raw: string): Array<[number, number]> | null {
  const points: Array<[number, number]> = [];
  for (const pair of raw.split(";")) {
    const trimmed = pair.trim();
    if (trimmed.length === 0) continue;
    const parts = trimmed.split(",");
    if (parts.length !== 2) return null;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    points.push([x, y]);
  }
  return points.length >= 2 ? points : null;
}

/** Linear resampling of the point list onto a uniform [0,1] LUT. */
export function curvePointsToLut(points: Array<[number, number]>): number[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  const lut: number[] = [];
  for (let index = 0; index < CURVE_LUT_TAPS; index += 1) {
    const x = index / (CURVE_LUT_TAPS - 1);
    lut.push(clamp01(curveValueAt(sorted, x)));
  }
  return lut;
}

export function curveValueAt(sorted: Array<[number, number]>, x: number): number {
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return 0;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let seg = 0; seg + 1 < sorted.length; seg += 1) {
    const a = sorted[seg];
    const b = sorted[seg + 1];
    if (!a || !b) continue;
    if (x <= b[0]) {
      const t = b[0] === a[0] ? 0 : (x - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return last[1];
}

export interface SensorCurve {
  sensorType: string;
  lut: number[];
}

/**
 * A sensor param value is either a bare curve string ("0,0;1,1;") or escaped
 * sensor XML whose `<curve>` child carries the same string (with an optional
 * `<sensor_type>`/`id` naming the input).
 */
export function parseSensorParamValue(value: string): SensorCurve | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("<")) {
    const points = parseCurvePoints(trimmed);
    return points ? { sensorType: "pressure", lut: curvePointsToLut(points) } : null;
  }
  let root: KppXmlElement;
  try {
    root = parseKppXml(trimmed);
  } catch {
    return null;
  }
  const curveEl = findXmlElement(root, "curve");
  if (!curveEl) return null;
  const points = parseCurvePoints(curveEl.text);
  if (!points) return null;
  const typeEl = findXmlElement(root, "sensor_type");
  const sensorType = (typeEl?.text.trim() || root.attrs["id"] || "pressure").toLowerCase();
  return { sensorType, lut: curvePointsToLut(points) };
}
