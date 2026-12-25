import { describe, expect, it } from "vitest";

import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import {
  STUDIO_ADVANCED_RULER_MAX_SERIALIZED_BYTES,
  STUDIO_ADVANCED_RULER_NAME_PREFIXES,
  areStudioAdvancedRulerDocumentsEqual,
  copyStudioAdvancedRulerAsJson,
  duplicateStudioAdvancedRuler,
  createDefaultStudioAdvancedRulerDocument,
  createStudioAdvancedRulerOfType,
  mirrorStudioAdvancedRulerDocument,
  normalizeStudioAdvancedRulerDocument,
  parseStudioAdvancedRulerDocument,
  resolveActiveStudioAdvancedRuler,
  studioAdvancedRulerAppliesToGroup,
  type StudioAdvancedRuler,
  type StudioAdvancedRulerDocument,
  type StudioAuthoredConcentricRuler,
  type StudioAuthoredCurveRuler,
  type StudioAuthoredFisheyeRuler,
  type StudioAuthoredParallelRuler,
  type StudioAuthoredRadialRuler,
} from "../workspace/advanced-ruler-document";
import { STUDIO_CONCENTRIC_MIN_RATIO } from "../workspace/advanced-ruler-guide-snap";
import { createDefaultStudioDrawingAssistDocument } from "./studio-drawing-assist-document";

const curve: StudioAuthoredCurveRuler = {
  id: "curve-a",
  type: "curve",
  name: "허리선",
  enabled: true,
  visible: true,
  scope: { kind: "page", groupId: null },
  snapMode: "through-start",
  fixedOffset: 0,
  p0: { x: 10, y: 20 },
  p1: { x: 30, y: 5 },
  p2: { x: 70, y: 5 },
  p3: { x: 90, y: 20 },
};

const fisheye: StudioAuthoredFisheyeRuler = {
  id: "fisheye-a",
  type: "fisheye",
  name: "광각",
  enabled: true,
  visible: true,
  scope: { kind: "group", groupId: "background" },
  guideFamily: "auto",
  centerX: 400,
  centerY: 600,
  radius: 320,
  rotationDeg: 15,
  fovDeg: 180,
  strength: 1,
  outsidePolicy: "clamp",
};

const parallel: StudioAuthoredParallelRuler = {
  id: "parallel-a",
  type: "parallel",
  name: "빗줄기",
  enabled: true,
  visible: true,
  scope: { kind: "page", groupId: null },
  angleDeg: 60,
  originX: 240,
  originY: 480,
  guideSpacing: 96,
};

const concentric: StudioAuthoredConcentricRuler = {
  id: "concentric-a",
  type: "concentric",
  name: "파문",
  enabled: true,
  visible: true,
  scope: { kind: "page", groupId: null },
  centerX: 320,
  centerY: 320,
  guideSpacing: 120,
};

const radial: StudioAuthoredRadialRuler = {
  id: "radial-a",
  type: "radial",
  name: "집중선",
  enabled: true,
  visible: true,
  scope: { kind: "group", groupId: "effects" },
  centerX: 400,
  centerY: 200,
};

function document(): StudioAdvancedRulerDocument {
  return {
    version: 1,
    rulers: [curve, fisheye, parallel, concentric, radial],
    activeSnapRulerId: "fisheye-a",
    selectedRulerId: "curve-a",
  };
}

