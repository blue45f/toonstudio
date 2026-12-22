import { describe, expect, it } from "vitest";

import { type FixtureLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { createNodeSqliteOpener, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { type ClipLayer, type ClipSqliteSelect } from "../chunked-sqlite-document";
import { CLIP_GRADIENT_INFO_MAX_BYTES, parseClipGradationData, parseClipGradientInfo } from "../chunked-sqlite-gradient";

/**
 * 손으로 쓴 바이트 열: 숫자는 u32 BE, `f64:` 접두 문자열은 f64 BE, 그 밖의 문자열은 `u32 글자 수` + UTF-16BE 이름이다. 읽기 코드와 독립된
 * 인코더다. 배치는 CELSYS 공식 샘플의 실제 BLOB(판 2, 292바이트)에서 본 순서와 길이를 따랐고 값은 새로 정했다.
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

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
};

/** 머리(`u32 전체 길이`, `u32 판`)를 붙인다. `total`을 주면 그 값을 전체 길이로 적는다. */
function withHead(version: number, body: Uint8Array, total?: number): Uint8Array {
  return concat(bytesOf(total ?? body.byteLength + 8, version), body);
}

/** 스톱 하나(28바이트): R·G·B·A(32비트로 펼친 값), 플래그, 위치(0~32768), 곡선 점 수. */
const stop = (rgba: readonly [number, number, number, number], kind: number, position: number, points = 0): number[] => [...rgba, kind, position, points];
/** `GradationData` 안쪽(길이 칸 뒤): 16바이트 머리(머리 크기, 스톱 크기, 스톱 수, 곡선 점 크기) + 스톱들 + 곡선 점들. */
const data16 = (stops: readonly number[][], points: readonly string[] = []): Uint8Array => bytesOf(16, 28, stops.length, 16, ...stops.flat(), ...points);
const dataSection = (inner: Uint8Array): Uint8Array => concat(bytesOf("GradationData", inner.byteLength), inner);
/** `GradationSetting`(68바이트, 길이 칸 없음): u32 셋과 f64 일곱. */
const setting = (shapeCode: number, reals: readonly number[] = [100, 100, 0, 10, 20, 110, 220], words: readonly [number, number] = [0, 1]): Uint8Array =>
  bytesOf("GradationSetting", words[0], shapeCode, words[1], ...reals.map((value) => `f64:${value}`));
const add0001 = (solid: number, rgb: readonly [number, number, number], dither: number | null = 1): Uint8Array =>
  bytesOf("GradationSettingAdd0001", dither === null ? 16 : 20, solid, ...rgb, ...(dither === null ? [] : [dither]));

const ROSE: [number, number, number] = [0xffff_ffff, 0, 0x8080_8080];
/** 실제 샘플의 단색 채움과 같은 배치(판 2, 292바이트): 스톱 둘(플래그 1·2, 위치 0·32768), 직선, 단색 채움 표지 1. */
function solidFillInfo(): Uint8Array {
  return withHead(
    2,
    concat(
      dataSection(data16([stop([...ROSE, 0xffff_ffff], 1, 0), stop([0xffff_ffff, 0xffff_ffff, 0xffff_ffff, 0xffff_ffff], 2, 32_768)])),
      setting(0),
      add0001(1, ROSE),
    ),
  );
}

describe("parseClipGradientInfo", () => {
  it("단색 채움 BLOB에서 스톱(32비트 값의 상위 8비트), 위치(32768이 끝), 모양, 단색 채움 색을 읽는다", () => {
    const info = solidFillInfo();
    expect(info.byteLength).toBe(292);
    expect(parseClipGradientInfo(info)).toEqual({
      gradient: {
        version: 2,
        stops: [
          { color: { r: 255, g: 0, b: 128, a: 255 }, flags: 1, position: 0, positionRaw: 0, curve: [] },
          { color: { r: 255, g: 255, b: 255, a: 255 }, flags: 2, position: 1, positionRaw: 32_768, curve: [] },
        ],
        blendMethod: 0,
        luminanceCorrection: 3,
        shape: { kind: "linear", code: 0, repeat: "clamp", repeatCode: 0, antiAlias: true, ellipseWidth: 100, ellipseHeight: 100, rotation: 0, start: { x: 10, y: 20 }, end: { x: 110, y: 220 } },
        solidFill: { r: 255, g: 0, b: 128 },
        dither: true,
      },
      issue: null,
    });
  });

  it("24바이트 머리의 혼색 방법·밝기 보정과 스톱마다의 곡선 점(모든 스톱 뒤에 스톱 순서로)을 읽는다", () => {
    const inner = bytesOf(
      24, 28, 3, 16, 2, 1,
      ...stop([0, 0, 0, 0xffff_ffff], 0, 0, 2),
      ...stop([0x8080_8080, 0x4040_4040, 0x2020_2020, 0x8000_0000], 0, 16_384, 0),
      ...stop([0xffff_ffff, 0xffff_ffff, 0xffff_ffff, 0], 0, 32_640, 1),
      "f64:0.25", "f64:0.1", "f64:0.75", "f64:0.9", "f64:0.5", "f64:0.5",
    );
    const parsed = parseClipGradationData(inner);
    expect(parsed).toEqual({
      stops: [
        { color: { r: 0, g: 0, b: 0, a: 255 }, flags: 0, position: 0, positionRaw: 0, curve: [{ x: 0.25, y: 0.1 }, { x: 0.75, y: 0.9 }] },
        { color: { r: 128, g: 64, b: 32, a: 128 }, flags: 0, position: 0.5, positionRaw: 16_384, curve: [] },
        { color: { r: 255, g: 255, b: 255, a: 0 }, flags: 0, position: 32_640 / 32_768, positionRaw: 32_640, curve: [{ x: 0.5, y: 0.5 }] },
      ],
      blendMethod: 2,
      luminanceCorrection: 1,
    });
  });

  it("혼색 번호가 4 이상이면 CSP처럼 지각적(1)·밝기 보정 3으로 읽고, 머리가 더 길거나 스톱·곡선 점 크기가 크면 그 간격으로 읽는다", () => {
    const wide = bytesOf(
      28, 32, 2, 20, 7, 0, 0xdead_beef,
      ...stop([0x1000_0000, 0x2000_0000, 0x3000_0000, 0xffff_ffff], -1, 100, 2), 0xcafe_f00d,
      ...stop([0x4000_0000, 0x5000_0000, 0x6000_0000, 0x7000_0000], 3, 200, 0), 0xcafe_f00d,
      "f64:1", "f64:2", 0xffff_ffff,
      "f64:3", "f64:4", 0xffff_ffff,
    );
    expect(parseClipGradationData(wide)).toEqual({
      stops: [
        { color: { r: 16, g: 32, b: 48, a: 255 }, flags: -1, position: 100 / 32_768, positionRaw: 100, curve: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
        { color: { r: 64, g: 80, b: 96, a: 112 }, flags: 3, position: 200 / 32_768, positionRaw: 200, curve: [] },
      ],
      blendMethod: 1,
      luminanceCorrection: 3,
    });
    // 경계: 4는 CSP처럼 1·3으로 바꾸고 3은 그대로 읽는다.
    const methodOf = (method: number, correction: number) => parseClipGradationData(bytesOf(24, 28, 0, 16, method, correction));
    expect(methodOf(4, 0)).toEqual({ stops: [], blendMethod: 1, luminanceCorrection: 3 });
    expect(methodOf(3, 0)).toEqual({ stops: [], blendMethod: 3, luminanceCorrection: 0 });
  });

  it("판 0은 Add0001을 읽지 않고, 판 1은 마지막 칸을 읽지 않는다. GradationSetting이 없으면 Add0001도 읽지 않는다(CSP와 같다)", () => {
    const body = concat(dataSection(data16([])), setting(1), add0001(1, ROSE, 5));
    expect(parseClipGradientInfo(withHead(0, body)).gradient).toMatchObject({ version: 0, stops: [], shape: { kind: "circle", code: 1 }, solidFill: null, dither: false });
    expect(parseClipGradientInfo(withHead(1, body)).gradient).toMatchObject({ version: 1, solidFill: { r: 255, g: 0, b: 128 }, dither: false });
    expect(parseClipGradientInfo(withHead(2, body)).gradient).toMatchObject({ version: 2, dither: true });
    expect(parseClipGradientInfo(withHead(2, concat(dataSection(data16([])), setting(1), add0001(1, ROSE, 0)))).gradient).toMatchObject({ dither: false });
    expect(parseClipGradientInfo(withHead(2, concat(dataSection(data16([])), add0001(1, ROSE))))).toEqual({
      gradient: { version: 2, stops: [], blendMethod: 0, luminanceCorrection: 3, shape: null, solidFill: null, dither: true },
      issue: null,
    });
  });

  it("GradationData가 없으면 스톱·혼색이 null이고, 단색 표지가 0이면 채움 색이 없으며, 길이 16의 Add0001에는 마지막 칸이 없다", () => {
    const parsed = parseClipGradientInfo(withHead(2, concat(setting(2, [1, 2, 3, 4, 5, 6, 7], [3, 0]), add0001(0, ROSE, null))));
    expect(parsed).toEqual({
      gradient: {
        version: 2,
        stops: null,
        blendMethod: null,
        luminanceCorrection: null,
        shape: { kind: "ellipse", code: 2, repeat: "none", repeatCode: 3, antiAlias: false, ellipseWidth: 1, ellipseHeight: 2, rotation: 3, start: { x: 4, y: 5 }, end: { x: 6, y: 7 } },
        solidFill: null,
        dither: false,
      },
      issue: null,
    });
  });

  it("없으면 missing, 한도를 넘으면 resource, 판 3 이상은 판 2처럼 읽고 version-unknown으로 알린다", () => {
    expect(parseClipGradientInfo(null)).toMatchObject({ gradient: null, issue: { code: "clip-layer-gradient-info-missing", resource: false } });
    expect(parseClipGradientInfo(new Uint8Array(CLIP_GRADIENT_INFO_MAX_BYTES + 1))).toMatchObject({ gradient: null, issue: { code: "clip-layer-gradient-info-too-large", resource: true } });
    const future = parseClipGradientInfo(withHead(3, concat(dataSection(data16([])), setting(0), add0001(1, ROSE, 9))));
    expect(future).toMatchObject({
      gradient: { version: 3, solidFill: { r: 255, g: 0, b: 128 }, dither: true },
      issue: { code: "clip-layer-gradient-version-unknown", message: "GradationFillInfo 판 3은 판 2와 같은 배치로 읽었다(0~2만 안다)", resource: false },
    });
  });

  it.each([
    ["BLOB이 아님", "채움", "BLOB이 아니다"],
    ["머리보다 짧음", new Uint8Array(7), "머리(8바이트)보다 짧다(7바이트)"],
    ["전체 길이가 BLOB보다 김", withHead(2, new Uint8Array(4), 13), "머리의 전체 길이 13가 BLOB 길이 12와 맞지 않는다"],
    ["전체 길이가 머리보다 짧음", withHead(2, new Uint8Array(4), 7), "머리의 전체 길이 7가 BLOB 길이 12와 맞지 않는다"],
    ["이름 글자 수가 밖으로", withHead(2, bytesOf(9)), "GradationData 절 이름이 BLOB 밖으로 나간다"],
    ["길이 칸이 밖으로", withHead(2, bytesOf("GradationData")), "GradationData 절의 길이 칸이 BLOB 밖으로 나간다"],
    ["절 길이가 남은 바이트보다 김", withHead(2, concat(bytesOf("GradationData", 17), data16([]))), "GradationData 절 길이 17가 남은 16바이트보다 길다"],
    ["데이터 머리보다 짧음", withHead(2, dataSection(bytesOf(16, 28, 0))), "GradationData가 머리(16바이트)보다 짧다(12바이트)"],
    ["머리 크기 16 미만", withHead(2, dataSection(bytesOf(12, 28, 0, 16))), "GradationData 머리 크기 12가 맞지 않는다"],
    ["머리 크기가 데이터보다 큼", withHead(2, dataSection(bytesOf(20, 28, 0, 16))), "GradationData 머리 크기 20가 맞지 않는다"],
    ["머리 크기가 혼색 칸에 모자람", withHead(2, dataSection(bytesOf(20, 28, 0, 16, 0))), "GradationData 머리 크기 20가 혼색 칸(24바이트)에 모자란다"],
    ["스톱 크기 28 미만", withHead(2, dataSection(bytesOf(16, 24, 0, 16))), "스톱 크기 24가 28보다 작다"],
    ["곡선 점 크기 16 미만", withHead(2, dataSection(bytesOf(16, 28, 0, 8))), "곡선 점 크기 8가 16보다 작다"],
    ["스톱이 밖으로", withHead(2, dataSection(bytesOf(16, 28, 1, 16, 0, 0, 0, 0, 0, 0))), "스톱 1개가 GradationData 40바이트에 들지 않는다"],
    ["곡선 점이 밖으로", withHead(2, dataSection(concat(data16([stop([0, 0, 0, 0], 0, 0, 1)]), bytesOf("f64:1")))), "스톱 0의 곡선 점 1개가 GradationData 안에 들지 않는다"],
    ["설정 절이 밖으로", withHead(2, concat(dataSection(data16([])), bytesOf("GradationSetting", 0, 0, 0))), "GradationSetting 절이 BLOB 밖으로 나간다"],
    ["설정 이름이 밖으로", withHead(2, concat(dataSection(data16([])), bytesOf(40))), "GradationSetting 절 이름이 BLOB 밖으로 나간다"],
    ["Add0001 이름이 밖으로", withHead(2, concat(dataSection(data16([])), setting(0), bytesOf(30))), "GradationSettingAdd0001 절 이름이 BLOB 밖으로 나간다"],
    ["Add0001이 밖으로", withHead(2, concat(dataSection(data16([])), setting(0), bytesOf("GradationSettingAdd0001", 20, 1, 0, 0))), "GradationSettingAdd0001 절이 BLOB 밖으로 나간다"],
    ["Add0001 마지막 칸이 밖으로", withHead(2, concat(dataSection(data16([])), setting(0), bytesOf("GradationSettingAdd0001", 20, 1, 0, 0, 0))), "GradationSettingAdd0001 절의 마지막 칸이 BLOB 밖으로 나간다"],
  ] as const)("%s이면 invalid", (_name, cell, message) => {
    expect(parseClipGradientInfo(cell)).toEqual({ gradient: null, issue: { code: "clip-layer-gradient-info-invalid", message: `GradationFillInfo를 읽지 못했다: ${message}`, resource: false } });
  });

  it("이름이 다른 절은 없는 것으로 보고 다음 이름을 맞추며, 전체 길이 뒤의 바이트는 보지 않는다", () => {
    const body = concat(setting(0), add0001(1, ROSE));
    const info = withHead(2, body);
    const padded = concat(info, bytesOf("GradationData", 4, 1));
    expect(parseClipGradientInfo(padded)).toEqual(parseClipGradientInfo(info));
    expect(parseClipGradientInfo(withHead(2, concat(bytesOf("GradationDatb", 0), body))).gradient).toMatchObject({ stops: null, shape: null, solidFill: null });
  });
});

const byId = (layers: readonly ClipLayer[], id: number): ClipLayer => layers.find((layer) => layer.id === id)!;
const fillLayer = (id: number, info: Uint8Array | string | null, layerType = 2): FixtureLayer => ({ id, name: `fill-${id}`, layerType, overrides: { GradationFillInfo: info } });
/** 설정 칸을 다시 읽는 조회(레이어 행 조회는 이 열의 길이만 묻는다). */
const isGradientRequest = (request: ClipSqliteSelect): boolean =>
  request.table === "Layer" && request.columns.some((column) => column.name === "GradationFillInfo" && column.mode === undefined);

describe("importChunkedSqliteDocument: 채움 설정", () => {
  it("채움 레이어의 GradationFillInfo를 gradient에 싣고, 그 밖의 레이어는 null이다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2, 3] }, fillLayer(2, solidFillInfo()), { id: 3, name: "plain", layerType: 1 }] });

    expect(byId(result.layers, 2)).toMatchObject({ kind: "fill", gradient: { version: 2, solidFill: { r: 255, g: 0, b: 128 } } });
    expect(byId(result.layers, 3).gradient).toBeNull();
    expect(result.unsupported.filter((issue) => issue.code === "clip-layer-kind-not-rendered").map((issue) => issue.message)).toEqual([
      "채움(그라데이션·단색) 레이어: 설정은 `gradient`로 읽지만 그리지 않고, 저장된 픽셀은 낡았을 수 있다고 제3자 명세 S1이 적어 읽지 않는다",
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("설정 칸은 레이어 행에서 16개씩 한도 + 1바이트로 다시 읽는다", async () => {
    const ids = Array.from({ length: 17 }, (_, index) => index + 2);
    const log: NodeSqliteCallLog = { selects: [], tableColumnCalls: 0, closed: false };
    const result = await importSpec({ layers: [{ id: 1, children: ids }, ...ids.map((id) => fillLayer(id, solidFillInfo()))] }, { openSqlite: createNodeSqliteOpener({ log }) });

    const requests = log.selects.filter(isGradientRequest);
    expect(requests.map((request) => [request.where?.column, request.where?.in.length, request.limit])).toEqual([
      ["_PW_ID", 16, 16],
      ["_PW_ID", 1, 1],
    ]);
    expect(requests[0]!.columns.find((column) => column.name === "GradationFillInfo")).toEqual({ name: "GradationFillInfo", limit: CLIP_GRADIENT_INFO_MAX_BYTES + 1, textLimit: 0 });
    expect(ids.map((id) => byId(result.layers, id).gradient?.solidFill)).toEqual(ids.map(() => ({ r: 255, g: 0, b: 128 })));
  });

  it("읽을 수 없는 설정은 경고하고 gradient는 null이며, 한도를 넘으면 unsupported의 resource로 알린다", async () => {
    const result = await importSpec({ layers: [{ id: 1, children: [2, 3] }, fillLayer(2, "채움"), fillLayer(3, new Uint8Array(CLIP_GRADIENT_INFO_MAX_BYTES + 3))] });

    expect([2, 3].map((id) => byId(result.layers, id).gradient)).toEqual([null, null]);
    expect(codes(result.warnings)).toEqual(["clip-layer-gradient-info-invalid"]);
    expect(result.unsupported.filter((issue) => issue.code === "clip-layer-gradient-info-too-large").map((issue) => issue.scope)).toEqual(["resource"]);
  });

  it("설정을 읽다 판독기가 실패하면 경고만 남기고 gradient는 null이다", async () => {
    const failing = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (isGradientRequest(request)) throw new Error("채움 읽기 실패");
        return rows;
      },
    });
    const result = await importSpec({ layers: [{ id: 1, children: [2] }, fillLayer(2, solidFillInfo())] }, { openSqlite: failing });

    expect(byId(result.layers, 2).gradient).toBeNull();
    expect(result.warnings).toEqual([
      { scope: "semantic", code: "clip-layer-gradient-unreadable", message: "채움 설정을 끝까지 읽지 못해 남은 레이어의 gradient는 null이다: SQLite 판독기가 실패했다: 채움 읽기 실패" },
    ]);
  });
});
