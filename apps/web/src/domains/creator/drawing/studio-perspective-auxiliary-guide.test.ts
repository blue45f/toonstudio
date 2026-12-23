import { describe, expect, it } from "vitest";

import { perspectiveAuxiliaryFrame } from "./studio-perspective-auxiliary-guide";
import {
  buildPerspectiveGridSegments,
  normalizePerspectiveGuide,
  projectPointToLine,
  type GuideLine,
  type PerspectiveGuide,
} from "./studio-perspective-guide";
import { buildPerspectiveDisplaySegments, buildPerspectiveGuideSegments } from "./studio-perspective-guide-authoring";
import { createPerspectivePenSnapSession, snapPerspectivePenPoint } from "./studio-perspective-pen-snap";

const canvas = { width: 500, height: 500 };
const guide: PerspectiveGuide = {
  kind: "two-point", horizonAngle: 0,
  left: { x: 100, y: 250 }, right: { x: 400, y: 250 },
};
const auxiliary = (segments: GuideLine[]): GuideLine[] => segments.filter((line) => line.family === "auxiliary");

describe("보조 가이드의 표시·저장·펜 좌표", () => {
  it.each(["concentric", "radial"] as const)("%s는 모든 표시 경로에서 한 번만 그려진다", (auxiliaryKind) => {
    const embedded = { ...guide, auxiliaryKind };
    const expected = auxiliary(buildPerspectiveGridSegments({ guide: embedded, canvas }));
    expect(expected.length).toBeGreaterThan(0);
    expect(auxiliary(buildPerspectiveGuideSegments({ guide, canvas, options: { auxiliaryKind } }))).toEqual(expected);
    expect(auxiliary(buildPerspectiveGuideSegments({ guide: embedded, canvas }))).toEqual(expected);
    expect(auxiliary(buildPerspectiveGuideSegments({ guide: embedded, canvas, options: { auxiliaryKind } }))).toEqual(expected);
    for (const displayMode of ["linear", "fisheye"] as const) {
      expect(auxiliary(buildPerspectiveDisplaySegments({ guide: embedded, canvas, displayMode }))).toEqual(expected);
      expect(auxiliary(buildPerspectiveGuideSegments({ guide: embedded, canvas, options: { displayMode, auxiliaryKind } }))).toEqual(expected);
    }
  });

  it("동심원 펜은 패널에서 보이는 원호에 붙는다", () => {
    const state = { enabled: true, guide, auxiliaryKind: "concentric" as const, canvas };
    const session = createPerspectivePenSnapSession(state, { x: 340, y: 250 });
    const result = snapPerspectivePenPoint(session, { x: 340, y: 250 });
    const lines = auxiliary(buildPerspectiveGuideSegments({ guide, canvas, options: state }));
    expect(result.point).toEqual({ x: 370, y: 250 });
    expect(Math.min(...lines.map((line) => projectPointToLine(result.point, line).distance))).toBeLessThan(1e-8);
  });

  it("명시한 보조 중심도 표시와 펜이 함께 사용한다", () => {
    const state = { enabled: true, guide, auxiliaryKind: "concentric" as const, auxiliaryCenter: { x: 200, y: 250 }, canvas };
    const result = snapPerspectivePenPoint(createPerspectivePenSnapSession(state, { x: 340, y: 250 }), { x: 340, y: 250 });
    const lines = auxiliary(buildPerspectiveGuideSegments({ guide, canvas, options: state }));
    expect(result.point).toEqual({ x: 360, y: 250 });
    expect(Math.min(...lines.map((line) => projectPointToLine(result.point, line).distance))).toBeLessThan(1e-8);
  });

  it("없음은 저장된 보조 종류보다 우선하며 직선 스냅을 유지한다", () => {
    const embedded = { ...guide, auxiliaryKind: "concentric" as const };
    expect(auxiliary(buildPerspectiveGuideSegments({ guide: embedded, canvas, options: { auxiliaryKind: "none" } }))).toEqual([]);
    const session = createPerspectivePenSnapSession({ enabled: true, guide: embedded, auxiliaryKind: "none" }, { x: 300, y: 300 });
    expect(session?.arcCenter).toBeUndefined();
    expect(snapPerspectivePenPoint(session, { x: 320, y: 290 }).family).not.toBe("auxiliary");
  });

  it("캔버스 밖 소실점의 보이지 않는 링으로 펜을 보내지 않는다", () => {
    const outside: PerspectiveGuide = {
      kind: "one-point", horizonAngle: 0, left: { x: -500, y: -500 }, auxiliaryKind: "concentric",
    };
    const point = { x: 251, y: 251 };
    const config = { enabled: true, guide: outside, canvas };
    expect(auxiliary(buildPerspectiveGuideSegments({ guide: outside, canvas }))).toEqual([]);
    const snapped = snapPerspectivePenPoint(createPerspectivePenSnapSession(config, point), point);
    expect(snapped.point).toEqual(point);
    expect(snapped.snapped).toBe(false);
  });

  it.each(["one-point", "two-point", "three-point"] as const)("%s 정규화와 JSON 왕복에서 보조 종류를 유지한다", (kind) => {
    for (const auxiliaryKind of ["none", "concentric", "radial"] as const) {
      const original = { ...guide, kind, vertical: { x: 250, y: -300 }, auxiliaryKind };
      const normalized = normalizePerspectiveGuide(JSON.parse(JSON.stringify(original)) as PerspectiveGuide);
      expect(normalized?.auxiliaryKind).toBe(auxiliaryKind);
      expect(normalizePerspectiveGuide(normalized!)).toEqual(normalized);
    }
    expect(normalizePerspectiveGuide({ ...guide, kind })).not.toHaveProperty("auxiliaryKind");
  });

  it.each([
    { ...guide, left: { x: Number.NaN, y: 250 } },
    { ...guide, left: { x: Number.POSITIVE_INFINITY, y: 250 } },
    { ...guide, left: { x: -Number.MAX_VALUE, y: 0 }, right: { x: Number.MAX_VALUE, y: 0 } },
  ])("유효하지 않은 좌표는 보조 스냅에 전달하지 않는다", (invalid) => {
    expect(perspectiveAuxiliaryFrame({ ...invalid, auxiliaryKind: "concentric" })).toBeNull();
  });
});
