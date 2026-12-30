/**
 * 질감을 고른 브러시가 실제로 그려지는지 보는 시험.
 *
 * 등록한 질감 파일은 하나도 없다. 예전에는 이 상태에서 획이 통째로 거절됐고, 등록하더라도 도장 256개를 넘으면 다시
 * 거절됐다. 그리는 중·떼고 난 뒤·공동 작업이 같은 이름표(`grain.tile`)만 보고 같은 자국을 내야 한다. SVG는
 * `export/studio-svg-export-textured-stroke.pixel.test.ts`에서 그려 본다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioCatalogStroke, studioCommittedMarks } from "../__fixtures__/studio-catalog-stroke.test-support";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { studioCrdtStrokeToDrawElement, studioDrawElementToCrdtStroke } from "../live/studio-crdt-page-bridge";
import { attachedRenderer } from "../live/studio-live-dynamic-brush-overlay.fixture";
import { calculateStudioCrc32 } from "../wasm64/core-runtime/studio-crc32";

import { encodeStudioBrushGrainPicture } from "./studio-brush-grain-tile-fit";
import type { StudioBrushGrainTile } from "./studio-brush-grain-tile";
import { resetStudioBrushR8GrainRegistry, studioBrushR8GrainRegistryStats } from "./studio-brush-r8-grain-runtime";
import { clearStudioBrushTextureStampCache, rasterizeStudioBrushTextureMaskRgba } from "./studio-brush-textured-stamp";

import type { StudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import type { DrawEl } from "../studio-element-model";

const WEAVE: StudioBrushGrainTile = { kind: "builtin", id: "pattern:canvas-weave" };

/** 재질 길이 서로 다른 카탈로그 브러시: 띠로 칠하는 건식, 커널 촉, 부드러운 촉, 그림 촉. */
const BRUSHES = ["chalk", "charcoal", "airbrush", "crayon"] as const;

/** 줄마다 400점씩 이어지는 획. */
function stroke(brush: string, sampleCount: number, grain: StudioBrushDynamicsSettings["grain"] = {}): Promise<DrawEl> {
  const points = Array.from({ length: sampleCount }, (_, index) => [40 + (index % 400) * 2, 60 + Math.floor(index / 400) * 30]).flat();
  return studioCatalogStroke(brush, { points, grain: { amount: 0.6, tile: WEAVE, ...grain } });
}

/** 도장 그림의 알파만 뽑은 지문. */
function stampPrint(rgba: Uint8ClampedArray): number {
  return calculateStudioCrc32(Uint8Array.from({ length: rgba.length / 4 }, (_, index) => rgba[index * 4 + 3]!));
}

/** 화면에 찍히는 도장 그림을 찍히는 순서대로 모은다. */
function recordStamps(): number[] {
  const prints: number[] = [];
  const Surface = globalThis.OffscreenCanvas;
  vi.stubGlobal("OffscreenCanvas", class {
    constructor(width: number, height: number) {
      const canvas = new Surface(width, height), context = canvas.getContext("2d")!;
      const put = context.putImageData.bind(context);
      context.putImageData = (image: ImageData) => {
        prints.push(stampPrint(image.data));
        put(image, 0, 0);
      };
      return canvas;
    }
  });
  return prints;
}

beforeEach(() => resetStudioBrushR8GrainRegistry());
afterEach(() => {
  clearStudioBrushTextureStampCache();
  resetStudioBrushR8GrainRegistry();
  vi.unstubAllGlobals();
});

describe.each(BRUSHES)("질감을 고른 %s", (brush) => {
  it("떼고 난 뒤에 도장마다 질감이 든 자국 하나를 낸다", async () => {
    const marks = studioCommittedMarks(await stroke(brush, 40));
    expect(marks.length).toBeGreaterThan(5);
    expect(marks.every((mark) => mark.texture?.kind === "alpha-map" && mark.texture.alphaMap.deferred === true)).toBe(true);
    // 질감이 정말로 자국을 바꾼다.
    const plain = studioCommittedMarks(await stroke(brush, 40, { amount: 0 }));
    expect(marks[2]!.texture!.alphaMap.alphas).not.toEqual(plain[2]?.texture?.alphaMap.alphas);
    // 파일 등록소는 건드리지 않는다.
    expect(studioBrushR8GrainRegistryStats()).toMatchObject({ entries: 0, misses: 0 });
  });

  it("그리는 중에도 긴 획이 끊기지 않고, 떼고 난 뒤와 같은 도장을 찍는다", async () => {
    const sampleCount = 900;
    const whole = await stroke(brush, sampleCount);
    const prefix = (count: number): DrawEl => ({
      ...whole, points: whole.points.slice(0, count * 2), pressures: whole.pressures!.slice(0, count),
      tangentialPressures: whole.tangentialPressures!.slice(0, count), speeds: whole.speeds!.slice(0, count),
      tiltXs: whole.tiltXs!.slice(0, count), tiltYs: whole.tiltYs!.slice(0, count), twists: whole.twists!.slice(0, count),
    });
    const { renderer } = attachedRenderer(), stamps = recordStamps();
    expect(renderer.begin(prefix(1))).toMatchObject({ status: "started" });
    let marks = 0;
    for (let count = 60; count <= sampleCount; count += 60) {
      const result = renderer.appendFrom(prefix(count));
      expect(["appended", "noop"], JSON.stringify(result)).toContain(result.status);
      marks += "appendedMarks" in result ? result.appendedMarks : 0;
    }
    const committed = studioCommittedMarks(whole);
    expect(marks).toBeGreaterThan(256);
    expect(marks).toBe(committed.length);
    const prints = committed.map((mark) => stampPrint(rasterizeStudioBrushTextureMaskRgba(mark.texture!.alphaMap)!));
    expect(new Set(prints).size).toBeGreaterThan(256);
    // 처음 눌렀을 때 찍은 도장은 방향이 정해지면 다시 찍는다. 그 뒤로는 하나씩 같은 순서다.
    expect(stamps.slice(-prints.length)).toEqual(prints);
  });
});

describe("질감을 고른 브러시의 공동 작업", () => {
  it("파일 참조 없이 건너가고, 받은 쪽이 같은 자국을 그린다", async () => {
    const picture = encodeStudioBrushGrainPicture(96, 96, Uint8Array.from({ length: 96 * 96 }, (_, index) => (index * 37) % 256));
    for (const tile of [WEAVE, picture]) {
      const element = await stroke("chalk", 12, { tile });
      const author = new StudioCrdtDocument();
      author.addStroke(studioDrawElementToCrdtStroke("page", element));
      const peer = new StudioCrdtDocument(author.encodeStateAsUpdate());
      const received = peer.getStroke(element.id);
      if (!received) throw new Error("획이 다른 참가자에게 가지 않았다");
      const grain = received.payload.brushDynamics?.grain as Record<string, unknown>;
      expect(grain).not.toHaveProperty("source");
      expect(grain.tile).toEqual(tile);
      const revisions = (candidate: DrawEl) => studioCommittedMarks(candidate).map((mark) => mark.texture!.alphaMap.revision);
      expect(new Set(revisions(element)).size).toBeGreaterThan(5);
      expect(revisions(studioCrdtStrokeToDrawElement(received) as DrawEl)).toEqual(revisions(element));
      peer.destroy();
      author.destroy();
    }
  });
});
