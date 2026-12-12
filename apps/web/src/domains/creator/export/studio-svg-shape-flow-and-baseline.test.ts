import { describe, expect, it } from "vitest";

import {
  applyVectorSurgeryCommitPatchToElements,
  listTextFlowShapes,
  textWithShapeFlow,
  readShapeFlowOutline,
} from "../lettering/studio-text-shape-flow";
import {
  beginVectorSurgeryPointerSession,
  commitVectorSurgeryPointerSession,
  updateVectorSurgeryPointerSession,
} from "../vector/studio-vector-surgery-pointer-session";

import { exportPageToSvg } from "./studio-svg-export";

import type { DrawEl, El, TextEl } from "../studio-element-model";

describe("01 SVG 조판·도형 참조 정합성 잠금", () => {
  it("flowShapeId 다각형 내부 줄바꿈을 SVG 내보내기에서 Konva shapeLayout 좌표와 동일하게 직렬화한다", () => {
    const polygon: DrawEl = {
      id: "poly-1",
      type: "draw",
      kind: "polygon",
      points: [100, 100, 260, 260],
      stroke: "#111111",
      strokeWidth: 2,
      shapeParams: { polygonSides: 6, starPoints: 5, starInnerRatio: 0.5, cornerRadius: 0 },
    };
    const text: TextEl = {
      id: "txt-flow",
      type: "text",
      text: "웹툰 다각형 내부에 흐르는 대사 조판이 벡터에서도 그대로 유지됩니다",
      x: 10,
      y: 20,
      width: 400,
      fontSize: 18,
      fill: "#222222",
      rotation: 0,
      flowShapeId: "poly-1",
    };

    const result = exportPageToSvg({
      width: 400,
      height: 400,
      elements: [polygon, text],
    });

    const textMatches = result.svg.match(/<text\b[^>]*>[\s\S]*?<\/text>/gu) ?? [];
    expect(textMatches.length).toBeGreaterThanOrEqual(2);
    // 텍스트 요소의 원래 (10, 20)이 아니라 다각형 바운딩 origin(100, 100) 기준으로 배치된다.
    expect(result.svg).toContain('transform="translate(100 ');
    expect(result.svg).not.toContain('transform="translate(10 20)"');
  });

  it("rangeFormats 혼합 글자 크기 구간과 alignmentBaseline(hanging / central / alphabetic) 및 ideographic 오프셋을 SVG에 반영한다", () => {
    const baseText: Omit<TextEl, "id" | "alignmentBaseline"> = {
      type: "text",
      text: "작은글자큰강조",
      x: 40,
      y: 120,
      width: 300,
      fontSize: 20,
      fill: "#111111",
      rotation: 0,
      dominantBaseline: "ideographic",
      rangeFormats: [{ start: 4, end: 7, fontSize: 36, textColor: "#dc2626" }],
    };

    const hangingSvg = exportPageToSvg({
      width: 400,
      height: 300,
      elements: [{ ...baseText, id: "t-hang", alignmentBaseline: "hanging" }],
    }).svg;
    const alphabeticSvg = exportPageToSvg({
      width: 400,
      height: 300,
      elements: [{ ...baseText, id: "t-alpha", alignmentBaseline: "alphabetic" }],
    }).svg;

    // ideographic dominantBaseline은 글자 크기(20)의 1/5(+4px 아래)로 그룹 y가 124가 된다.
    expect(hangingSvg).toContain('transform="translate(40 124)"');
    expect(alphabeticSvg).toContain('transform="translate(40 124)"');
    // 혼합 크기(20px + 36px)와 색상(#dc2626)이 각각 별도 <text> 런으로 출력된다.
    expect(hangingSvg).toContain('font-size="36"');
    expect(hangingSvg).toContain('fill="#dc2626"');
    // hanging 과 alphabetic 은 작은 글자 런의 y 기준선 위치가 달라야 한다.
    expect(hangingSvg).not.toBe(alphabeticSvg);
  });

  it("경로 밀기(offset)로 freehand 변환된 닫힌 도형에서도 flowShapeId 참조와 SVG 다각형 줄바꿈이 유지된다", () => {
    const rect: DrawEl = {
      id: "rect-flow",
      type: "draw",
      kind: "rect",
      points: [80, 80, 240, 220],
      stroke: "#111111",
      strokeWidth: 2,
    };
    const text: TextEl = {
      id: "txt-offset",
      type: "text",
      text: "경로 밀기 뒤에도 닫힌 윤곽 내부 줄바꿈이 유지돼요",
      x: 0,
      y: 0,
      width: 320,
      fontSize: 18,
      fill: "#111111",
      rotation: 0,
      flowShapeId: "rect-flow",
    };

    let session = beginVectorSurgeryPointerSession(
      [rect],
      { x: 80, y: 150, pointerId: 1 },
      { tool: "offset", hitRadiusPx: 24 },
    );
    session = updateVectorSurgeryPointerSession(session, { x: 60, y: 150, pointerId: 1 });
    const patch = commitVectorSurgeryPointerSession(session, [rect]);
    expect(patch.changed).toBe(true);

    const nextElements = applyVectorSurgeryCommitPatchToElements([rect, text], patch);
    const updatedShape = nextElements.find((el): el is DrawEl => el.type === "draw")!;
    const updatedText = nextElements.find((el): el is TextEl => el.type === "text")!;

    expect(updatedShape.kind).toBe("freehand");
    expect(updatedText.flowShapeId).toBe("rect-flow");
    expect(listTextFlowShapes(nextElements).map((s) => s.id)).toContain("rect-flow");

    const hydrated = textWithShapeFlow(updatedText, nextElements);
    expect(readShapeFlowOutline(hydrated)?.length).toBeGreaterThanOrEqual(8);
  });

  function cutDialogue(kind: "rect" | "freehand", cutY: number, shift = { flowShiftX: 0, flowShiftY: 0 }) {
    const rect: DrawEl = {
      id: "rect-cut",
      type: "draw",
      kind,
      points: kind === "rect" ? [90, 110, 230, 250] : [90, 110, 230, 110, 230, 250, 90, 250, 90, 110],
      stroke: "#111111",
      strokeWidth: 2,
    };
    const text: TextEl = {
      id: "txt-cut",
      type: "text",
      text: "칼로 도형을 잘라도 대사 줄바꿈과 위치가 무너지지 않아요",
      x: 5,
      y: 5,
      width: 500,
      fontSize: 18,
      fill: "#111111",
      rotation: 0,
      flowShapeId: "rect-cut",
      ...shift,
    };

    let session = beginVectorSurgeryPointerSession(
      [rect],
      { x: 60, y: cutY, pointerId: 2 },
      { tool: "knife", hitRadiusPx: 24 },
    );
    session = updateVectorSurgeryPointerSession(session, { x: 260, y: cutY, pointerId: 2 });
    const patch = commitVectorSurgeryPointerSession(session, [rect]);
    expect(patch.changed).toBe(true);
    expect(patch.removedIds).toContain("rect-cut");

    const reconciled: El[] = applyVectorSurgeryCommitPatchToElements([rect, text], patch);
    if (!reconciled.every(el => el.type === "draw" || el.type === "text")) {
      throw new Error("도형 분할 결과에 예상하지 못한 요소가 생겼습니다.");
    }
    const dialogue = reconciled.find(el => el.type === "text");
    if (!dialogue) throw new Error("도형을 자른 뒤 대사가 사라졌습니다.");
    return { dialogue, elements: reconciled, original: text, shapes: listTextFlowShapes(reconciled) };
  }

  it("칼로 반을 자르면 대사가 남은 닫힌 조각에 다시 연결된다", () => {
    const { dialogue: bakedText, elements: reconciled, shapes } = cutDialogue("rect", 180);
    expect(shapes).toHaveLength(2);
    const replacement = reconciled.find((el) => el.id === bakedText.flowShapeId);
    expect(bakedText.flowShapeId).toMatch(/^rect-cut:knife-/);
    expect(replacement?.type).toBe("draw");
    expect(shapes.some((shape) => shape.id === bakedText.flowShapeId)).toBe(true);
    const hydrated = textWithShapeFlow(bakedText, reconciled);
    expect(readShapeFlowOutline(hydrated)?.length).toBeGreaterThanOrEqual(8);
  });

  it("열린 조각만 남으면 분할 전의 줄바꿈과 시작 위치를 보존한다", () => {
    const { dialogue: bakedText, shapes, original } = cutDialogue("freehand", 180);
    expect(shapes).toHaveLength(0);
    expect(bakedText.flowShapeId).toBeUndefined();
    expect(bakedText.x).toBe(90);
    expect(bakedText.y).toBe(110);
    expect(bakedText.text.split("\n").length).toBeGreaterThanOrEqual(2);
    expect(bakedText.text.replaceAll("\n", "")).toBe(original.text);
  });

  it("열린 조각만 남으면 직접 옮긴 글자 위치를 한 번만 반영한다", () => {
    const { dialogue, shapes, original } = cutDialogue("freehand", 180, { flowShiftX: 7, flowShiftY: -4 });
    expect(shapes).toHaveLength(0);
    expect(dialogue.flowShapeId).toBeUndefined();
    expect(dialogue.flowShiftX).toBeUndefined();
    expect(dialogue.flowShiftY).toBeUndefined();
    expect(dialogue).toMatchObject({ x: 97, y: 106 });
    expect(dialogue.text.replaceAll("\n", "")).toBe(original.text);
  });

  it.each([[160, 156], [200, 106]])("y=%i에서 자르면 큰 쪽에 대사를 연결하고 SVG에서도 상대 위치를 보존한다", (cutY, y) => {
    const { dialogue, elements, shapes, original } = cutDialogue("rect", cutY, { flowShiftX: 7, flowShiftY: -4 });
    expect(shapes).toHaveLength(2);
    expect(shapes.map((shape) => shape.id)).toContain(dialogue.flowShapeId);
    expect(dialogue).toEqual({ ...original, flowShapeId: dialogue.flowShapeId });
    const { svg } = exportPageToSvg({ width: 400, height: 400, elements });
    expect(svg).toContain(`transform="translate(97 ${y})"`);
  });
});