describe("studio advanced ruler document", () => {
  it("creates a bounded empty document", () => {
    expect(createDefaultStudioAdvancedRulerDocument()).toEqual({
      version: 1,
      rulers: [],
      activeSnapRulerId: null,
      selectedRulerId: null,
    });
  });

  it("strictly round-trips multiple scoped rulers", () => {
    expect(parseStudioAdvancedRulerDocument(document())).toEqual(document());
    expect(resolveActiveStudioAdvancedRuler(document(), "background")).toEqual(fisheye);
    expect(resolveActiveStudioAdvancedRuler(document(), "characters")).toBeNull();
    expect(studioAdvancedRulerAppliesToGroup(curve, "characters")).toBe(true);
    expect(studioAdvancedRulerAppliesToGroup(fisheye, "background")).toBe(true);
  });

  it("rejects unknown keys, duplicate ids and an inactive snap owner", () => {
    expect(parseStudioAdvancedRulerDocument({ ...document(), future: true })).toBeNull();
    expect(parseStudioAdvancedRulerDocument({
      ...document(),
      rulers: [curve, { ...fisheye, id: curve.id }],
    })).toBeNull();
    expect(parseStudioAdvancedRulerDocument({
      ...document(),
      rulers: [curve, { ...fisheye, enabled: false }],
    })).toBeNull();
  });

  it("normalizes malformed values and drops unsafe ids deterministically", () => {
    expect(normalizeStudioAdvancedRulerDocument({
      rulers: [
        { ...curve, name: "", fixedOffset: Infinity },
        { ...curve },
        { ...fisheye, id: "bad\u0000id" },
      ],
      activeSnapRulerId: "missing",
      selectedRulerId: curve.id,
    })).toEqual({
      version: 1,
      rulers: [{ ...curve, name: "곡선자", fixedOffset: 0 }],
      activeSnapRulerId: null,
      selectedRulerId: curve.id,
    });
  });

  it("trims tolerant input to the same serialized budget enforced by the strict boundary", () => {
    const rulers = Array.from({ length: 12 }, (_, index): StudioAuthoredCurveRuler => ({
      ...curve,
      id: `curve-${index}-${"x".repeat(140)}`,
      name: "곡".repeat(80),
    }));
    const oversized = {
      version: 1,
      rulers,
      activeSnapRulerId: null,
      selectedRulerId: null,
    };
    expect(parseStudioAdvancedRulerDocument(oversized)).toBeNull();

    const normalized = normalizeStudioAdvancedRulerDocument(oversized);
    expect(normalized.rulers.length).toBeLessThan(rulers.length);
    expect(new TextEncoder().encode(JSON.stringify(normalized)).byteLength)
      .toBeLessThanOrEqual(STUDIO_ADVANCED_RULER_MAX_SERIALIZED_BYTES);
    expect(parseStudioAdvancedRulerDocument(normalized)).toEqual(normalized);
  });

  it("rejects accessor-backed strict input without invoking accessors", () => {
    let getterCalls = 0;
    const hostile = {
      version: 1,
      activeSnapRulerId: null,
      selectedRulerId: null,
      get rulers() {
        getterCalls += 1;
        return [];
      },
    };
    expect(parseStudioAdvancedRulerDocument(hostile)).toBeNull();
    expect(getterCalls).toBe(0);
  });

  it("mirrors curve controls and fisheye center without mutating the source", () => {
    const source = document();
    source.rulers[0] = { ...curve, snapMode: "fixed", fixedOffset: 25 };
    const mirrored = mirrorStudioAdvancedRulerDocument(source, 800);
    expect((mirrored.rulers[0] as StudioAuthoredCurveRuler).p0.x).toBe(790);
    expect((mirrored.rulers[0] as StudioAuthoredCurveRuler).p3.x).toBe(710);
    expect((mirrored.rulers[0] as StudioAuthoredCurveRuler).fixedOffset).toBe(-25);
    expect((mirrored.rulers[1] as StudioAuthoredFisheyeRuler).centerX).toBe(400);
    expect((mirrored.rulers[1] as StudioAuthoredFisheyeRuler).rotationDeg).toBe(165);
    expect(curve.p0.x).toBe(10);
    mirrored.rulers[0]!.scope.kind = "group";
    expect(source.rulers[0]!.scope.kind).toBe("page");
  });

  it("mirrors parallel angle and circle/ray centers", () => {
    const mirrored = mirrorStudioAdvancedRulerDocument(document(), 800);
    expect(mirrored.rulers[2]).toEqual({ ...parallel, angleDeg: 120, originX: 560 });
    expect(mirrored.rulers[3]).toEqual({ ...concentric, centerX: 480 });
    expect(mirrored.rulers[4]).toEqual({ ...radial, centerX: 400 });
    expect(parallel.angleDeg).toBe(60);
  });

  it("normalizes malformed new-kind rulers and rejects invalid ones", () => {
    const normalized = normalizeStudioAdvancedRulerDocument({
      rulers: [
        { ...parallel, name: "", angleDeg: 240, guideSpacing: Number.NaN },
        { ...concentric, centerY: Number.POSITIVE_INFINITY, guideSpacing: 100_000 },
        { ...radial, id: "" },
        { ...radial, type: "spiral" },
      ],
      activeSnapRulerId: parallel.id,
      selectedRulerId: null,
    });
    expect(normalized.rulers).toEqual([
      { ...parallel, name: "평행선자", angleDeg: 60, guideSpacing: 96 },
      { ...concentric, centerY: 0, guideSpacing: 512 },
    ]);
    expect(normalized.activeSnapRulerId).toBe(parallel.id);
  });

  it("strictly rejects unknown keys and drifted values on new kinds", () => {
    expect(parseStudioAdvancedRulerDocument({
      ...document(),
      rulers: [{ ...parallel, future: true }],
      activeSnapRulerId: null,
      selectedRulerId: null,
    })).toBeNull();
    expect(parseStudioAdvancedRulerDocument({
      ...document(),
      rulers: [{ ...parallel, angleDeg: 240 }],
      activeSnapRulerId: null,
      selectedRulerId: null,
    })).toBeNull();
    expect(parseStudioAdvancedRulerDocument({
      ...document(),
      rulers: [{ ...concentric, guideSpacing: 8 }],
      activeSnapRulerId: null,
      selectedRulerId: null,
    })).toBeNull();
    expect(parseStudioAdvancedRulerDocument({
      ...document(),
      rulers: [{ ...radial, centerX: "10" }],
      activeSnapRulerId: null,
      selectedRulerId: null,
    })).toBeNull();
  });

  it("creates canonical defaults for every ruler kind", () => {
    const types = Object.keys(STUDIO_ADVANCED_RULER_NAME_PREFIXES) as StudioAdvancedRuler["type"][];
    for (const type of types) {
      const ruler = createStudioAdvancedRulerOfType(type, {
        id: `${type}-new`,
        name: `${STUDIO_ADVANCED_RULER_NAME_PREFIXES[type]} 1`,
        canvasWidth: 800,
        canvasHeight: 1_200,
      });
      expect(ruler.type).toBe(type);
      const normalized = normalizeStudioAdvancedRulerDocument({
        rulers: [ruler],
        activeSnapRulerId: ruler.id,
        selectedRulerId: ruler.id,
      });
      expect(normalized.rulers).toEqual([ruler]);
      expect(parseStudioAdvancedRulerDocument(normalized)).toEqual(normalized);
    }
    const added = createStudioAdvancedRulerOfType("parallel", {
      id: "p",
      name: "평행선 1",
      canvasWidth: 800,
      canvasHeight: 1_200,
    });
    expect(added).toMatchObject({ originX: 400, originY: 600, angleDeg: 0, guideSpacing: 96 });
  });

  it("offsets a copy of the selected ruler and keeps the original", () => {
    const source = document();
    const duplicated = duplicateStudioAdvancedRuler(source, "curve-a", "curve-b");
    expect(source.rulers).toHaveLength(5);
    expect(duplicated.rulers).toHaveLength(6);
    expect(duplicated.selectedRulerId).toBe("curve-b");
    expect(duplicated.activeSnapRulerId).toBe("curve-b");
    const copy = duplicated.rulers.find((ruler) => ruler.id === "curve-b");
    expect(copy).toMatchObject({
      type: "curve",
      name: "허리선 복제",
      p0: { x: 34, y: 44 },
    });
    expect(source.rulers[0]).toMatchObject({ id: "curve-a", p0: { x: 10, y: 20 } });
    expect(normalizeStudioAdvancedRulerDocument(duplicated).rulers.find((ruler) => ruler.id === "curve-b")).toMatchObject({
      p0: { x: 34, y: 44 },
    });
    expect(duplicateStudioAdvancedRuler(source, "missing", "curve-b")).toBe(source);
    const full = {
      ...source,
      rulers: Array.from({ length: 12 }, (_, index) => ({ ...curve, id: `curve-${index}` })),
    };
    expect(duplicateStudioAdvancedRuler(full, "curve-0", "curve-extra")).toBe(full);
  });

  it("숨은 자를 복제하면 획이 붙는 복제본은 보이고, 원래 자는 숨은 채로 둔다", () => {
    const source = { ...document(), rulers: [{ ...concentric, visible: false }], activeSnapRulerId: null, selectedRulerId: null };
    const { rulers, activeSnapRulerId } = normalizeStudioAdvancedRulerDocument(duplicateStudioAdvancedRuler(source, concentric.id, "copy"));
    expect(rulers.map(({ id, visible }) => [id, visible])).toEqual([[concentric.id, false], ["copy", true]]);
    expect(activeSnapRulerId).toBe("copy");
  });

  it("copies every ruler kind into a JSON-safe payload", () => {
    for (const ruler of document().rulers) {
      const copy = copyStudioAdvancedRulerAsJson(ruler);
      expect(copy).toEqual(JSON.parse(JSON.stringify(ruler)));
      expect(copy).not.toBe(ruler);
      expect(copy.scope).not.toBe(ruler.scope);
    }
  });
});

