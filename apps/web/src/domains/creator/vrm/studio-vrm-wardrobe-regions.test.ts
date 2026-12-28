import { normalizedDataOrNull } from "@toonstudio/contracts/studio-vrm-scene-fields";
import { describe, expect, it } from "vitest";

import { GARMENT_COLOR_REGION_IDS } from "../contracts/character-document/character-garment-look";
import { STUDIO_VRM_BODY_SILHOUETTE_VERSION } from "./studio-vrm-body-silhouette";
import {
  FALLBACK_WARDROBE_METRICS,
  WARDROBE_ITEMS,
  buildGarmentParts,
  createWardrobeEquip,
  parseWardrobeDocument,
  sanitizeWardrobeMetrics,
  serializeWardrobe,
  type WardrobeEquip,
  type WardrobeMetrics,
  type WardrobeState,
} from "./studio-vrm-wardrobe";
import {
  GARMENT_REGION_LABELS,
  applyWardrobeRegionStyle,
  listWardrobeItemRegions,
  resetWardrobeRegion,
  resolveGarmentPartColor,
  resolveGarmentPartPattern,
  wardrobeRegionColor,
  wardrobeRegionColors,
} from "./studio-vrm-wardrobe-regions";

const MEASURED: WardrobeMetrics = sanitizeWardrobeMetrics({
  ...FALLBACK_WARDROBE_METRICS,
  torso: {
    version: STUDIO_VRM_BODY_SILHOUETTE_VERSION, source: "measured", sampleCount: 4200, measuredRingCount: 4,
    rings: [
      { t: 0.05, halfWidth: 0.15, halfDepth: 0.115, centerX: 0, centerZ: 0 },
      { t: 0.35, halfWidth: 0.108, halfDepth: 0.1, centerX: 0, centerZ: 0 },
      { t: 0.7, halfWidth: 0.165, halfDepth: 0.098, centerX: 0, centerZ: 0 },
      { t: 0.95, halfWidth: 0.12, halfDepth: 0.09, centerX: 0, centerZ: 0 },
    ],
  },
});

/** 아이템별로 기대하는 영역 구성. 재단 함수가 바뀌어 조각이 늘거나 영역이 바뀌면 여기서 드러난다. */
const EXPECTED_REGIONS: Readonly<Record<string, readonly string[]>> = {
  blazer: ["body", "sleeve", "button", "collar"],
  hoodie: ["body", "sleeve", "hood"],
  coat: ["body", "sleeve", "collar"],
  cardigan: ["body", "sleeve", "cuff", "hem", "button", "trim", "pocket"],
  armor: ["body", "sleeve", "belt", "shoulder"],
  robe: ["body", "sleeve", "hood"],
  labcoat: ["body", "sleeve", "collar", "pocket"],
  tshirt: ["body", "sleeve", "collar", "hem", "pocket"],
  shirt: ["body", "sleeve", "collar", "trim"],
  sweater: ["body", "sleeve"],
  sailor: ["body", "sleeve", "collar", "cuff", "bow"],
  tank: ["body", "collar", "hem", "strap"],
  dress: ["body", "sleeve", "collar", "hem", "belt"],
  pleated: ["body"],
  longskirt: ["body"],
  shorts: ["body", "cuff", "pocket", "belt"],
  pants: ["body", "trim", "pocket", "belt"],
  wide: ["body", "cuff", "trim", "pocket", "belt"],
  jeans: ["body", "cuff", "trim", "pocket", "belt"],
  scrubpants: ["body", "cuff", "trim", "pocket", "belt"],
  sneakers: ["body", "sole", "toe"],
  boots: ["body", "sole", "toe", "shaft"],
  longboots: ["body", "sole", "toe", "shaft"],
  heels: ["body", "sole", "toe", "heel"],
  loafers: ["body", "sole", "toe"],
  sandals: ["sole", "strap"],
  clogs: ["body", "sole", "toe"],
  scrubs: ["body", "sleeve", "hem", "trim", "pocket"],
};

const sorted = (values: readonly string[]) => [...values].sort();

