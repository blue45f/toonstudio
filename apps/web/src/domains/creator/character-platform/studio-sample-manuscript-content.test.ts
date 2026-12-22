import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { hasContiguousLayerGroups } from "../layer/layers";
import {
  SAMPLE_EDITOR_HREF,
  SAMPLE_LAYER_GROUP_IDS,
  SAMPLE_MANUSCRIPT_LAYERS,
  SAMPLE_MANUSCRIPT_LICENSE_NOTICE,
  SAMPLE_PAGE_IDS,
  buildSampleManuscriptPages,
} from "../workspace/sample-manuscript-content";

const PUBLIC_DIR = resolve(import.meta.dirname, "../../../../public");

describe("sample manuscript content", () => {
  it("is an original two-page manuscript with a fixed editor href", () => {
    const pages = buildSampleManuscriptPages();
    expect(pages.map((page) => page.id)).toEqual([...SAMPLE_PAGE_IDS]);
    expect(pages.every((page) => page.canvasH === 1200)).toBe(true);
    expect(SAMPLE_EDITOR_HREF).toBe("/studio/p/sample-manuscript-trace/d/sample-manuscript-ep01?workspace=comic");
    // 누가 만들었고 그림을 무엇으로 그렸는지 사실대로 밝힌다.
    expect(SAMPLE_MANUSCRIPT_LICENSE_NOTICE).toContain("ToonStudio가 연습용으로 만든");
    expect(SAMPLE_MANUSCRIPT_LICENSE_NOTICE).toContain("이미지 생성 도구로 그려");
  });

  it("separates every page into the six structural layer groups, back to front", () => {
    for (const page of buildSampleManuscriptPages()) {
      expect(page.groups?.map((group) => group.id)).toEqual([...SAMPLE_LAYER_GROUP_IDS]);
      // 레이어 엔진 계약: 같은 그룹의 요소는 z 순서에서 연속 구간이어야 패널에 한 블록으로 보인다.
      expect(hasContiguousLayerGroups(page.elements)).toBe(true);
      for (const element of page.elements) {
        expect(SAMPLE_LAYER_GROUP_IDS).toContain(element.groupId);
      }
    }
    expect(SAMPLE_MANUSCRIPT_LAYERS.map((layer) => layer.id))
      .toEqual(["frame", "sketch", "color", "tone", "ink", "letter"]);
    for (const layer of SAMPLE_MANUSCRIPT_LAYERS) {
      expect(layer.summaryKo.length).toBeGreaterThan(0);
      expect(layer.lookKo.length).toBeGreaterThan(0);
      expect(layer.missionKo.length).toBeGreaterThan(0);
      expect(layer.summaryEn.length).toBeGreaterThan(0);
      expect(layer.lookEn.length).toBeGreaterThan(0);
      expect(layer.missionEn.length).toBeGreaterThan(0);
    }
  });

  it("carries real tone, ink and balloon structure on every page", () => {
    for (const page of buildSampleManuscriptPages()) {
      const byGroup = (groupId: string) => page.elements.filter((element) => element.groupId === groupId);

      const tones = byGroup("sample-g-tone");
      expect(tones.length).toBeGreaterThanOrEqual(3);
      expect(tones.every((element) => element.type === "draw"
        && element.pattern?.patternId === "dots")).toBe(true);

      const letters = byGroup("sample-g-letter");
      const bubbles = letters.filter((element) => element.type === "bubble");
      expect(bubbles.length).toBeGreaterThanOrEqual(1);
      expect(bubbles.every((element) => element.type === "bubble" && element.text.trim().length > 0)).toBe(true);

      // 밑그림은 완성 선화와 구분되게 연하게 깔린다.
      expect(byGroup("sample-g-sketch").every((element) => (element.opacity ?? 1) < 1)).toBe(true);
      expect(byGroup("sample-g-ink").length).toBeGreaterThanOrEqual(8);
    }
  });

  it("stacks sketch, colour and ink art of the same cut exactly on every panel", () => {
    const cuts = buildSampleManuscriptPages().flatMap((page) => {
      const images = page.elements.filter((element) => element.type === "image");
      const frames = page.elements.filter((element) => element.type === "frame");
      // 남는 그림도, 그림이 빠진 컷도 없다.
      expect(images).toHaveLength(frames.length * 3);
      return frames.map((frame) => {
        const layers = images.filter((image) => image.rotation === 0
          && image.y >= frame.y && image.y + image.height <= frame.y + frame.height);
        expect(layers.map((image) => image.groupId))
          .toEqual(["sample-g-sketch", "sample-g-color", "sample-g-ink"]);
        // 세 겹은 완전히 같은 자리이고, 테두리(굵기의 절반)만 그림 밖으로 보인다.
        const border = (frame.strokeWidth ?? 0) / 2;
        expect(border).toBeGreaterThan(0);
        for (const image of layers) {
          expect([image.x, image.y, image.width, image.height])
            .toEqual([frame.x + border, frame.y + border, frame.width - border * 2, frame.height - border * 2]);
        }
        const cut = layers[0]!.src.replace(/-sketch\.webp$/u, "");
        expect(layers.map((image) => image.src))
          .toEqual([`${cut}-sketch.webp`, `${cut}-colour.webp`, `${cut}-ink.webp`]);
        for (const image of layers) {
          expect(existsSync(resolve(PUBLIC_DIR, image.src.slice(1))), image.src).toBe(true);
        }
        return cut;
      });
    });
    expect(new Set(cuts).size).toBe(3);
  });

  it("keeps balloons, lettering and tone off the faces and hands", () => {
    // 그림에서 잰 얼굴·손 자리(캔버스 좌표).
    const keepClear = [
      [{ x: 280, y: 120, w: 65, h: 75 }, { x: 290, y: 215, w: 110, h: 65 },
        { x: 215, y: 730, w: 150, h: 165 }, { x: 290, y: 900, w: 180, h: 160 }],
      [{ x: 250, y: 520, w: 210, h: 200 }, { x: 310, y: 800, w: 270, h: 160 }],
    ];
    buildSampleManuscriptPages().forEach((page, index) => {
      const covering = page.elements.filter((element) =>
        element.groupId === "sample-g-letter" || element.groupId === "sample-g-tone");
      expect(covering.length).toBeGreaterThan(0);
      for (const element of covering) {
        const box = element.type === "draw"
          ? { x: element.points[0]!, y: element.points[1]!, w: element.points[2]! - element.points[0]!, h: element.points[3]! - element.points[1]! }
          : element.type === "bubble"
            ? { x: element.x, y: element.y, w: element.width, h: element.height }
            : element.type === "text"
              ? { x: element.x, y: element.y, w: element.width, h: element.fontSize * 1.3 }
              : null;
        expect(box, element.id).not.toBeNull();
        for (const area of keepClear[index]!) {
          const overlaps = box!.x < area.x + area.w && area.x < box!.x + box!.w
            && box!.y < area.y + area.h && area.y < box!.y + box!.h;
          expect(overlaps, `${element.id} ↔ ${JSON.stringify(area)}`).toBe(false);
        }
      }
    });
  });

  it("keeps every element inside the 720x1200 page", () => {
    for (const page of buildSampleManuscriptPages()) {
      for (const element of page.elements) {
        if (element.type === "draw") {
          for (let i = 0; i + 1 < element.points.length; i += 2) {
            expect(element.points[i]).toBeGreaterThanOrEqual(0);
            expect(element.points[i]).toBeLessThanOrEqual(720);
            expect(element.points[i + 1]).toBeGreaterThanOrEqual(0);
            expect(element.points[i + 1]).toBeLessThanOrEqual(1200);
          }
        } else {
          expect(element.x).toBeGreaterThanOrEqual(0);
          expect(element.y).toBeGreaterThanOrEqual(0);
          if ("width" in element) {
            expect(element.x + element.width).toBeLessThanOrEqual(720);
          }
          if ("height" in element) {
            expect(element.y + element.height).toBeLessThanOrEqual(1200);
          }
        }
      }
    }
  });
});
