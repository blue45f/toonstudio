import { describe, expect, it } from "vitest";

import { styledBubblePathData, styledBubblePolygonPathData } from "../lettering/studio-bubble-outline-style";
import { bubblePathData, burstStarPathData, heartBubblePathData, thoughtTailDots } from "../lettering/studio-bubble-path";
import { exportPageToSvg } from "./studio-svg-export";

import type { SvgExportEl } from "./studio-svg-export";

type Bubble = Extract<SvgExportEl, { type: "bubble" }>;

const bubble = (over: Partial<Bubble> = {}): Bubble => ({
  id: "say", type: "bubble", variant: "speech", text: "", x: 40, y: 60, width: 200, height: 120, fill: "#ffffff", textFill: "#111111", rotation: 0, ...over,
});
const svgOf = (over: Partial<Bubble> = {}): string => exportPageToSvg({ width: 720, height: 480, bg: "#ffffff", elements: [bubble(over)] }).svg;
const count = (svg: string, what: RegExp): number => svg.match(what)?.length ?? 0;
const tail = { direction: "bottom", ratio: 0.35, length: 30, base: 28.8, side: "center" } as const;

describe("SVG로 내보낸 말풍선의 모양", () => {
  it("고른 그라데이션으로 칠한다", () => {
    const svg = svgOf({ gradient: { type: "linear", angleDeg: 90, stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "#ffcc00" }] } });
    const id = /<linearGradient id="([^"]+)" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="200" y2="60">/u.exec(svg)?.[1];
    expect(id).toBeDefined();
    expect(svg).toContain(`<path d="${bubblePathData(200, 120, 18, tail)}" fill="url(#${id})"`);
    expect(svg).toContain('stop-color="#ffcc00"');
  });

  it("직접 만든 윤곽도 속성 패널의 그라데이션과 점선을 유지한다", () => {
    const svg = svgOf({
      customShapePoints: [0, 0, 200, 0, 180, 120, 0, 120],
      gradient: { type: "linear", angleDeg: 90, stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "#ffcc00" }] },
      strokeStyle: { dash: "dash", lineCap: "round", arrowStart: "none", arrowEnd: "none" },
      strokeWidth: 4,
    });
    expect(svg).toMatch(/<path [^>]*fill="url\(#\w+\)"[^>]*stroke-dasharray="12 8"/u);
    expect(svg).toContain('stop-color="#ffcc00"');
  });

  it("고른 점선으로 테두리를 그리고, 점선을 쓰지 않는 모양은 그대로 둔다", () => {
    const strokeStyle = { dash: "dash", lineCap: "round", arrowStart: "none", arrowEnd: "none" } as const;
    const dashed = /stroke-dasharray="([^"]+)"/u;
    expect(dashed.exec(svgOf({ strokeStyle, strokeWidth: 4 }))?.[1]?.split(" ").map(Number)).toEqual([12, 8]);
    expect(dashed.exec(svgOf({ variant: "whisper", strokeStyle, strokeWidth: 4 }))?.[1]).toBe(dashed.exec(svgOf({ strokeStyle, strokeWidth: 4 }))?.[1]);
    expect(svgOf({ variant: "angry", strokeStyle })).not.toMatch(dashed);
  });

  it("손그림 외곽선은 캔버스와 같은 흔들림으로 그린다", () => {
    expect(svgOf({ outlineStyle: "rough" })).toContain(styledBubblePathData(bubblePathData(200, 120, 18, tail), "rough", "say", 2.5));
    expect(svgOf({ outlineStyle: "wobbly", variant: "heart" })).toContain(styledBubblePathData(heartBubblePathData(200, 120), "wobbly", "say", 2.5));
    const points = [0, 0, 200, 0, 180, 120, 0, 120];
    expect(svgOf({ outlineStyle: "rough", customShapePoints: points })).toContain(styledBubblePolygonPathData(points, "rough", "say", 2.5));
  });

  it("외침의 뾰족한 끝을 고른 수만큼 그린다", () => {
    expect(svgOf({ variant: "shout", starPoints: 9 })).toContain(burstStarPathData(200, 120, 9, 36, 68));
    expect(svgOf({ variant: "angry", starPoints: 30, starAmplitude: 0.5 })).toContain(burstStarPathData(200, 120, 30, 32, 64));
  });

  it("생각 말풍선의 꼬리를 옮겨 둔 자리에 그린다", () => {
    const svg = svgOf({ variant: "thought", tailXRatio: 0.7, tailHeight: 60 });
    const dots = thoughtTailDots({ width: 200, height: 120, direction: "bottom", mirror: "left", ratio: 0.7, length: 60 });
    const drawn = [...svg.matchAll(/<ellipse cx="([^"]+)" cy="([^"]+)" rx="([^"]+)" ry="([^"]+)"/gu)].map((match) => match.slice(1).map(Number));
    expect(drawn).toHaveLength(3);
    dots.forEach(({ x, y, rx, ry }, index) => [x, y, rx, ry].forEach((value, at) => expect(drawn[index]![at]).toBeCloseTo(value, 1)));
  });

  it("소심한 말풍선과 시스템 창의 테두리 색과 번지는 빛도 캔버스와 같다", () => {
    const scared = svgOf({ variant: "scared" }), system = svgOf({ variant: "system" });
    expect(scared).toMatch(/<g filter="url\(#\w+\)"><g transform="translate\(40 60\)"><path [^>]*stroke="#2563eb" stroke-width="2"/u);
    expect(scared).toContain('<feGaussianBlur in="SourceAlpha" stdDeviation="3"/><feOffset dx="0" dy="0" result="cast"/><feFlood flood-color="#2563eb" flood-opacity="0.16"/>');
    expect(count(system, /<rect [^>]*stroke="#(?:0ea5e9|38bdf8)"/gu)).toBe(2);
    expect(system).toContain('<feGaussianBlur in="SourceAlpha" stdDeviation="4"/><feOffset dx="0" dy="0" result="cast"/><feFlood flood-color="#0ea5e9" flood-opacity="0.4"/>');
    expect(count(system, /<feFlood /gu)).toBe(1);
  });
});