describe("G09 의상 색 영역 선언", () => {
  it("모든 절차형 의상의 모든 조각이 유효한 색 영역을 선언한다(골격 · 실측 재단 모두)", () => {
    for (const item of WARDROBE_ITEMS) {
      for (const metrics of [FALLBACK_WARDROBE_METRICS, MEASURED]) {
        const parts = buildGarmentParts(item.id, metrics, 1);
        expect(parts.length, item.id).toBeGreaterThan(0);
        for (const part of parts) {
          expect(GARMENT_COLOR_REGION_IDS, `${item.id} ${part.shape.kind} ${part.bone}`).toContain(part.colorRegion);
        }
      }
    }
  });

  it("아이템마다 기대한 영역 구성을 낸다(실측 재단의 어깨 요크는 몸판이라 구성이 같다)", () => {
    expect(sorted(Object.keys(EXPECTED_REGIONS))).toEqual(sorted(WARDROBE_ITEMS.map((item) => item.id)));
    for (const item of WARDROBE_ITEMS) {
      expect(sorted(listWardrobeItemRegions(item.id).map((entry) => entry.region)), item.id).toEqual(sorted(EXPECTED_REGIONS[item.id]!));
      if (item.geometrySource === "xpbd-skirt-v1") continue;
      const measured = new Set(buildGarmentParts(item.id, MEASURED, 1).map((part) => part.colorRegion));
      expect(sorted([...measured] as string[]), item.id).toEqual(sorted(EXPECTED_REGIONS[item.id]!));
    }
  });

  it("영역마다 한국어 이름이 있다", () => {
    for (const region of GARMENT_COLOR_REGION_IDS) expect(GARMENT_REGION_LABELS[region].length).toBeGreaterThan(0);
  });

  it("실측 탱크톱의 끈 색과 무늬는 어깨끈에만 적용하고 목둘레와 안감은 보존한다", () => {
    const tank = { top: equip("tank") };
    const collared = applyWardrobeRegionStyle(tank, { slot: "top", region: "collar" }, { color: "#335577" });
    const styled = applyWardrobeRegionStyle(collared, { slot: "top", region: "strap" }, {
      color: "#c14433",
      pattern: { kind: "tartan", colors: ["#142536"], scale: 1, rotation: 0, offset: [0, 0], projection: "auto", density: 0.5 },
    });
    const top = parseWardrobeDocument(serializeWardrobe(styled)).slots.top;
    if (!top) throw new Error("탱크톱을 복원하지 못했습니다.");
    const parts = buildGarmentParts(top.itemId, MEASURED);
    const appearance = (detail: string) => {
      const part = parts.find(p => p.shape.kind === "lathe" && p.shape.detail === detail);
      if (!part || !part.colorRegion) throw new Error(detail);
      return [GARMENT_REGION_LABELS[part.colorRegion], resolveGarmentPartColor(top, part), resolveGarmentPartPattern(top, part)?.kind];
    };
    expect(appearance("shoulder-straps")).toEqual(["끈", "#c14433", "tartan"]);
    expect(appearance("scoop-binding")).toEqual(["깃", "#335577", undefined]);
    expect(appearance("armhole-inset")).toEqual(["몸판", "#364660", undefined]);
  });
});

function equip(itemId: string, patch: Partial<WardrobeEquip> = {}): WardrobeEquip {
  const created = createWardrobeEquip(itemId);
  if (!created) throw new Error(itemId);
  return { ...created, ...patch };
}

