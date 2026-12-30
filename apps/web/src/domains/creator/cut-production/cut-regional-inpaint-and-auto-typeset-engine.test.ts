import { describe, expect, it } from "vitest";

import {
  AUTO_TYPESET_LANG_LABELS, AUTO_TYPESET_LANGS, buildRegionalPromptMaskPlan,
  inpaintMaskedRegionLocal, localizeAndSmartTypesetEpisode, outpaintExpandCutCanvas,
} from "./cut-regional-inpaint-and-auto-typeset-engine";
import { createCutRgbaBuffer, CUT_MAX_DIMENSION_PX } from "./cut-production-types";

import type { El } from "../studio-element-model";

function makeBubble(overrides: Partial<Extract<El, { type: "bubble" }>> & { readonly id: string; readonly text: string }): Extract<El, { type: "bubble" }> {
  return {
    type: "bubble", variant: "speech", x: 30, y: 40, width: 140, height: 92,
    fill: "#ffffff", textFill: "#111111", rotation: 0, fontSize: 22, ...overrides,
  };
}

describe("cut-regional-inpaint-and-auto-typeset-engine", () => {
  it("영역별 페더링 알파 마스크, 좌표 보정, 겹침 쌍 및 구조화 지시문을 결정적으로 생성한다", () => {
    const plan = buildRegionalPromptMaskPlan({
      width: 64, height: 64, globalPromptKo: "비 오는 밤 네온 골목길",
      slots: [
        { id: "hero", role: "character", x0: -0.1, y0: 0.2, x1: 0.6, y1: 0.9, promptKo: "우산을 든 주인공", characterSlotId: "char-1" },
        { id: "prop", role: "prop", x0: 0.5, y0: 0.4, x1: 1.2, y1: 0.8, promptKo: "붉은 표지판" },
        { id: "bg", role: "background", x0: 0.65, y0: 0.0, x1: 1.0, y1: 0.35, promptKo: "젖은 간판과 전선" },
        { id: "pin", role: "effect", x0: 0.9, y0: 0.9, x1: 0.9, y1: 0.9, promptKo: "빗방울 반사" },
      ],
    });

    expect(plan.regions).toHaveLength(4);
    expect(plan.regions[0]!.slot.x0).toBe(0);
    expect(plan.regions[1]!.slot.x1).toBe(1);
    expect(plan.regions[3]!.slot.x1).toBeGreaterThan(plan.regions[3]!.slot.x0);
    expect(plan.regions[3]!.slot.y1).toBeGreaterThan(plan.regions[3]!.slot.y0);
    expect(plan.regions[0]!.areaRatio).toBeCloseTo(0.42, 3);
    expect(plan.overlapPairs).toEqual([["hero", "prop"]]);

    const heroMask = plan.regions[0]!.maskRgba;
    expect(heroMask.data[(35 * 64 + 19) * 4 + 3]).toBe(255);
    expect(heroMask.data[(13 * 64 + 19) * 4 + 3]).toBeGreaterThan(0);
    expect(heroMask.data[(13 * 64 + 19) * 4 + 3]).toBeLessThan(255);
    expect(heroMask.data[(2 * 64 + 60) * 4 + 3]).toBe(0);
    expect(plan.combinedPromptDirective).toContain("[GLOBAL] 비 오는 밤 네온 골목길");
    expect(plan.combinedPromptDirective).toContain("char=char-1");
    expect(plan.combinedPromptDirective).toContain("hero<->prop");
  });

  it("로컬 인페인팅은 원본을 변이하지 않고 그라데이션 배경 속 대비 글자 블록을 자연스럽게 지운다", () => {
    const src = createCutRgbaBuffer(32, 32);
    for (let y = 0; y < 32; y += 1) {
      for (let x = 0; x < 32; x += 1) {
        const idx = (y * 32 + x) * 4;
        src.data[idx] = 160 + x * 2; src.data[idx + 1] = 175 + y; src.data[idx + 2] = 210; src.data[idx + 3] = 255;
      }
    }
    const mask = createCutRgbaBuffer(32, 32);
    for (let y = 12; y < 20; y += 1) {
      for (let x = 11; x < 21; x += 1) {
        const idx = (y * 32 + x) * 4;
        src.data[idx] = 12; src.data[idx + 1] = 12; src.data[idx + 2] = 16;
        mask.data[idx + 3] = 255;
      }
    }
    // alpha < 128 픽셀은 구멍에서 제외돼야 한다.
    mask.data[(1 * 32 + 1) * 4 + 3] = 127;
    const snapshot = new Uint8ClampedArray(src.data);

    const res = inpaintMaskedRegionLocal(src, mask, 24);
    expect(src.data).toEqual(snapshot);
    expect(res.inpaintedPixelCount).toBe(80);
    expect(res.layer.source.isServerAi).toBe(false);

    const midIdx = (16 * 32 + 16) * 4;
    expect(Math.abs(res.rgba.data[midIdx]! - (160 + 16 * 2))).toBeLessThan(8);
    expect(Math.abs(res.rgba.data[midIdx + 1]! - (175 + 16))).toBeLessThan(8);
    expect(Math.abs(res.rgba.data[midIdx + 2]! - 210)).toBeLessThan(6);
  });

  it("아웃페인트 캔버스 확장은 원본을 보존하고 경계 질감을 합성하며 최대 치수를 강제한다", () => {
    const src = createCutRgbaBuffer(24, 24);
    for (let y = 0; y < 24; y += 1) {
      for (let x = 0; x < 24; x += 1) {
        const idx = (y * 24 + x) * 4;
        src.data[idx] = 140 + x * 3; src.data[idx + 1] = 170 + y * 2; src.data[idx + 2] = 212; src.data[idx + 3] = 255;
      }
    }
    const snapshot = new Uint8ClampedArray(src.data);

    const expanded = outpaintExpandCutCanvas(src, { top: 14, right: 4, bottom: 16, left: -5 });
    expect(src.data).toEqual(snapshot);
    expect(expanded.rgba.width).toBe(28);
    expect(expanded.rgba.height).toBe(54);
    expect(expanded.addedPixelCount).toBe(28 * 54 - 24 * 24);
    expect(expanded.layer.source.isServerAi).toBe(false);
    expect(expanded.rgba.data[(14 * 28 + 0) * 4]).toBe(src.data[0]);

    const borderSamples = new Set<string>();
    for (let y = 0; y < 14; y += 1) {
      const idx = (y * 28 + 10) * 4;
      borderSamples.add(`${expanded.rgba.data[idx]},${expanded.rgba.data[idx + 1]},${expanded.rgba.data[idx + 2]}`);
    }
    expect(borderSamples.size).toBeGreaterThan(3);

    const repeat = outpaintExpandCutCanvas(src, { top: 14, right: 4, bottom: 16, left: -5 });
    expect(repeat.rgba.data).toEqual(expanded.rgba.data);

    expect(() =>
      outpaintExpandCutCanvas(src, { top: CUT_MAX_DIMENSION_PX, right: 0, bottom: 0, left: 0 }),
    ).toThrow(RangeError);
  });

  it("용어집 최장 키 우선 치환과 말풍선 자동 축소·언어별 줄바꿈을 적용하고 숨김·비말풍선을 보존한다", () => {
    expect(AUTO_TYPESET_LANGS).toEqual(["ko", "en", "ja", "zh"]);
    expect(AUTO_TYPESET_LANG_LABELS).toEqual({ ko: "한국어", en: "English", ja: "日本語", zh: "中文" });

    const frame: El = { id: "f1", type: "frame", x: 0, y: 0, width: 500, height: 600 };
    const visibleKo = makeBubble({ id: "b-ko", text: "마탑의 대현자께서 오늘 마탑 광장으로 모든 기사단을 즉시 소집하셨다.", width: 155, height: 96, fontSize: 22 });
    const hiddenBubble = makeBubble({ id: "b-hidden", text: "마탑 비밀 메모", y: 180, fontSize: 20, hidden: true });
    const elements: El[] = [frame, visibleKo, hiddenBubble];

    const koRes = localizeAndSmartTypesetEpisode({
      elements, targetLang: "ko",
      glossary: { 마탑: "아르카나 탑", "마탑의 대현자": "대현자 아르테미스" },
    });
    expect(koRes.report.processedBubbleCount).toBe(1);
    expect(koRes.report.glossaryAppliedCount).toBe(2);
    expect(koRes.report.adjustedFontCount).toBe(1);
    expect(koRes.report.overflowRiskCount).toBe(0);

    const updatedKo = koRes.updatedElements[1]!;
    const flatKo = updatedKo.type === "bubble" ? updatedKo.text.replace(/\n/gu, " ") : "";
    expect(flatKo).toContain("대현자 아르테미스");
    expect(flatKo).toContain("아르카나 탑");
    expect(updatedKo.type === "bubble" ? updatedKo.fontSize : 99).toBeLessThan(22);
    expect(updatedKo.type === "bubble" ? updatedKo.fontSize : 0).toBeGreaterThanOrEqual(10);
    expect(visibleKo.fontSize).toBe(22);
    expect(koRes.updatedElements[0]).toBe(frame);
    expect(koRes.updatedElements[2]).toBe(hiddenBubble);

    const enRes = localizeAndSmartTypesetEpisode({
      elements: [makeBubble({ id: "b-en", text: "The Archmage summoned every royal knight to the tower square.", width: 145, height: 86, fontSize: 18 })],
      targetLang: "en",
      glossary: { Archmage: "Grand Sage" },
    });
    const enBubble = enRes.updatedElements[0]!;
    expect(enBubble.type === "bubble" ? enBubble.text.replace(/\n/gu, " ") : "").toContain("Grand Sage");
    expect(enRes.report.overflowRiskCount).toBe(0);

    const jaRes = localizeAndSmartTypesetEpisode({
      elements: [makeBubble({ id: "b-ja", text: "今夜必ず城塞広場で全員集合しなければならない", width: 130, height: 95, fontSize: 20 })],
      targetLang: "ja",
    });
    expect(jaRes.updatedElements[0]!.type === "bubble" ? jaRes.updatedElements[0]!.text.split("\n").length : 0).toBeGreaterThan(1);
    expect(jaRes.report.overflowRiskCount).toBe(0);

    const overflowRes = localizeAndSmartTypesetEpisode({
      elements: [makeBubble({ id: "b-tiny", text: "끝없이 이어지는 아주 긴 설명 대사가 작은 말풍선 안에 모두 들어가기 어려운 극단 상황 테스트 문장입니다.", width: 70, height: 42, fontSize: 18 })],
      targetLang: "ko",
    });
    expect(overflowRes.report.overflowRiskCount).toBe(1);
    expect(overflowRes.updatedElements[0]!.type === "bubble" ? overflowRes.updatedElements[0]!.fontSize : 0).toBe(10);
  });
});