describe("타원인 동심원자의 문서", () => {
  const ellipse: StudioAuthoredConcentricRuler = { ...concentric, id: "ellipse-a", name: "접시", ellipse: { ratio: 0.3977, angleDeg: 120.5 } };
  const only = (...rulers: readonly unknown[]) => ({ version: 1, rulers, activeSnapRulerId: null, selectedRulerId: null });
  const strictly = (ruler: unknown) => parseStudioAdvancedRulerDocument(only(ruler))?.rulers[0] ?? null;

  it("원은 저장된 글자 그대로 다시 저장된다", () => {
    const saved = '{"version":1,"rulers":[{"id":"concentric-a","type":"concentric","name":"파문","enabled":true,"visible":true,"scope":{"kind":"page","groupId":null},"centerX":320,"centerY":320,"guideSpacing":120}],"activeSnapRulerId":"concentric-a","selectedRulerId":null}';
    for (const read of [parseStudioAdvancedRulerDocument, normalizeStudioAdvancedRulerDocument]) expect(JSON.stringify(read(JSON.parse(saved)))).toBe(saved);
    expect(Object.keys(copyStudioAdvancedRulerAsJson(concentric))).toHaveLength(9);
  });

  it("엄격한 형식을 비율과 각도까지 그대로 통과한다", () => {
    expect(strictly(JSON.parse(JSON.stringify(ellipse)))).toEqual(ellipse);
    expect(strictly({ ...ellipse, ellipse: { ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 0 } })).not.toBeNull();
    expect(copyStudioAdvancedRulerAsJson(ellipse)).toEqual(JSON.parse(JSON.stringify(ellipse)));
    expect(copyStudioAdvancedRulerAsJson(ellipse).ellipse).not.toBe(ellipse.ellipse);
  });

  it("범위를 벗어났거나 수가 아니거나 열쇠가 다른 타원은 엄격한 형식이 거절한다", () => {
    const shapes: readonly unknown[] = [
      { ratio: 0.0099, angleDeg: 0 }, { ratio: 1, angleDeg: 0 }, { ratio: 1.5, angleDeg: 0 }, { ratio: 0, angleDeg: 0 }, { ratio: -0.5, angleDeg: 0 },
      { ratio: Number.NaN, angleDeg: 0 }, { ratio: Number.POSITIVE_INFINITY, angleDeg: 0 }, { ratio: "0.5", angleDeg: 0 },
      { ratio: 0.5, angleDeg: 180 }, { ratio: 0.5, angleDeg: -1 }, { ratio: 0.5, angleDeg: Number.NaN }, { ratio: 0.5, angleDeg: "0" },
      { ratio: 0.5 }, { angleDeg: 0 }, { ratio: undefined, angleDeg: undefined }, { ratio: 0.5, angleDeg: 0, radiusX: 10 }, {}, [0.5, 0], 0.5, null, undefined,
    ];
    for (const shape of shapes) expect(strictly({ ...concentric, ellipse: shape }), JSON.stringify(shape)).toBeNull();
    expect(strictly({ ...ellipse, future: true })).toBeNull();
    // 타원은 동심원자에만 있다.
    expect(strictly({ ...radial, ellipse: ellipse.ellipse })).toBeNull();
  });

  it("너그러운 형식은 값을 제 범위로 옮기고, 원으로 되돌린 자에서는 타원을 지운다", () => {
    const loosely = (shape: unknown) => normalizeStudioAdvancedRulerDocument(only({ ...concentric, ellipse: shape })).rulers[0];
    expect(loosely({ ratio: 0, angleDeg: 540 })).toEqual({ ...concentric, ellipse: { ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 0 } });
    expect(loosely({ ratio: 0.5, angleDeg: -30, extra: 1 })).toEqual({ ...concentric, ellipse: { ratio: 0.5, angleDeg: 150 } });
    for (const shape of [undefined, null, "타원", { ratio: Number.NaN, angleDeg: 0 }, { ratio: 1, angleDeg: 40 }]) expect(loosely(shape)).not.toHaveProperty("ellipse");
  });

  it("복제하면 모양이 그대로 따라가고, 페이지를 뒤집으면 긴 축이 반대로 기운다", () => {
    const { rulers } = duplicateStudioAdvancedRuler(normalizeStudioAdvancedRulerDocument(only(ellipse)), ellipse.id, "copy");
    expect(rulers[1]).toEqual({ ...ellipse, id: "copy", name: "접시 복제", centerX: 344, centerY: 344 });
    const mirrored = mirrorStudioAdvancedRulerDocument(normalizeStudioAdvancedRulerDocument(only(ellipse, concentric)), 800);
    expect(mirrored.rulers[0]).toEqual({ ...ellipse, centerX: 480, ellipse: { ratio: 0.3977, angleDeg: 59.5 } });
    expect(mirrored.rulers[1]).not.toHaveProperty("ellipse");
    expect(parseStudioAdvancedRulerDocument(mirrored)).toEqual(mirrored);
  });

  it("비율이나 각도만 달라도 다른 문서로 본다", () => {
    const same = (shape: StudioAuthoredConcentricRuler["ellipse"]) => areStudioAdvancedRulerDocumentsEqual(
      normalizeStudioAdvancedRulerDocument(only(ellipse)), normalizeStudioAdvancedRulerDocument(only({ ...ellipse, ellipse: shape })),
    );
    expect(same({ ratio: 0.3977, angleDeg: 120.5 })).toBe(true);
    for (const shape of [{ ratio: 0.3978, angleDeg: 120.5 }, { ratio: 0.3977, angleDeg: 120 }, undefined]) expect(same(shape)).toBe(false);
  });

  it("프로젝트를 저장했다가 다시 열어도 원과 타원이 그대로다", () => {
    const drawingAssist = createDefaultStudioDrawingAssistDocument({ canvasWidth: 800, canvasHeight: 1_200 });
    drawingAssist.advanced = { version: 1, rulers: [concentric, ellipse], activeSnapRulerId: ellipse.id, selectedRulerId: ellipse.id };
    const page = { id: "p1", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1_200, drawingAssist };
    const reopened = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(parseStudioProjectFile({ version: 2, pagesList: [page] }))));
    expect(JSON.stringify(reopened.pagesList[0]?.drawingAssist)).toBe(JSON.stringify(drawingAssist));
  });
});
