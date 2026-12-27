import { describe, expect, it } from "vitest";
import {
  STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES as locations, evaluateAsset3dDioramaScenePlacement, suggestDioramaProps,
} from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { GEN3D_MCP_GENERATED_MODELS } from "../scene-3d/studio-gen3d-customizer-engine";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { measureBg3dPrimitivesWorldBounds } from "./studio-bg3d-background-object-cluster";
import { summarizeStudioBg3dHiddenWalls } from "./studio-bg3d-build-notice";
import { assembleStudioBg3dSet, openStudioSetPreview } from "./studio-bg3d-editable-set";
import { editableSetLabel } from "./studio-bg3d-editable-set-labels";
import { STUDIO_BG3D_REA_COMPETITOR_PROFILES as styles } from "./studio-bg3d-rea-primitives";
import { createDefaultStudioBg3dSceneDocument, parseStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { tintStudioBg3dSetParts, type StudioBg3dSetDirection } from "./studio-bg3d-set-direction";
import { DEFAULT_STUDIO_BG3D_WORLD_SHAPER_SLIDERS } from "./studio-bg3d-webtoon-world-sculpt";

const view = { position: [11, 12, 19], target: [0, 1, 0] } as const;
const capacity = createDefaultStudioBg3dSceneDocument().budgets.complexity.maxNodes;
// 회전한 상자의 오른쪽 끝은 X=14다. 세트는 창밖 장식까지 포함해 X=14.75에서 시작해야 한다.
const occupied: BgPrimitive[] = [{
  id: "existing", kind: "box", position: [12, 1, 0], scale: [1, 2, 4], rotation: [0, Math.PI / 2, 0],
  color: "#56789a", visible: false, locked: true,
}];

function buildBeside(dioramaId: string, camera: StudioBg3dSetDirection["view"], autoCutaway = true, style = styles[0]) {
  const result = assembleStudioBg3dSet({
    selection: evaluateAsset3dDioramaScenePlacement({ dioramaId, propIds: suggestDioramaProps(dioramaId) }),
    existingCount: occupied.length, sliders: DEFAULT_STUDIO_BG3D_WORLD_SHAPER_SLIDERS, moodId: "daylight",
    direction: { style, autoCutaway, view: camera }, space: { freeNodes: capacity - occupied.length, occupied },
  });
  if (!result) throw new Error(dioramaId);
  return result;
}

const build = (dioramaId: string, scale = 1, style = styles[0],
  propIds: readonly string[] = suggestDioramaProps(dioramaId), freeNodes = capacity) => {
  const result = assembleStudioBg3dSet({
    selection: evaluateAsset3dDioramaScenePlacement({ dioramaId, propIds }), existingCount: 0,
    sliders: {
      ...DEFAULT_STUDIO_BG3D_WORLD_SHAPER_SLIDERS, widthScale: scale, depthScale: scale,
      ceilingScale: scale === 1 ? 1 : scale < 1 ? 0.95 : 1.25,
    },
    direction: { style, autoCutaway: true, view }, moodId: "daylight",
    space: { freeNodes, occupied: [] },
  });
  if (!result) throw new Error(dioramaId);
  return { ...result, primitives: tintStudioBg3dSetParts(result.primitives, style) };
};

describe("장소와 소품을 도형 한 묶음으로 추가", () => {
  it.each(["diorama_studio_oneroom", "diorama_school_hallway", "diorama_modern_cafe", "diorama_rofan_imperial_ballroom"])(
    "%s의 최종 위치에서 카메라 쪽 벽과 그 부품만 숨기고 자동 단면을 꺼도 배치가 같다", id => {
      const camera = { position: [8, 1.5, 0], target: [20, 1.3, 0] } as const;
      const before = JSON.stringify({ camera, occupied });
      const auto = buildBeside(id, camera);
      const manual = buildBeside(id, camera, false);
      expect(measureBg3dPrimitivesWorldBounds(auto.primitives).min[0]).toBeCloseTo(14.75, 4);
      expect(auto.primitives.find(part => part.name === "바닥")?.position[0]).toBe(auto.anchorX);
      expect(auto.anchorX).toBe(manual.anchorX);
      expect(manual.primitives.every(part => part.visible !== false)).toBe(true);
      expect(auto.primitives.map(part => part.position)).toEqual(manual.primitives.map(part => part.position));
      const west = auto.primitives.filter(part => part.name?.startsWith("왼벽 "));
      expect(west.some(part => part.name === "왼벽 벽체")).toBe(true);
      expect(summarizeStudioBg3dHiddenWalls(auto.primitives).ids).toEqual(west.map(part => part.id));
      expect(JSON.stringify({ camera, occupied })).toBe(before);
    },
  );

  it("최종 위치가 실내인 카메라는 벽을 숨기지 않고 바깥에서는 창틀과 창밖 풍경까지 원고에 함께 숨긴다", () => {
    const place = "diorama_studio_oneroom";
    const inside = buildBeside(place, { position: [19, 1.5, 0], target: [18, 1.3, 0] });
    expect(inside.primitives.some(part => part.visible === false)).toBe(false);
    const camera = { position: [8, 1.5, 0], target: [18, 1.3, 0] } as const;
    const { primitives } = buildBeside(place, camera);
    const base = createDefaultStudioBg3dSceneDocument();
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: [...occupied, ...primitives], customModels: [], attachmentByStorageModelId: new Map(),
      baseDocument: { ...base, camera: { ...base.camera, ...camera } },
    });
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: saved.document, storageModelIdByAttachmentId: new Map() });
    expect(restored.ok).toBe(true);
    expect(restored.primitives.find(part => part.id === "existing")).toMatchObject({ visible: false, locked: true });
    const parts = restored.primitives.filter(part => part.id !== "existing");
    expect(parts.find(part => part.name === "왼벽 창틀")?.visible).toBe(false);
    expect(parts.find(part => part.name === "왼벽 창밖 하늘")?.visible).toBe(false);
    expect(parts.some(part => part.name === "오른벽 벽체" && part.visible !== false)).toBe(true);
  });

  it("대사 구도는 자동 단면과 별개로 옮긴 카페에서 시선을 가리는 가구만 비운다", () => {
    const style = styles.find(item => item.set.dialogue);
    if (!style) throw new Error("대사 구도 연출이 필요합니다.");
    const cafe = buildBeside("diorama_modern_cafe", view, false);
    const table = cafe.primitives.find(part => part.name === "테이블 상판");
    if (!table) throw new Error("카페의 창가 테이블이 필요합니다.");
    const [x, , z] = table.position;
    const directed = buildBeside("diorama_modern_cafe", { position: [x, 1.2, 5], target: [x, 0.9, z] }, false, style);
    expect(directed.anchorX).toBe(cafe.anchorX);
    expect(directed.primitives.some(part => part.name?.startsWith("테이블 "))).toBe(false);
    expect(directed.primitives.some(part => part.visible === false)).toBe(false);
  });

  it("실외 세트도 기존 도형 옆에 두고 선택한 소품의 수와 크기를 유지한다", () => {
    const place = "diorama_residential_alley";
    const original = build(place);
    const placed = buildBeside(place, view);
    expect(measureBg3dPrimitivesWorldBounds(placed.primitives).min[0]).toBeCloseTo(14.75, 4);
    expect(placed.primitives.some(part => part.visible === false)).toBe(false);
    for (const id of suggestDioramaProps(place)) {
      const sizes = (parts: readonly BgPrimitive[]) => parts.filter(part => part.tags?.includes(id)).map(part => part.scale);
      expect(sizes(placed.primitives)).toEqual(sizes(original.primitives));
    }
  });

  it("미리보기를 돌리면 가까운 벽과 창틀만 열고 평면에서는 네 벽을 모두 남긴다", () => {
    const names = ["앞벽", "앞벽 창틀", "왼벽", "뒷벽", "오른벽", "천장", "천장 몰딩", "중앙 탁자", "간접등", "숨긴 의자"];
    const shape = build("diorama_modern_cafe").primitives[0]!;
    const parts = names.map((name, i) => ({
      ...shape, id: String(i), name, visible: i !== 9, tags: i === 8 ? ["rea-ceiling-light"] : [],
    }));
    const before = JSON.stringify(parts);
    const see = (degrees: number, top = false) => openStudioSetPreview(parts, degrees, top).map(part => part.name);
    expect(see(0)).toEqual(["왼벽", "뒷벽", "오른벽", "중앙 탁자"]);
    expect(see(30)).toEqual(["왼벽", "뒷벽", "중앙 탁자"]);
    expect(see(-120)).toEqual(["앞벽", "앞벽 창틀", "오른벽", "중앙 탁자"]);
    expect(see(180)).toEqual(["앞벽", "앞벽 창틀", "왼벽", "오른벽", "중앙 탁자"]);
    expect(see(30, true)).toEqual([...names.slice(0, 5), "중앙 탁자"]);
    expect(JSON.stringify(parts)).toBe(before);
  });

  it.each(locations.map(place => place.id))("%s에서 모든 연출과 세 크기로 원고에 담을 수 있고 식별자가 겹치지 않는다", id => {
    const recommended = suggestDioramaProps(id);
    for (const style of styles) {
      for (const scale of [0.85, 1, 1.35]) {
        const { primitives, beside } = build(id, scale, style);
        const key = id + " " + style.set.labelKo + " ×" + scale;
        expect(primitives.length, key).toBeLessThanOrEqual(capacity - 2);
        expect(beside, key).toBe(0);
        expect(new Set(primitives.map(p => p.id)).size, key).toBe(primitives.length);
        expect(primitives.every(p => p.scale.every(v => Number.isFinite(v) && v >= 0.001)
          && p.position.every(Number.isFinite) && p.rotation.every(Number.isFinite)
          && /^#[0-9a-f]{6}$/iu.test(p.color)), key).toBe(true);
        expect(primitives.filter(p => p.tags?.includes("varco3d-prop")).map(p => p.componentRef?.id), key).toEqual(recommended);
        expect(primitives.filter(p => p.name?.startsWith("천장")).every(p => p.visible === false), key).toBe(true);
        if (style.set.saturation === 0) {
          expect(primitives.every(({ color }) => color.slice(1, 3) === color.slice(3, 5)
            && color.slice(3, 5) === color.slice(5, 7)), key).toBe(true);
        }
        const saved = adaptStudioBg3dRuntimeToDocument({ primitives, customModels: [], baseDocument: createDefaultStudioBg3dSceneDocument(),
          attachmentByStorageModelId: new Map() });
        const restored = parseStudioBg3dSceneDocument(saved.serialized);
        expect(restored?.nodes.map(node => node.id), key).toEqual(primitives.map(part => part.id));
      }
    }
  }, 20_000);

  it("교실마다 표지를 달고 체육관의 사물함은 관람석 사이에 놓는다", () => {
    const hall = build("diorama_school_hallway");
    expect(hall.primitives.filter(p => p.name?.endsWith("교실 표지판"))).toHaveLength(4);
    expect(hall.primitives.filter(p => p.name?.endsWith("동아리 공지"))).toHaveLength(8);
    for (const scale of [0.85, 1, 1.35]) {
      const gym = build("diorama_school_gymnasium", scale);
      const banks = gym.primitives.filter(p => p.name?.endsWith("계단식 관람석"));
      expect(banks).toHaveLength(6);
      const lockers = measureBg3dPrimitivesWorldBounds(gym.primitives.filter(p => p.tags?.includes("prop_school_steel_lockers")));
      expect(lockers.min[1]).toBeCloseTo(0, 4);
      expect(lockers.max[2]).toBeLessThan(-gym.depth / 2 + 1.55);
      for (const bank of banks) {
        const seat = measureBg3dPrimitivesWorldBounds([bank]);
        expect(seat.max[0] < lockers.min[0] || seat.min[0] > lockers.max[0]).toBe(true);
      }
    }
  });

  it("장소·구도 선택 목록의 짧은 이름은 한국어와 영어에서 서로 구분된다", () => {
    const options = [...locations, ...GEN3D_MCP_GENERATED_MODELS.filter(model => model.domain === "bg3d")];
    for (const choice of [0, 1] as const) {
      const names = options.map(item => editableSetLabel(item.id, "", (ko, en) => [ko, en][choice]!));
      expect(names.every(name => name.length > 0 && name.length <= (choice ? 20 : 12))).toBe(true);
      expect(new Set(names).size).toBe(options.length);
    }
  });

  it("배우 자리를 남기고 실측 크기를 유지한다. 객차 안에 맞지 않는 차량만 바깥에 둔다", () => {
    const subway = build("diorama_subway_car", 1, styles[0], ["prop_city_bus"]);
    expect(subway.beside).toBe(1);
    const car = measureBg3dPrimitivesWorldBounds(subway.primitives.filter(p => p.tags?.includes("prop_city_bus")));
    expect(car.min[0]).toBeGreaterThan(subway.width / 2);
    expect(car.size[0]).toBeCloseTo(9.2, 1);
    const bedroom = build("diorama_studio_oneroom", 0.85);
    const bed = measureBg3dPrimitivesWorldBounds(bedroom.primitives.filter(p => p.tags?.includes("prop_wooden_single_bed")));
    const desk = measureBg3dPrimitivesWorldBounds(bedroom.primitives.filter(p => p.tags?.includes("prop_dual_monitor_office_desk")));
    expect(bed.max[0]).toBeLessThan(-0.9);
    expect(desk.min[0]).toBeGreaterThan(0.9);
  });

  it("마지막 소품을 빠뜨리지 않고, 원고에 자리가 있을 때만 세부 장식을 추가한다", () => {
    const place = "diorama_residential_alley";
    const base = build(place, 1, styles[0], []).primitives.length;
    const compact = build(place, 1, styles[0], suggestDioramaProps(place), base + 21);
    const detailed = build(place);
    expect(compact.primitives).toHaveLength(base + 21);
    for (const prop of suggestDioramaProps(place)) {
      const count = (items: typeof compact.primitives) => items.filter(p => p.tags?.includes(prop)).length;
      expect(count(compact.primitives)).toBeGreaterThan(1);
      expect(count(detailed.primitives)).toBeGreaterThan(count(compact.primitives));
    }
  });

  it("거실이나 카페로 대체하지 않고 22곳마다 서로 다른 구조를 만든다", () => {
    const names = locations.map(item => {
      const { primitives } = build(item.id, 1, styles[0], []);
      return primitives.filter(p => p.tags?.includes("varco3d-diorama-detail") || p.tags?.includes("varco3d-prop-detail"))
        .map(p => p.name).sort().join("/");
    });
    expect(new Set(names).size).toBe(locations.length);
  });
});