describe("G09 v1 → v2 마이그레이션", () => {
  const legacy = { outer: { itemId: "blazer", color: "#123456", fit: 1.1, fabricId: "wool" }, top: { itemId: "shirt", color: "#abcdef" } };

  it("단일 색(v1) 문서는 영역 값 없이 읽고, 모든 영역이 옷 색(디자인색 조각은 디자인색)이 된다", () => {
    const parsed = parseWardrobeDocument(legacy);
    expect(parsed.sourceVersion).toBe(1);
    expect(parsed.slots.outer?.regions).toBeUndefined();
    const colors = wardrobeRegionColors(parsed.slots.outer!);
    expect(colors).toEqual({ body: "#123456", sleeve: "#123456", collar: "#123456", button: "#ad9063" });
    // 렌더 색은 예전 규칙(조각 색 ?? 옷 색)과 조각마다 같다 — 예전 문서가 예전과 똑같이 보인다.
    for (const part of buildGarmentParts("shirt", FALLBACK_WARDROBE_METRICS, 1)) {
      expect(resolveGarmentPartColor(parsed.slots.top!, part)).toBe(part.color ?? "#abcdef");
    }
  });

  it("영역 값이 문서(직렬화 → JSON → 파싱)를 그대로 오간다", () => {
    let state: WardrobeState = { outer: equip("blazer") };
    state = applyWardrobeRegionStyle(state, { slot: "outer", region: "collar" }, { color: "#C0FFEE" });
    state = applyWardrobeRegionStyle(state, { slot: "outer", region: "body" }, {
      pattern: { kind: "tartan", colors: ["#b91c1c", "#14532d"], scale: 1.5, rotation: 45, offset: [0.25, 0.5], projection: "auto", density: 0.4 },
    });
    const serialized = serializeWardrobe(state);
    const reparsed = parseWardrobeDocument(JSON.parse(JSON.stringify(serialized)));
    expect(reparsed.sourceVersion).toBe(2);
    expect(reparsed.slots.outer?.regions).toEqual(state.outer?.regions);
    expect(reparsed.slots.outer?.regions?.collar).toEqual({ color: "#c0ffee" });
  });

  it("장면 문서 정규 데이터를 지난다: 이미지 무늬는 빼고(data URL 은 정규 데이터가 거절) 나머지 영역은 그대로 남는다", () => {
    let state: WardrobeState = { outer: equip("blazer") };
    state = applyWardrobeRegionStyle(state, { slot: "outer", region: "body" }, {
      color: "#112233",
      pattern: { kind: "image", colors: [], scale: 1, rotation: 0, offset: [0, 0], projection: "auto", density: 0.5,
        image: { dataUrl: `data:image/png;base64,${"A".repeat(4000)}`, mode: "tile" } },
    });
    state = applyWardrobeRegionStyle(state, { slot: "outer", region: "collar" }, {
      pattern: { kind: "dots", colors: ["#ffffff"], scale: 2, rotation: -30, offset: [0.5, 0.25], projection: "triplanar", density: 0.3 },
    });
    expect(state.outer?.regions?.body?.pattern?.kind).toBe("image");
    const serialized = serializeWardrobe(state);
    const canonical = normalizedDataOrNull(JSON.parse(JSON.stringify(serialized)));
    expect(canonical).not.toBeNull();
    const reparsed = parseWardrobeDocument(canonical);
    expect(reparsed.slots.outer?.regions?.body).toEqual({ color: "#112233" });
    expect(reparsed.slots.outer?.regions?.collar).toEqual(state.outer?.regions?.collar);
  });

  it("모르는 영역 · 잘못된 색 · 무늬 색이 없는 무늬는 버린다", () => {
    const parsed = parseWardrobeDocument({ version: 2, slots: { outer: { itemId: "blazer", color: "#111111",
      regions: { body: { color: "red" }, nope: { color: "#ffffff" }, lining: { pattern: { kind: "dots", colors: [] } }, button: { color: "#FFD700" } } } } });
    expect(parsed.slots.outer?.regions).toEqual({ button: { color: "#ffd700" } });
  });
});

describe("G09 영역 색 편집", () => {
  it("고른 영역만 바뀐다", () => {
    const state: WardrobeState = { outer: equip("blazer", { color: "#2b3a5e" }) };
    const next = applyWardrobeRegionStyle(state, { slot: "outer", region: "collar" }, { color: "#ff0000" });
    expect(wardrobeRegionColors(next.outer!)).toEqual({ body: "#2b3a5e", sleeve: "#2b3a5e", collar: "#ff0000", button: "#ad9063" });
  });

  it("같은 색 영역 함께 바꾸기: 다른 슬롯의 같은 색 영역까지 바꾸고 다른 색 영역은 그대로 둔다", () => {
    const state: WardrobeState = {
      outer: equip("blazer", { color: "#2b3a5e" }),
      bottom: equip("pleated", { color: "#2b3a5e" }),
      shoes: equip("loafers", { color: "#451a03" }),
    };
    const next = applyWardrobeRegionStyle(state, { slot: "outer", region: "sleeve" }, { color: "#7a1f2b" }, { matchSameColor: true });
    expect(wardrobeRegionColors(next.outer!)).toEqual({ body: "#7a1f2b", sleeve: "#7a1f2b", collar: "#7a1f2b", button: "#ad9063" });
    expect(wardrobeRegionColor(next.bottom!, "body")).toBe("#7a1f2b");
    expect(next.shoes).toBe(state.shoes);
    const alone = applyWardrobeRegionStyle(state, { slot: "outer", region: "sleeve" }, { color: "#7a1f2b" });
    expect(wardrobeRegionColor(alone.outer!, "body")).toBe("#2b3a5e");
    expect(alone.bottom).toBe(state.bottom);
  });

  it("없는 영역 · 비어 있는 슬롯은 상태를 바꾸지 않고, 기본값 되돌리기는 영역 값을 지운다", () => {
    const state: WardrobeState = { outer: equip("blazer") };
    expect(applyWardrobeRegionStyle(state, { slot: "outer", region: "sole" }, { color: "#000000" })).toBe(state);
    expect(applyWardrobeRegionStyle(state, { slot: "top", region: "body" }, { color: "#000000" })).toBe(state);
    const colored = applyWardrobeRegionStyle(state, { slot: "outer", region: "button" }, { color: "#000000" });
    expect(resetWardrobeRegion(colored, { slot: "outer", region: "button" }).outer).toEqual(state.outer);
  });
});
