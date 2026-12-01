import { initializeCanvas, readPsd } from "ag-psd";
import { describe, expect, it } from "vitest";

import { buildCharacterSemanticPsd } from "./character-shaper-psd-assembly";
import { createCharacterExportPreflight } from "../character-platform/export/character-export-preflight";

import type { CharacterSemanticPass, CharacterSemanticPassId } from "./character-shaper-contract";
import type { Layer } from "ag-psd";

initializeCanvas(() => { throw new Error("이 검증은 DOM 캔버스를 사용하지 않습니다."); },
  (width, height): ImageData => ({ width, height, colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4) }));

type Pixel = readonly [number, number, number, number];

/**
 * 프로덕션 수학을 호출하지 않는 normal/Multiply/Screen·그룹 마스크·클리핑 합성기.
 * ag-psd 의 `children` 은 맨 아래 레이어부터 나열되므로 앞에서부터 쌓는다.
 */
function composite(layers: readonly Layer[], pixel: number): Pixel {
  let out: Pixel = [0, 0, 0, 0];
  for (const layer of layers) {
    if (layer.hidden) continue;
    const data = layer.imageData?.data;
    const source: Pixel = layer.children ? composite(layer.children, pixel)
      : [data?.[pixel * 4] ?? 0, data?.[pixel * 4 + 1] ?? 0, data?.[pixel * 4 + 2] ?? 0, (data?.[pixel * 4 + 3] ?? 0) / 255];
    const mask = layer.mask?.imageData?.data;
    const alpha = source[3] * (layer.opacity ?? 1) * (mask ? (mask[pixel * 4] ?? 0) / 255 : 1);
    const blend = (channel: number) => layer.blendMode === "multiply" ? out[channel] * source[channel] / 255
      : layer.blendMode === "screen" ? 255 - (255 - out[channel]) * (255 - source[channel]) / 255 : source[channel];
    if (layer.clipping) {
      const clipped = (c: number) => out[c] * (1 - alpha) + blend(c) * alpha;
      if (out[3] > 0) out = [clipped(0), clipped(1), clipped(2), out[3]];
      continue;
    }
    const nextAlpha = alpha + out[3] * (1 - alpha);
    const colour = (channel: number) => nextAlpha === 0 ? 0 : ((1 - alpha) * out[3] * out[channel]
      + (1 - out[3]) * alpha * source[channel] + out[3] * alpha * blend(channel)) / nextAlpha;
    out = [colour(0), colour(1), colour(2), nextAlpha];
  }
  return out;
}

function pass(id: CharacterSemanticPassId, pixels: readonly Pixel[]): CharacterSemanticPass {
  return { id, width: 3, height: 1, rgba: new Uint8ClampedArray(pixels.flatMap((pixel) => [...pixel])) };
}

function fixture() {
  const flat: Pixel[] = [[60, 80, 130, 255], [40, 70, 100, 96], [180, 120, 90, 180]];
  const shadow: Pixel[] = [[120, 160, 220, 255], [60, 180, 100, 96], [200, 160, 180, 255]];
  const highlight: Pixel[] = [[20, 40, 10, 128], [30, 10, 40, 96], [20, 10, 30, 64]];
  const appearance: Pixel[] = flat.map((pixel, index) => {
    const dark = (channel: number) => pixel[channel] * (1 - shadow[index][3] / 255 + shadow[index][channel] / 255 * shadow[index][3] / 255);
    const channel = (c: number) => Math.round(dark(c) + (255 - dark(c)) * highlight[index][c] / 255 * highlight[index][3] / 255);
    return [channel(0), channel(1), channel(2), pixel[3]];
  });
  const passes = [pass("beauty", appearance), pass("flat", flat), pass("shadow", shadow), pass("highlight", highlight),
    // 안쪽 선은 완전히 덮인 머리카락 위에만, 바깥 외곽선은 반투명 가장자리에 있다(실제 캡처와 같은 배치).
    pass("line-inner", [[0, 0, 0, 120], [0, 0, 0, 0], [0, 0, 0, 0]]),
    pass("line-outer", [[0, 0, 0, 0], [0, 0, 0, 80], [0, 0, 0, 0]]),
    // 머리카락 자신의 외곽선만 따로 그린 패스: 안쪽 선은 머리카락이 그렸다.
    pass("line-hair", [[0, 0, 0, 120], [0, 0, 0, 0], [0, 0, 0, 0]]),
    pass("mask-hair", [[255, 255, 255, 255], [255, 255, 255, 96], [255, 255, 255, 0]]),
    pass("mask-skin", [[255, 255, 255, 0], [255, 255, 255, 0], [255, 255, 255, 180]])];
  return { passes, appearance };
}

