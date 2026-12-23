import { describe, expect, it } from "vitest";

import { type FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { createNodeSqliteOpener, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_BY_DESIGN_UNSUPPORTED_CODES, type ClipLayer, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { CLIP_EFFECT_INFO_MAX_BYTES, clipLayerEffectKindName, parseClipLayerEffectInfo } from "../chunked-sqlite-effects";

/**
 * 손으로 쓴 바이트 열: 숫자는 u32 BE, `f64:` 접두 문자열은 f64 BE, 그 밖의 문자열은 `u32 글자 수` + UTF-16BE 이름이다. 읽기 코드와 독립된
 * 인코더라는 점이 이 함수의 존재 이유다. 배치는 CELSYS 공식 샘플의 실제 BLOB(판 2, 610바이트)에서 본 순서와 길이를 따랐고 값은 새로 정했다.
 */
function bytesOf(...parts: Array<number | string>): Uint8Array {
  const out: number[] = [];
  const u32 = (value: number): void => {
    out.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
  };
  for (const part of parts) {
    if (typeof part === "number") {
      u32(part);
    } else if (part.startsWith("f64:")) {
      const view = new DataView(new ArrayBuffer(8));
      view.setFloat64(0, Number(part.slice(4)), false);
      out.push(...new Uint8Array(view.buffer));
    } else {
      u32(part.length);
      for (const char of part) out.push(char.charCodeAt(0) >> 8, char.charCodeAt(0) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** 머리(`u32 전체 길이`, `u32 판`)를 붙인다. `total`을 주면 그 값을 전체 길이로 적는다. */
function withHead(version: number, body: Uint8Array, total?: number): Uint8Array {
  const head = bytesOf(total ?? body.byteLength + 8, version);
  const out = new Uint8Array(head.byteLength + body.byteLength);
  out.set(head);
  out.set(body, head.byteLength);
  return out;
}

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
};

const edge = (on: number, width: number, rgb: readonly [number, number, number]): Uint8Array => bytesOf("EffectEdge", on, `f64:${width}`, ...rgb);
/**
 * 판 2의 톤 절: 켜짐 + 72바이트(f64, u32 셋, f64, u32 다섯, u32 둘, f64 둘). 칸마다 다른 값을 넣어 자리를 확인한다: 기준 해상도 600, 망점 모양 2,
 * 농도 방식 2, 고정 농도 51, 선 수 60, 싣지 않는 칸 7·8, 각도 45, 노이즈의 크기 30과 늘이는 정도 9, 격자의 이동 (5, −7)과 (2.75, −1.5).
 */
const tone2 = (on: number): Uint8Array => bytesOf("EffectTone", on, "f64:600", 2, 2, 51, "f64:60", 7, 8, 45, 30, 9, 5, -7, "f64:2.75", "f64:-1.5");
type ToneExtras = { reflectLayerOpacity?: boolean | null; posterize?: { enabled: boolean; levels: { threshold: number; density: number }[] } | null };
const tone2Parsed = (on: number, extras: ToneExtras = {}) => ({
  enabled: on !== 0, resolution: 600, dotShape: 2, densitySource: 2, fixedDensity: 51, frequency: 60, angle: 45, noise: { size: 30, stretch: 9 }, offset: { x: 7, y: -8 }, calculation: 200, reflectLayerOpacity: null, posterize: null, ...extras,
});
/** 텍스처·수채 경계 절이 없는 효과의 나머지 칸. */
const noExtras = { textureMap: null, waterEdge: null, line: null } as const;
/** `sampleLikeInfo()`의 톤·텍스처·수채 경계(16차 개정에서 읽는 칸). */
const sampleTone = tone2Parsed(0, { reflectLayerOpacity: true, posterize: { enabled: false, levels: [{ threshold: 60, density: 50 }] } });
const sampleTexture = { enabled: false, effectRate: 30, averageDensity: 128 };
const sampleLine = {
  enabled: false,
  black: { enabled: true, threshold: 240 },
  posterize: { enabled: false, levels: [{ threshold: 64, density: 75 }, { threshold: 128, density: 50 }, { threshold: 192, density: 25 }] },
  smooths: false,
  widthTune: 0,
  algorithm: 0,
  threshold: 15,
  canny: { high: 5, low: 5 },
  directions: [true, true, true, true],
};
const sampleWaterEdge = { edgeType: 0, radius: 5, opacity: 50, darkness: 20, blurWidth: 10, style: null, strength: null, vividness: null };
/** 길이 있는 절. `fields`는 길이 칸 뒤의 u32 값들이다. */
const sized = (name: string, ...fields: number[]): Uint8Array => bytesOf(name, 4 + fields.length * 4, ...fields);

/** 실제 샘플과 같은 순서의 판 2 BLOB: 테두리 켜짐(굵기 7, 흰색), 톤 꺼짐, 텍스처 꺼짐, 부속 셋, 테두리 종류 0(테두리), 선 추출 꺼짐. */
function sampleLikeInfo(): Uint8Array {
  return withHead(
    2,
    concat(
      // 색 값은 상위 8비트만 쓴다(하위 바이트가 다른 값으로 확인한다).
      edge(1, 7, [0xffff_ffff, 0x80ff_0012, 0x0000_00ff]),
      tone2(0),
      sized("EffectTextureMap", 0, 30, 0x8080_8080),
      sized("EffectApplyOpacity", 1),
      sized("EffectToneAreaColor", 0x6f, 0xd7, 0xf1),
      sized("EffectTonePosterize", 0, 1, 60, 50),
      bytesOf("EffectWaterEdge", 40, 0, "f64:5", "f64:50", "f64:20", "f64:10"),
      bytesOf("EffectLine", 116, 0, 1, 0xf0f0_f0f0, 0, 0, 0, 0, 15, "f64:5", "f64:5", 4, 0, 1, 1, 1, 2, 1, 3, 1, 3, 64, 75, 128, 50, 192, 25),
      // 절 뒤의 칸: 표현색을 따르는지와 안티에일리어싱.
      bytesOf(0, 1),
    ),
  );
}

describe("parseClipLayerEffectInfo", () => {
  it("판 2 BLOB에서 켜진 효과와 테두리의 굵기·색(32비트 값의 상위 8비트)을 읽는다", () => {
    expect(parseClipLayerEffectInfo(sampleLikeInfo())).toEqual({
      effects: {
        version: 2,
        enabled: ["edge"],
        edge: { enabled: true, width: 7, color: { r: 255, g: 128, b: 0 }, antiAlias: true, followsOpacity: false, followsPreviewColor: false },
        tone: sampleTone,
        textureMap: sampleTexture,
        waterEdge: sampleWaterEdge,
        line: sampleLine,
      },
      issue: null,
    });
  });

  it("톤 절의 길이는 판마다 다르다(판 0은 켜짐 뒤 48바이트, 판 1은 56바이트). 각도는 부호 있는 값이다", () => {
    const tone0 = bytesOf("EffectTone", 1, "f64:350", 1, 0, 20, "f64:85", 0, 0, -30, 10, 0);
    const tone1 = concat(tone0, bytesOf(3, -4));
    const tone = { enabled: true, resolution: 350, dotShape: 1, densitySource: 0, fixedDensity: 20, frequency: 85, angle: -30, noise: { size: 10, stretch: 0 }, calculation: 200, reflectLayerOpacity: null, posterize: null };
    for (const [version, toneBytes] of [[0, tone0], [1, tone1]] as const) {
      const parsed = parseClipLayerEffectInfo(withHead(version, concat(edge(0, 2, [0, 0, 0]), toneBytes, sized("EffectLine", 1))));
      expect(parsed.effects).toEqual({ version, enabled: ["tone", "line"], edge: { enabled: false, width: 2, color: { r: 0, g: 0, b: 0 }, antiAlias: true, followsOpacity: false, followsPreviewColor: false }, tone: { ...tone, offset: version === 0 ? { x: 0, y: 0 } : { x: 3, y: -4 } }, ...noExtras });
    }
  });

  it("톤의 격자를 옮긴 거리는 두 칸을 더해 소수를 버린 것이다. 유한하지 않은 값은 더하지 않는다(32차 개정)", () => {
    const offsetOf = (x: number, y: number, userX: number, userY: number) =>
      parseClipLayerEffectInfo(withHead(2, bytesOf("EffectTone", 1, "f64:600", 1, 0, 20, "f64:60", 0, 0, 45, 30, 0, x, y, `f64:${userX}`, `f64:${userY}`))).effects!.tone!.offset;
    expect(offsetOf(1, 2, 0, 0)).toEqual({ x: 1, y: 2 });
    expect(offsetOf(1, 2, 10.9, 20.1)).toEqual({ x: 11, y: 22 });
    expect(offsetOf(0, 0, -0.5, -1.9)).toEqual({ x: 0, y: -1 });
    expect(offsetOf(4, 5, Number.NaN, Infinity)).toEqual({ x: 4, y: 5 });
  });

  it("톤 계산의 번호를 읽고, 칸이 없거나 모르는 번호면 CSP의 기본값(선과 노이즈는 100, 나머지는 200)을 쓴다(32차 개정)", () => {
    const calculationOf = (dotShape: number, ...tail: number[]) =>
      parseClipLayerEffectInfo(withHead(2, concat(bytesOf("EffectTone", 1, "f64:600", dotShape, 0, 20, "f64:60", 0, 0, 45, 30, 0, 0, 0, "f64:0", "f64:0"), bytesOf(...tail)))).effects!.tone!.calculation;
    expect([1, 2, 4, 6, 7].map((dotShape) => calculationOf(dotShape))).toEqual([200, 200, 100, 200, 100]);
    expect([100, 200, 300].map((number) => calculationOf(1, 0, 1, number))).toEqual([100, 200, 300]);
    expect([100, 200, 300].map((number) => calculationOf(4, 0, 1, number))).toEqual([100, 200, 300]);
    expect([calculationOf(1, 0, 1, 150), calculationOf(4, 0, 1, 0)]).toEqual([200, 100]);
    expect(calculationOf(4, 0, 200)).toBe(100);
  });

  it("테두리 절이 없으면 톤부터 읽고, 톤 절이 없으면 뒤의 절은 읽지 않는다(CSP의 읽기 함수와 같다)", () => {
    expect(parseClipLayerEffectInfo(withHead(2, concat(tone2(1), sized("EffectWaterEdge", 1)))).effects).toEqual({ version: 2, enabled: ["tone"], edge: null, tone: tone2Parsed(1), ...noExtras });
    expect(parseClipLayerEffectInfo(withHead(2, concat(edge(1, 3, [0, 0, 0]), sized("EffectWaterEdge", 1)))).effects!.enabled).toEqual(["edge"]);
    expect(parseClipLayerEffectInfo(withHead(2, new Uint8Array(0)))).toEqual({ effects: { version: 2, enabled: [], edge: null, tone: null, ...noExtras }, issue: null });
  });

  it("절 뒤의 칸에서 테두리를 두르는 법을 읽는다: 차례로 표현색을 따르는지, 안티에일리어싱, 톤 계산의 판, 불투명도를 따르는지다(31차 개정)", () => {
    const painting = (tail: readonly number[], tone = tone2(0)) => {
      const { antiAlias, followsOpacity, followsPreviewColor } = parseClipLayerEffectInfo(withHead(2, concat(edge(1, 3, [0, 0, 0]), tone, sized("EffectLine", 0), bytesOf(...tail)))).effects!.edge!;
      return { antiAlias, followsOpacity, followsPreviewColor };
    };

    // 칸이 없으면 부드럽게 두르고, 불투명도도 표현색도 따르지 않는다.
    expect(painting([])).toEqual({ antiAlias: true, followsOpacity: false, followsPreviewColor: false });
    expect(painting([1])).toEqual({ antiAlias: true, followsOpacity: false, followsPreviewColor: true });
    expect(painting([0, 0, 200])).toEqual({ antiAlias: false, followsOpacity: false, followsPreviewColor: false });
    expect(painting([0, 1, 200, 1, 1])).toEqual({ antiAlias: true, followsOpacity: true, followsPreviewColor: false });
    expect(painting([0, 1, 200, 0, 1])).toEqual({ antiAlias: true, followsOpacity: false, followsPreviewColor: false });
    // 머리에 적힌 전체 길이를 넘는 칸은 읽지 않는다.
    const cut = concat(withHead(2, concat(edge(1, 3, [0, 0, 0]), tone2(0), bytesOf(0, 0))), bytesOf(200, 1));
    expect(parseClipLayerEffectInfo(cut).effects!.edge).toMatchObject({ antiAlias: false, followsOpacity: false });
  });

  it("톤 절이 없어도 테두리 절 바로 뒤에서 같은 칸을 읽는다(31차 개정)", () => {
    const parsed = parseClipLayerEffectInfo(withHead(2, concat(edge(1, 3, [0, 0, 0]), bytesOf(1, 0, 100, 1))));
    expect(parsed.effects!.edge).toMatchObject({ antiAlias: false, followsOpacity: true, followsPreviewColor: true });
  });

  it("길이 있는 절은 길이를 따라 건너뛰므로 새 판이 늘린 칸이 있어도 다음 절을 읽고, 빠진 절은 건너뛴다", () => {
    const longer = withHead(2, concat(tone2(0), sized("EffectTextureMap", 1, 9, 9, 9, 9, 9), sized("EffectLine", 1)));
    expect(parseClipLayerEffectInfo(longer).effects!.enabled).toEqual(["texture-map", "line"]);
    // 모르는 이름의 절에서는 더 읽지 않는다(알리지 않는다).
    const unknown = withHead(2, concat(tone2(0), sized("EffectFuture", 1), sized("EffectLine", 1)));
    expect(parseClipLayerEffectInfo(unknown)).toEqual({ effects: { version: 2, enabled: [], edge: null, tone: tone2Parsed(0), ...noExtras }, issue: null });
  });

  it("텍스처는 켜짐·강도(`EffectRate`)·평균 농도(상위 8비트)를, 톤의 부속 절은 불투명도 반영과 포스터화 쌍을 읽는다(16·19차 개정)", () => {
    const info = withHead(2, concat(
      tone2(1),
      sized("EffectTextureMap", 1, 12, 0xc0ff_0001),
      sized("EffectApplyOpacity", 0),
      sized("EffectTonePosterize", 1, 3, 30, 80, 90, 40, 200, 10),
    ));
    expect(parseClipLayerEffectInfo(info).effects).toEqual({
      version: 2,
      enabled: ["tone", "texture-map"],
      edge: null,
      tone: tone2Parsed(1, { reflectLayerOpacity: false, posterize: { enabled: true, levels: [{ threshold: 30, density: 80 }, { threshold: 90, density: 40 }, { threshold: 200, density: 10 }] } }),
      textureMap: { enabled: true, effectRate: 12, averageDensity: 0xc0 },
      waterEdge: null,
      line: null,
    });
  });

  it("부속 절이 짧거나 포스터화 쌍의 수가 절 길이와 맞지 않으면(CSP는 기본값을 쓴다) 그 값은 null이다", () => {
    const tone = (...sections: Uint8Array[]) => parseClipLayerEffectInfo(withHead(2, concat(tone2(0), ...sections))).effects!;
    expect(tone(sized("EffectApplyOpacity")).tone).toMatchObject({ reflectLayerOpacity: null });
    expect(tone(sized("EffectTextureMap", 1)).textureMap).toEqual({ enabled: true, effectRate: null, averageDensity: null });
    expect(tone(sized("EffectTextureMap", 0, 5)).textureMap).toEqual({ enabled: false, effectRate: null, averageDensity: null });
    expect(tone(sized("EffectTonePosterize", 1, 2, 30, 80)).tone!.posterize).toBeNull();
    expect(tone(sized("EffectTonePosterize", 1, -1)).tone!.posterize).toBeNull();
    expect(tone(sized("EffectTonePosterize", 1)).tone!.posterize).toBeNull();
    expect(tone(sized("EffectTonePosterize", 1, 0)).tone!.posterize).toEqual({ enabled: true, levels: [] });
    expect(tone(sized("EffectWaterEdge", 1, 0, 0, 0, 0, 0, 0, 0)).waterEdge).toBeNull();
  });

  it("수채 경계 절은 테두리 종류와 f64 넷(범위·불투명도·어둡기·흐림 폭)을, 새 판(60바이트)은 스타일·강도·선명도까지 읽는다(16·19차 개정)", () => {
    const water = (section: Uint8Array) => parseClipLayerEffectInfo(withHead(2, concat(edge(1, 3, [0, 0, 0]), tone2(0), section))).effects!;
    const newer = water(bytesOf("EffectWaterEdge", 60, 1, "f64:2", "f64:40", "f64:30", "f64:12", 1, "f64:90", "f64:45"));
    expect(newer.waterEdge).toEqual({ edgeType: 1, radius: 2, opacity: 40, darkness: 30, blurWidth: 12, style: 1, strength: 90, vividness: 45 });
    expect(newer.enabled).toEqual(["water-edge"]);
    // 40바이트보다 길지만 새 칸이 다 들어가지 않으면 새 칸은 null이다.
    const partial = water(bytesOf("EffectWaterEdge", 44, 0, "f64:3", "f64:50", "f64:20", "f64:10", 1));
    expect(partial.waterEdge).toEqual({ edgeType: 0, radius: 3, opacity: 50, darkness: 20, blurWidth: 10, style: null, strength: null, vividness: null });
    expect(partial.enabled).toEqual(["edge"]);
  });

  it("선 추출 절은 값 아홉과 방향 표와 포스터화 쌍을 읽는다. 표에 없는 방향은 켜진 것이다(35차 개정)", () => {
    const parse = (section: Uint8Array) => parseClipLayerEffectInfo(withHead(2, concat(tone2(0), section))).effects!;
    const values = [1, 0, 0x1234_5678, 1, 1, -2, 1, 40, "f64:7.5", "f64:2"] as const;
    const read = parse(bytesOf("EffectLine", 92, ...values, 3, 2, 0, 0, 1, 7, 0, 1, 64, 75));
    expect(read.enabled).toEqual(["line"]);
    expect(read.line).toEqual({
      enabled: true, black: { enabled: false, threshold: 0x12 }, posterize: { enabled: true, levels: [{ threshold: 64, density: 75 }] }, smooths: true, widthTune: -2,
      algorithm: 1, threshold: 40, canny: { high: 7.5, low: 2 }, directions: [true, true, false, true],
    });
    // 켜짐은 0이 아니면 된다. 칸을 다 읽는지 보려고 맨 위 바이트만 채운 값을 하나씩 켠다.
    const high = 0x0100_0000;
    for (const flags of [[high, 0, 0, 0], [0, high, 0, 0], [0, 0, high, 0], [0, 0, 0, high]] as const) {
      const [enabled, black, posterize, smooths] = flags;
      const line = parse(bytesOf("EffectLine", 60, enabled, black, 0, posterize, smooths, 0, 0, 0, "f64:0", "f64:0", 0, 0)).line!;
      expect([line.enabled, line.black.enabled, line.posterize.enabled, line.smooths]).toEqual(flags.map((flag) => flag !== 0));
    }
    expect(parse(bytesOf("EffectLine", 92, ...values, 4, 0, 0, 1, 0, 2, 0, 3, 0, 0)).line?.directions).toEqual([false, false, false, false]);
    // 이름이 다른 절은 읽지 않는다.
    expect(parse(bytesOf("EffectLineX", 60, ...values, 0, 0)).line).toBeNull();
    // 표가 둘 다 비어 있어도 된다. 같은 방향이 거듭 나오면 마지막 것을 쓴다.
    expect(parse(bytesOf("EffectLine", 60, ...values, 0, 0)).line).toMatchObject({ directions: [true, true, true, true], posterize: { levels: [] } });
    expect(parse(bytesOf("EffectLine", 76, ...values, 2, 0, 1, 0, 0, 0)).line?.directions).toEqual([false, true, true, true]);
  });

  it("선 추출 절이 값이나 표를 다 담지 못하면 설정은 null이고 켜짐만 남는다", () => {
    const parse = (section: Uint8Array) => parseClipLayerEffectInfo(withHead(2, concat(tone2(0), section))).effects!;
    const values = [1, 0, 0, 0, 0, 0, 0, 15, "f64:5", "f64:5"] as const;
    for (const section of [sized("EffectLine", 1), bytesOf("EffectLine", 52, ...values), bytesOf("EffectLine", 56, ...values, 0), bytesOf("EffectLine", 60, ...values, 1, 0), bytesOf("EffectLine", 60, ...values, -1, 0), bytesOf("EffectLine", 60, ...values, 0, 1), bytesOf("EffectLine", 60, ...values, 0, -1)]) {
      expect(parse(section)).toMatchObject({ enabled: ["line"], line: null });
    }
  });

  it("테두리 효과는 켜짐과 종류로 하나만 정한다: 종류 1이면 수채 경계, 그 밖은 테두리, 꺼져 있으면 종류와 상관없이 켜진 효과가 아니다(19차 개정)", () => {
    const parse = (...parts: Uint8Array[]) => parseClipLayerEffectInfo(withHead(2, concat(...parts))).effects!;
    const kinds = (on: number, ...sections: Uint8Array[]) => parse(edge(on, 3, [0, 0, 0]), tone2(0), ...sections).enabled;
    expect(kinds(1, sized("EffectWaterEdge", 1))).toEqual(["water-edge"]);
    expect(kinds(1, sized("EffectWaterEdge", 0))).toEqual(["edge"]);
    expect(kinds(1, sized("EffectWaterEdge", 2))).toEqual(["edge"]);
    expect(kinds(1)).toEqual(["edge"]);
    expect(kinds(0, sized("EffectWaterEdge", 1))).toEqual([]);
    // 길이 칸뿐인 절에서는 종류를 읽지 않고(0) 종류 칸만 있는 짧은 절에서는 종류만 읽는다(값은 null).
    expect(kinds(1, bytesOf("EffectWaterEdge", 4))).toEqual(["edge"]);
    expect(parse(edge(1, 3, [0, 0, 0]), tone2(0), sized("EffectWaterEdge", 1)).waterEdge).toBeNull();
    // 테두리 효과는 절 순서대로 맨 앞이다.
    const all = parse(edge(1, 3, [0, 0, 0]), tone2(1), sized("EffectTextureMap", 1, 5, 0), sized("EffectWaterEdge", 1), sized("EffectLine", 1));
    expect(all.enabled).toEqual(["water-edge", "tone", "texture-map", "line"]);
  });

  it("없으면 missing, 한도를 넘으면 resource, 판 3 이상은 version-unknown으로 알리고 효과는 null이다", () => {
    expect(parseClipLayerEffectInfo(null)).toEqual({
      effects: null,
      issue: { code: "clip-layer-effect-info-missing", message: "LayerEffectAttached가 1인데 LayerEffectInfo가 없어 효과 종류를 모른다", resource: false },
    });
    expect(parseClipLayerEffectInfo(new Uint8Array(CLIP_EFFECT_INFO_MAX_BYTES + 1))).toEqual({
      effects: null,
      issue: { code: "clip-layer-effect-info-too-large", message: `LayerEffectInfo가 한도 ${CLIP_EFFECT_INFO_MAX_BYTES}바이트를 넘어 읽지 않았다`, resource: true },
    });
    expect(parseClipLayerEffectInfo(withHead(3, tone2(1)))).toEqual({
      effects: null,
      issue: { code: "clip-layer-effect-version-unknown", message: "LayerEffectInfo 판 3은 읽지 않는다(0~2만 안다)", resource: false },
    });
  });

  it.each([
    ["BLOB이 아니다", "효과", "BLOB이 아니다"],
    ["머리보다 짧다", Uint8Array.of(0, 0, 0, 8, 0, 0, 0), "머리(8바이트)보다 짧다(7바이트)"],
    ["전체 길이가 BLOB보다 길다", withHead(2, new Uint8Array(0), 9), "머리의 전체 길이 9가 BLOB 길이 8와 맞지 않는다"],
    ["전체 길이가 머리보다 짧다", withHead(2, new Uint8Array(0), 7), "머리의 전체 길이 7가 BLOB 길이 8와 맞지 않는다"],
    ["이름 글자 수가 BLOB 밖으로 나간다", withHead(2, bytesOf(30)), "EffectEdge 절 이름이 BLOB 밖으로 나간다"],
    ["테두리 절이 잘렸다", withHead(2, bytesOf("EffectEdge", 1)), "EffectEdge 절이 BLOB 밖으로 나간다"],
    ["톤 절이 잘렸다", withHead(2, bytesOf("EffectTone", 1, 0)), "EffectTone 절이 BLOB 밖으로 나간다"],
    ["절 길이가 남은 바이트보다 길다", withHead(2, concat(tone2(0), bytesOf("EffectLine", 99, 1))), "EffectLine 절 길이 99가 남은 8바이트와 맞지 않는다"],
    ["켜짐 칸이 있는 절의 길이가 8보다 짧다", withHead(2, concat(tone2(0), bytesOf("EffectLine", 4))), "EffectLine 절 길이 4가 남은 4바이트와 맞지 않는다"],
    ["길이 칸이 잘렸다", withHead(2, concat(tone2(0), bytesOf("EffectLine"))), "EffectLine 절의 길이 칸이 BLOB 밖으로 나간다"],
  ])("구조가 맞지 않으면 invalid로 알린다: %s", (_name, cell, detail) => {
    expect(parseClipLayerEffectInfo(cell)).toEqual({ effects: null, issue: { code: "clip-layer-effect-info-invalid", message: `LayerEffectInfo를 읽지 못했다: ${detail}`, resource: false } });
  });

  it("머리의 전체 길이 뒤에 남은 바이트는 보지 않는다", () => {
    const info = concat(withHead(2, edge(1, 4, [0, 0, 0])), bytesOf("EffectTone", 1));
    expect(parseClipLayerEffectInfo(info).effects!.enabled).toEqual(["edge"]);
  });

  it("종류 이름은 한국어로 알린다", () => {
    expect((["edge", "tone", "texture-map", "water-edge", "line"] as const).map(clipLayerEffectKindName)).toEqual(["테두리", "톤", "텍스처", "수채 경계", "선 추출"]);
  });
});

const byId = (layers: readonly ClipLayer[], id: number): ClipLayer => layers.find((layer) => layer.id === id)!;
const effectLayer = (id: number, info: Uint8Array | string | null): FixtureLayer => ({ id, name: `fx-${id}`, layerType: 1, overrides: { LayerEffectInfo: info } });
const attach = (ids: readonly number[], value: number | null = 1) => (run: (sql: string, ...params: (number | null)[]) => void): void => {
  run("ALTER TABLE Layer ADD COLUMN LayerEffectAttached");
  for (const id of ids) run("UPDATE Layer SET LayerEffectAttached = ? WHERE MainId = ?", value, id);
};
const isEffectRequest = (request: ClipSqliteSelect): boolean => request.table === "Layer" && request.columns.some((column) => column.name === "LayerEffectInfo");

describe("importChunkedSqliteDocument: 레이어 효과 설정", () => {
  it("LayerEffectAttached가 1인 레이어만 설정을 읽어 effects에 싣고, 켜진 효과를 이름과 함께 적용하지 않는다고 알린다", async () => {
    const result = await importSpec({
      layers: [{ id: 1, children: [2, 3, 4] }, effectLayer(2, sampleLikeInfo()), effectLayer(3, sampleLikeInfo()), effectLayer(4, withHead(2, tone2(0)))],
      afterBuild: attach([2, 4]),
    });

    expect(byId(result.layers, 2)).toMatchObject({ effectsAttached: true, effects: { version: 2, enabled: ["edge"] } });
    expect(byId(result.layers, 3)).toMatchObject({ effectsAttached: false, effects: null });
    // 켜진 효과가 없으면 적용하지 않는 효과도 없으므로 알리지 않는다.
    expect(byId(result.layers, 4).effects).toEqual({ version: 2, enabled: [], edge: null, tone: tone2Parsed(0), ...noExtras });
    const notApplied = result.unsupported.filter((issue) => issue.code === "clip-layer-effect-not-applied");
    expect(notApplied.map((issue) => [issue.message, issue.path])).toEqual([["레이어 효과(테두리): 효과를 적용하지 않고 효과 전 픽셀을 싣는다", 'layers[2] (id 2 "fx-2")']]);
    expect(CLIP_BY_DESIGN_UNSUPPORTED_CODES.has("clip-layer-effect-not-applied")).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("마스크로 자른 모양에 효과를 거는 레이어를 알린다. 열이 없으면 효과를 건 다음 자른다고 본다(31차 개정)", async () => {
    const spec = { layers: [{ id: 1, children: [2, 3] }, effectLayer(2, sampleLikeInfo()), effectLayer(3, sampleLikeInfo())] };
    const before = async (column: boolean): Promise<readonly boolean[]> => {
      const { layers } = await importSpec({
        ...spec,
        afterBuild: (run) => {
          attach([2, 3])(run);
          if (!column) return;
          run("ALTER TABLE Layer ADD COLUMN EffectRangeType");
          run("UPDATE Layer SET EffectRangeType = 1 WHERE MainId = 3");
        },
      });
      return [2, 3].map((id) => byId(layers, id).masksBeforeEffects);
    };
    expect(await before(true)).toEqual([false, true]);
    expect(await before(false)).toEqual([false, false]);
  });

  it("설정 칸은 레이어 행에서 16개씩 한도 + 1바이트로 다시 읽는다", async () => {
    const ids = Array.from({ length: 18 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec(
      { layers: [{ id: 1, children: ids }, ...ids.map((id) => effectLayer(id, sampleLikeInfo()))], afterBuild: attach(ids) },
      { openSqlite: createNodeSqliteOpener({ log }) },
    );

    const requests = log.selects.filter(isEffectRequest);
    expect(requests.map((request) => [request.where?.column, request.where?.in.length, request.limit])).toEqual([
      ["_PW_ID", 16, 16],
      ["_PW_ID", 2, 2],
    ]);
    expect(requests[0]!.columns.find((column) => column.name === "LayerEffectInfo")).toEqual({ name: "LayerEffectInfo", limit: CLIP_EFFECT_INFO_MAX_BYTES + 1, textLimit: 0 });
    expect(ids.map((id) => byId(result.layers, id).effects?.enabled)).toEqual(ids.map(() => ["edge"]));
  });

  it("설정이 없거나 읽을 수 없으면 경고하고 종류 없이 알린다. 열이 없는 표에서는 레이어마다 없다고 알린다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2, 3] }, effectLayer(2, null), effectLayer(3, "효과")], afterBuild: attach([2, 3]) });

    expect([2, 3].map((id) => byId(result.layers, id).effects)).toEqual([null, null]);
    expect(codes(result.warnings)).toEqual(["clip-layer-effect-info-invalid", "clip-layer-effect-info-missing"]);
    expect(result.unsupported.filter((issue) => issue.code === "clip-layer-effect-not-applied").map((issue) => issue.message)).toEqual([
      "레이어 효과(LayerEffectAttached = 1): 효과를 적용하지 않고 효과 전 픽셀을 싣는다",
      "레이어 효과(LayerEffectAttached = 1): 효과를 적용하지 않고 효과 전 픽셀을 싣는다",
    ]);

    const noColumn = await importSpec({ layers: [{ id: 1, children: [2] }, effectLayer(2, null)], afterBuild: attach([2]), omitColumns: { Layer: ["LayerEffectInfo"] } });
    expect(codes(noColumn.warnings)).toEqual(["clip-layer-effect-info-missing"]);
  });

  it("한도를 넘는 설정은 unsupported의 resource로 알린다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, effectLayer(2, new Uint8Array(CLIP_EFFECT_INFO_MAX_BYTES + 5))], afterBuild: attach([2]) });

    expect(byId(result.layers, 2).effects).toBeNull();
    expect(result.unsupported.filter((issue) => issue.code === "clip-layer-effect-info-too-large").map((issue) => issue.scope)).toEqual(["resource"]);
    expect(result.warnings).toEqual([]);
  });

  it("설정을 읽다 판독기가 실패하면 경고만 남기고, 효과가 붙은 레이어는 종류 없이 알린다", async () => {
    const failing = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isEffectRequest(request)) throw new Error("효과 읽기 실패");
        return rows;
      },
    });
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, effectLayer(2, sampleLikeInfo())], afterBuild: attach([2]) }, { openSqlite: failing });

    expect(byId(result.layers, 2).effects).toBeNull();
    expect(result.warnings).toEqual([
      { scope: "semantic", code: "clip-layer-effect-unreadable", message: "레이어 효과 설정을 끝까지 읽지 못해 남은 레이어의 effects는 null이다: SQLite 판독기가 실패했다: 효과 읽기 실패" },
    ]);
    expect(codes(result.unsupported)).toContain("clip-layer-effect-not-applied");
  });
});