async function roundtrip(passes: readonly CharacterSemanticPass[], createHairLayer: boolean) {
  const result = buildCharacterSemanticPsd(passes, [], { title: "머리카락 색 분리", createHairLayer });
  const psd = readPsd(await result.blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  return { ...result, psd };
}

function child(layers: readonly Layer[] | undefined, name: string): Layer | undefined {
  return layers?.find((layer) => layer.name === name);
}

describe("PSD 실제 머리카락 색 분리", () => {
  it("비흰색·반투명 머리카락을 나눠도 PSD 재합성이 같고, 선을 끄면 색이 원래대로 남는다", async () => {
    const { passes, appearance } = fixture();
    const originals = passes.map((entry) => new Uint8ClampedArray(entry.rgba));
    const off = await roundtrip(passes, false); const on = await roundtrip(passes, true);
    expect(passes.map((entry) => entry.rgba)).toEqual(originals);
    const character = child(on.psd.children, "캐릭터");
    const hair = child(character?.children, "머리카락");
    // 맨 아래 머리 밑색 위에 머리 음영 · 머리 선이 차례로 클리핑된다(ag-psd 는 아래부터 나열한다).
    expect(hair?.children?.map((layer) => layer.name)).toEqual(["머리 밑색", "머리 음영", "머리 선"]);
    expect(child(hair?.children, "머리 선")?.hidden).toBeFalsy();
    expect(child(hair?.children, "머리 선")?.clipping).toBe(true); expect(child(hair?.children, "머리 음영")?.clipping).toBe(true);
    expect(child(hair?.children, "머리 밑색")?.imageData?.data.slice(0, 3)).not.toEqual(new Uint8ClampedArray([255, 255, 255]));
    // 머리 위 안쪽 선은 머리카락 그룹으로 옮겨 가 선화 그룹에 두 번 남지 않는다. 바깥 외곽선은 그대로다.
    const innerOff = child(child(off.psd.children, "선화")?.children, "내부선");
    expect(innerOff?.imageData?.data[3]).toBe(120);
    expect(child(child(on.psd.children, "선화")?.children, "내부선")).toBeUndefined();
    expect(child(hair?.children, "머리 선")?.imageData?.data[3]).toBe(120);
    expect(child(child(on.psd.children, "선화")?.children, "외곽선")?.imageData?.data[7]).toBe(80);
    for (let pixel = 0; pixel < 3; pixel += 1) {
      const before = composite(off.psd.children ?? [], pixel); const after = composite(on.psd.children ?? [], pixel);
      for (let c = 0; c < 4; c += 1) expect(Math.abs(after[c] - before[c])).toBeLessThanOrEqual(c === 3 ? 1 / 255 : 1);
    }
    const lines = child(on.psd.children, "선화");
    if (!hair || !lines) throw new Error("머리카락 그룹 또는 선화 그룹 없음");
    // 선을 모두 끄면(선화 그룹과 머리카락 그룹의 머리 선) 색만 남고, 그 색은 원래 모습과 같다.
    lines.hidden = true;
    const hairLine = child(hair.children, "머리 선");
    if (!hairLine) throw new Error("머리 선 없음");
    hairLine.hidden = true;
    for (let pixel = 0; pixel < 3; pixel += 1) {
      const colours = composite(on.psd.children ?? [], pixel);
      for (let c = 0; c < 3; c += 1) expect(Math.abs(colours[c] - appearance[pixel][c])).toBeLessThanOrEqual(1);
      expect(colours[3] * 255).toBeCloseTo(appearance[pixel][3]);
    }
    hair.hidden = true;
    expect(composite(on.psd.children ?? [], 0)[3]).toBe(0); expect(composite(on.psd.children ?? [], 1)[3]).toBe(0);
    const body = composite(on.psd.children ?? [], 2);
    expect(body[3] * 255).toBeCloseTo(180);
    for (let c = 0; c < 3; c += 1) expect(Math.abs(body[c] - appearance[2][c])).toBeLessThanOrEqual(1);
  });

  it("반투명 머리 가장자리의 내부선은 선화에 남아, 머리카락 그룹을 나눠도 합성이 같다", async () => {
    // 픽셀 1(머리, f=96)에도 빈 이웃이 없는 내부선이 있다(머리 조각 사이의 좁은 틈 같은 곳).
    const passes = fixture().passes.flatMap((entry) => entry.id === "line-outer" ? []
      : entry.id === "line-inner" ? [pass("line-inner", [[0, 0, 0, 120], [10, 10, 10, 90], [0, 0, 0, 0]])]
        : entry.id === "line-hair" ? [pass("line-hair", [[0, 0, 0, 120], [10, 10, 10, 90], [0, 0, 0, 0]])] : [entry]);
    const off = await roundtrip(passes, false); const on = await roundtrip(passes, true);
    const hairLine = child(child(child(on.psd.children, "캐릭터")?.children, "머리카락")?.children, "머리 선");
    // 완전히 덮인 픽셀 0 의 선만 머리 선으로 옮긴다. 머리 그룹의 실루엣 마스크가 선을 한 번 더 깎지 않게 한다.
    expect(hairLine?.imageData?.data[3]).toBe(120);
    expect(hairLine?.imageData?.data[7]).toBe(0);
    const inner = child(child(on.psd.children, "선화")?.children, "내부선");
    expect([inner?.imageData?.data[3], inner?.imageData?.data[7]]).toEqual([0, 90]);
    for (let pixel = 0; pixel < 3; pixel += 1) {
      const before = composite(off.psd.children ?? [], pixel); const after = composite(on.psd.children ?? [], pixel);
      for (let c = 0; c < 4; c += 1) expect(Math.abs(after[c] - before[c])).toBeLessThanOrEqual(c === 3 ? 1 / 255 : 1);
    }
  });

  it("다른 부위가 머리카락 위에 그린 선(턱선 등)은 머리 선으로 옮기지 않고 선화에 남긴다", async () => {
    // 픽셀 0 의 안쪽 선은 머리카락 위에 있지만 머리카락 자신의 외곽선이 그린 것이 아니다.
    const passes = fixture().passes.map((entry) => entry.id === "line-hair"
      ? pass("line-hair", [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]) : entry);
    const { psd, receipt } = await roundtrip(passes, true);
    expect(receipt.layerNames).not.toContain("머리 선");
    expect(child(child(psd.children, "선화")?.children, "내부선")?.imageData?.data[3]).toBe(120);
    // 머리카락 자신의 외곽선 패스가 없으면(툰 외곽선 없음 · 분리 안 함) 아무 선도 옮기지 않는다.
    const unrouted = await roundtrip(fixture().passes.filter((entry) => entry.id !== "line-hair"), true);
    expect(unrouted.receipt.layerNames).not.toContain("머리 선");
  });

  it("실제 PSD clipping은 머리 음영·선을 머리 밑색 밖의 본체로 번지지 않게 한다", async () => {
    const { passes } = fixture(); const { psd } = await roundtrip(passes, true);
    const hair = child(child(psd.children, "캐릭터")?.children, "머리카락");
    if (!hair?.children) throw new Error("머리카락 그룹 없음");
    const before = composite(psd.children ?? [], 2);
    for (const layer of hair.children.filter((layer) => layer.clipping)) {
      layer.hidden = false;
      layer.imageData?.data.set([255, 0, 0, 255], 8);
    }
    expect(composite(psd.children ?? [], 2)).toEqual(before);
  });

  it("유효한 밑색·음영·선이 없으면 마스크를 색으로 대체하지 않고 없는 패스와 사유를 기록한다", async () => {
    const { passes } = fixture();
    const missingFlat = await roundtrip(passes.filter((entry) => entry.id !== "flat"), true);
    expect(missingFlat.receipt.layerNames).not.toContain("머리카락");
    expect(missingFlat.receipt.skipped).toContainEqual(expect.objectContaining({ pass: "mask-hair", reason: expect.stringContaining("밑색") }));
    const baseOnly = await roundtrip(passes.filter((entry) => entry.id !== "shadow" && entry.id !== "line-inner"), true);
    expect(baseOnly.receipt.layerNames).toContain("머리 밑색"); expect(baseOnly.receipt.layerNames).not.toContain("머리 음영");
    expect(baseOnly.receipt.layerNames).not.toContain("머리 선");
    expect(baseOnly.receipt.skipped).toContainEqual(expect.objectContaining({ pass: "shadow", reason: expect.stringContaining("패스가 없어") }));
    const preflight = createCharacterExportPreflight({ format: "psd", width: 1024, height: 1024, transparent: true, profile: {}, createHairLayer: true });
    expect(preflight.hairGroupLayers).toEqual([]);
    expect(preflight.warnings).toContainEqual(expect.objectContaining({ code: "hair-split-conditional", message: expect.stringContaining("생략") }));
    const canonical = createCharacterExportPreflight({ format: "psd", width: 1024, height: 1024, transparent: true, profile: { status: "ready" }, canonical: true, createHairLayer: true });
    expect(canonical.hairGroupLayers.map((layer) => layer.psdLayerName)).toEqual(["머리 선", "머리 음영", "머리 밑색"]);
    expect(canonical.warnings).toContainEqual(expect.objectContaining({ code: "hair-split-conditional", message: expect.stringContaining("툰 외곽선이 그린 안쪽 선만") }));
  });
});

describe("PSD 부위 분할 — 반올림 잔차 · 머리카락이 비운 부위 · 머리 경계의 선", () => {
  const solid = (alpha: number): Pixel => [200, 150, 120, alpha];
  const flatGroup = (psd: { children?: Layer[] }) => child(child(psd.children, "캐릭터")?.children, "밑색");

  it("부위 마스크가 픽셀을 나눠 가지면(부동소수 · 8비트 반올림 잔차 포함) 미분류 영역을 만들지 않는다", async () => {
    const flat = [solid(255), solid(255), solid(255)];
    // 픽셀 0: 눈 178 + 얼굴 77 = 255(정확히 나눔), 픽셀 1: 127 + 127 = 254(반올림), 픽셀 2: 얼굴 100 만(진짜 빈틈).
    const passes = [pass("beauty", flat), pass("flat", flat),
      pass("mask-eyes", [[255, 255, 255, 178], [255, 255, 255, 127], [255, 255, 255, 0]]),
      pass("mask-face", [[255, 255, 255, 77], [255, 255, 255, 127], [255, 255, 255, 100]])];
    const gap = await roundtrip(passes, false);
    const remainder = child(flatGroup(gap.psd)?.children, "미분류 영역")?.imageData?.data;
    expect([remainder?.[3], remainder?.[7], remainder?.[11]]).toEqual([0, 0, 255]);
    const exact = await roundtrip(passes.map((entry) => entry.id === "mask-face"
      ? pass("mask-face", [[255, 255, 255, 77], [255, 255, 255, 127], [255, 255, 255, 255]]) : entry), false);
    expect(exact.receipt.layerNames).not.toContain("미분류 영역");
    expect(exact.receipt.skipped.map((entry) => entry.pass)).not.toContain("flat");
    // 잔차는 몫이 있는 가장 아래 부위가 덮어, 밑색이 불투명하게 합성된다.
    for (let pixel = 0; pixel < 3; pixel += 1) expect(composite(exact.psd.children ?? [], pixel)[3]).toBeCloseTo(1);
  });

  it("머리카락 경계에만 있던 부위(뒤에서 비친 얼굴)는 머리카락 그룹으로 들어가고 빈 레이어를 남기지 않는다", async () => {
    const flat = [solid(255), solid(255), solid(255)];
    const passes = [pass("beauty", flat), pass("flat", flat),
      pass("mask-face", [[255, 255, 255, 64], [255, 255, 255, 0], [255, 255, 255, 0]]),
      pass("mask-hair", [[255, 255, 255, 191], [255, 255, 255, 255], [255, 255, 255, 0]]),
      pass("mask-skin", [[255, 255, 255, 0], [255, 255, 255, 0], [255, 255, 255, 255]])];
    const split = await roundtrip(passes, true);
    expect(split.receipt.layerNames).not.toContain("얼굴");
    expect(split.receipt.skipped).toContainEqual(expect.objectContaining({ pass: "mask-face",
      reason: expect.stringContaining("머리카락 경계") }));
    expect(child(flatGroup(split.psd)?.children, "피부")?.imageData?.data[11]).toBe(255);
    const whole = await roundtrip(passes, false);
    expect(child(flatGroup(whole.psd)?.children, "얼굴")?.imageData?.data[3]).toBe(64);
  });

  it("머리카락 외곽선이 경계 너머 다른 부위 위로 지나가면 그 획은 통째로 선화에 남는다", async () => {
    const flat = [solid(255), solid(255), solid(255)];
    // 픽셀 0: 머리카락이 다 덮은 곳의 머리 가닥 선. 픽셀 1: 머리카락 가장자리(머리 64 · 얼굴 191)를 지나는 머리카락
    // 외곽선. 픽셀 2: 같은 외곽선이 얼굴 위에 걸친 곳.
    const passes = [pass("beauty", flat), pass("flat", flat),
      pass("line-inner", [[0, 0, 0, 120], [0, 0, 0, 191], [0, 0, 0, 255]]),
      pass("line-hair", [[0, 0, 0, 120], [0, 0, 0, 191], [0, 0, 0, 255]]),
      pass("mask-face", [[255, 255, 255, 0], [255, 255, 255, 191], [255, 255, 255, 255]]),
      pass("mask-hair", [[255, 255, 255, 255], [255, 255, 255, 64], [255, 255, 255, 0]])];
    const { psd } = await roundtrip(passes, true);
    const hairLine = child(child(child(psd.children, "캐릭터")?.children, "머리카락")?.children, "머리 선")?.imageData?.data;
    expect([hairLine?.[3], hairLine?.[7], hairLine?.[11]]).toEqual([120, 0, 0]);
    const inner = child(child(psd.children, "선화")?.children, "내부선")?.imageData?.data;
    expect([inner?.[3], inner?.[7], inner?.[11]]).toEqual([0, 191, 255]);
  });

  it("머리카락 그룹 분리를 끄면 export 예상에서 머리 선 패스를 빼고 작업 메모리도 그만큼 줄인다", () => {
    const input = { format: "psd" as const, width: 1024, height: 1400, transparent: true, profile: { status: "ready" as const }, canonical: true };
    const on = createCharacterExportPreflight({ ...input, createHairLayer: true });
    const off = createCharacterExportPreflight({ ...input, createHairLayer: false });
    expect(on.passes.find((entry) => entry.pass === "line-hair")?.status).toBe("conditional");
    expect(off.passes.find((entry) => entry.pass === "line-hair")).toEqual(expect.objectContaining({ status: "skipped",
      reason: expect.stringContaining("머리카락 그룹 분리를 끄면") }));
    expect(off.strategy).toBe("direct-main-thread");
    expect(on.strategy).toBe("tile-worker");
  });
});
