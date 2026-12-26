/**
 * 장면에서 바로 편집할 수 있는 도형으로 웹툰 소품과 디오라마를 만든다.
 * 기존 원고의 선택·그룹 연결을 위해 componentRef와 태그의 식별자는 유지한다.
 */
import {
  STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES,
  STUDIO_ASSET3D_WEBTOON_PROP_ASSETS,
  type StudioAsset3dIsometricDioramaEntry,
  type StudioAsset3dWebtoonPropEntry,
} from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import {
  makeReaBg3dPrim,
  STUDIO_BG3D_REA_COMPETITOR_PROFILES,
  type Bg3dPrimitiveItem,
  type Bg3dPrimitiveShape,
  type StudioBg3dReaCompetitorId,
  type StudioBg3dReaCompetitorProfile,
  type Vec3,
} from "./studio-bg3d-rea-primitives";

interface SubPartBlueprint {
  readonly suffix: string;
  readonly shape: Bg3dPrimitiveShape;
  readonly relPos: Vec3;
  readonly relScale: Vec3;
  readonly color: string;
  readonly roughness: number;
  readonly metalness: number;
  readonly rotation?: Vec3;
}

// 소품의 폭·높이·깊이는 미터 단위다. makeGeometry의 원기둥·원뿔은 밑면 지름이 1이 아니므로
// 여기서만 변환한다. 회전하는 바퀴의 경우에도 회전 전 두 축에 같은 지름을 적용한다.
function propScale(shape: Bg3dPrimitiveShape, [width, height, depth]: Vec3): Vec3 {
  const diameter = shape === "cylinder" ? 0.6 : shape === "cone" ? 0.8 : 1;
  return [width / diameter, height, depth / diameter];
}

const iron = "#394451";
const timber = "#966243";
const wheelAxis: Vec3 = [Math.PI / 2, 0, 0];

function part(
  suffix: string,
  relPos: Vec3,
  relScale: Vec3,
  color: string,
  shape: Bg3dPrimitiveShape = "box",
  rotation: Vec3 = [0, 0, 0],
): SubPartBlueprint {
  return { suffix, relPos, relScale, color, shape, rotation, roughness: 0.55, metalness: 0.1 };
}

function support(
  suffix: string, x: number, z: number, bottom: number, top: number, width: number,
  color = iron, depth = width,
): SubPartBlueprint {
  return part(suffix, [x, (bottom + top) / 2, z], [width, top - bottom, depth], color);
}

function wheel(suffix: string, x: number, z: number, diameter: number, thickness: number): SubPartBlueprint {
  return part(suffix, [x, diameter / 2, z], [diameter, thickness, diameter], "#28313d", "cylinder", wheelAxis);
}

/** 소품마다 선택 기준이 되는 대표 도형 하나와 나머지 세부 도형을 구분한다. */
export function buildAsset3dPropDetailedPrimitives(
  prop: StudioAsset3dWebtoonPropEntry,
  anchorCenterXZ: readonly [number, number],
  idPrefix = "varco-prop",
): readonly Bg3dPrimitiveItem[] {
  const [cx, cz] = anchorCenterXZ;
  const [fw, fd, fh] = prop.footprintMeters;
  const compRef = { id: `varco3d-prop:${prop.id}`, name: prop.labelKo };
  const anchorTag = ["varco3d-prop", prop.category, prop.id] as const;
  const detailTag = ["varco3d-prop-detail", prop.category, prop.id] as const;
  const baseId = `${idPrefix}-${prop.id}`;

  const emit = (
    anchor: {
      shape: Bg3dPrimitiveShape;
      pos: Vec3;
      scale: Vec3;
      color: string;
      roughness?: number;
      metalness?: number;
    },
    details: readonly SubPartBlueprint[],
  ): readonly Bg3dPrimitiveItem[] => {
    const items: Bg3dPrimitiveItem[] = [
      makeReaBg3dPrim(
        baseId,
        anchor.shape,
        anchor.pos,
        propScale(anchor.shape, anchor.scale),
        anchor.color,
        anchor.roughness ?? 0.5,
        anchor.metalness ?? 0.12,
        anchorTag,
        compRef,
      ),
    ];
    for (const d of details) {
      items.push(
        makeReaBg3dPrim(
          `${baseId}-${d.suffix}`,
          d.shape,
          [cx + d.relPos[0], d.relPos[1], cz + d.relPos[2]],
          propScale(d.shape, d.relScale),
          d.color,
          d.roughness,
          d.metalness,
          detailTag,
          compRef,
          d.rotation ?? [0, 0, 0],
        ),
      );
    }
    return items;
  };

  switch (prop.id) {
    case "prop_school_desk_chair": {
      // 실제 크기 68×79cm 안에 의자를 밀어 넣되 좌판·등받이·상판이 모두 철제 프레임과 닿게 한다.
      const supports: SubPartBlueprint[] = [];
      for (const side of [-1, 1]) {
        const frame = (suffix: string, x: number, z: number, bottom: number, top: number) => {
          supports.push({
            suffix: `${suffix}-${side < 0 ? "l" : "r"}`, shape: "cylinder", color: "#556373",
            relPos: [x * side, (bottom + top) / 2, z], relScale: [0.032, top - bottom, 0.032],
            roughness: 0.38, metalness: 0.55,
          });
        };
        frame("desk-leg-front", 0.285, 0.036, 0, 0.71);
        frame("desk-leg-back", 0.285, -0.342, 0, 0.71);
        frame("chair-leg-front", 0.174, 0.035, 0, 0.41);
        frame("chair-leg-back", 0.174, 0.348, 0, 0.41);
        supports.push(support(side < 0 ? "chair-upright-l" : "chair-upright-r", side * 0.174, 0.348, 0.45, 0.734, 0.032, "#556373"));
      }
      return emit(
        { shape: "box", pos: [cx, 0.73, cz - 0.155], scale: [0.68, 0.04, 0.48], color: "#d4a373", roughness: 0.45, metalness: 0.08 },
        [
          ...supports,
          { suffix: "book-box", shape: "box", relPos: [0, 0.651, -0.155], relScale: [0.53, 0.118, 0.4], color: "#94a3b8", roughness: 0.4, metalness: 0.45 },
          { suffix: "chair-seat", shape: "box", relPos: [0, 0.43, 0.187], relScale: [0.42, 0.04, 0.39], color: "#bd8b62", roughness: 0.48, metalness: 0.08 },
          { suffix: "chair-back", shape: "box", relPos: [0, 0.7, 0.38], relScale: [0.42, 0.16, 0.032], color: "#bd8b62", roughness: 0.48, metalness: 0.08 },
          { suffix: "textbook", shape: "box", relPos: [-0.1, 0.765, -0.15], relScale: [0.22, 0.03, 0.28], color: "#f8fafc", roughness: 0.6, metalness: 0.02, rotation: [0, -0.12, 0] },
        ],
      );
    }

    case "prop_school_steel_lockers": {
      const doors: SubPartBlueprint[] = [];
      for (const col of [-1, 0, 1]) {
        const x = col * fw / 3;
        const panel = (suffix: string, dx: number, y: number, width: number, height: number, color: string) => {
          doors.push({ suffix: `${suffix}-${col + 2}`, shape: "box", color, roughness: 0.46, metalness: 0.42,
            relPos: [x + dx, y, fd / 2 - (suffix === "door" ? 0.045 : 0.015)], relScale: [width, height, 0.03] });
        };
        panel("door", 0, fh / 2 + 0.025, fw / 3 - 0.015, fh - 0.11, "#a2b6c1");
        panel("label", 0, fh - 0.16, 0.14, 0.055, "#f3f0df");
        panel("vent-top", 0, fh - 0.26, 0.22, 0.03, "#536878");
        panel("vent-bottom", 0, fh - 0.32, 0.22, 0.03, "#536878");
        panel("handle", -0.128, 0.95, 0.04, 0.15, "#334453");
      }
      return emit({ shape: "box", pos: [cx, fh / 2, cz - 0.03], scale: [fw, fh, fd - 0.06], color: "#657785", roughness: 0.38, metalness: 0.52 }, doors);
    }

    case "prop_commuter_bicycle": {
      // 앞뒤 바퀴를 가리지 않도록 프레임 양쪽에 포크를 대고 안장과 핸들까지 잇는다.
      const frame: SubPartBlueprint[] = [];
      for (const side of [-1, 1]) {
        const z = 0.044 * side;
        const tube = (id: string, x: number, y: number, endX: number, endY: number) => {
          const dx = endX - x;
          const dy = endY - y;
          frame.push(part(`${id}-${side < 0 ? "l" : "r"}`, [x + dx / 2, y + dy / 2, z],
            [0.033, Math.hypot(dx, dy), 0.033], iron, "cylinder", [0, 0, -Math.atan2(dx, dy)]));
        };
        tube("fork", -0.54, 0.33, -0.39, 1.01);
        tube("stay", 0.54, 0.33, 0.19, 0.81);
        tube("chainstay", 0.54, 0.33, 0.03, 0.33);
      }
      return emit(
        { shape: "box", pos: [cx - 0.14, 0.71, cz], scale: [0.68, 0.045, 0.08], color: "#6295a9" },
        [
          wheel("wheel-front", -0.54, 0, 0.66, 0.04),
          wheel("wheel-rear", 0.54, 0, 0.66, 0.04),
          ...[-0.54, 0.54].map((x) => part(x < 0 ? "rim-front" : "rim-rear",
            [x, 0.33, 0], [0.59, 0.056, 0.59], "#c4ced0", "cylinder", wheelAxis)),
          ...frame,
          part("seat-tube", [0.11, 0.57, 0], [0.04, 0.51, 0.08], "#507888", "box", [0, 0, -0.322]),
          part("down-tube", [-0.22, 0.52, 0], [0.04, 0.63, 0.08], "#507888", "box", [0, 0, 0.92]),
          part("handlebar", [-0.39, 1.01, 0], [0.042, 0.56, 0.042], iron, "cylinder", wheelAxis),
          part("basket", [-0.58, 0.812, 0], [0.32, 0.216, 0.34], "#b88d5a"),
          part("saddle", [0.19, 0.84, 0], [0.25, 0.06, 0.18], "#614336"),
        ],
      );
    }

    case "prop_bus_stop_shelter":
      return emit(
        { shape: "box", pos: [cx, fh - 0.08, cz], scale: [fw, 0.16, fd], color: iron },
        [
          part("back-glass", [0, 1.23, -0.66], [3.16, 2.22, 0.06], "#c0d9e1"),
          support("pillar-l", -1.64, -0.66, 0, fh - 0.16, 0.12),
          support("pillar-r", 1.64, -0.66, 0, fh - 0.16, 0.12),
          part("route-lightbox", [1.53, 1.17, 0.03], [0.16, 2.34, 1.22], "#f7f2df"),
          part("waiting-bench", [-0.25, 0.42, -0.3], [2.04, 0.08, 0.44], "#bf8855"),
          support("bench-leg-l", -1, -0.3, 0, 0.38, 0.08, iron, 0.34),
          support("bench-leg-r", 0.5, -0.3, 0, 0.38, 0.08, iron, 0.34),
          part("totem-sign", [-1.56, 1.17, 0.58], [0.34, 2.34, 0.14], "#42799c"),
        ],
      );

    case "prop_street_lamp_post":
      return emit(
        { shape: "cylinder", pos: [cx - 0.15, 2.34, cz], scale: [0.096, 3.56, 0.096], color: iron },
        [
          part("pedestal", [-0.15, 0.28, 0], [0.294, 0.56, 0.294], "#2b3543", "cylinder"),
          part("arch-arm", [0, 4.16, 0], [0.44, 0.08, 0.092], iron),
          part("lantern-globe", [0.12, 3.81, 0], [0.318, 0.36, 0.318], "#ffeab6", "sphere"),
          part("lantern-cap", [0.12, 4.06, 0], [0.352, 0.2, 0.352], iron, "cone"),
        ],
      );

    case "prop_wooden_park_bench":
      return emit(
        { shape: "box", pos: [cx, 0.42, cz + 0.036], scale: [1.44, 0.08, 0.49], color: "#b88255" },
        [
          part("backrest", [0, 0.708, -0.248], [1.44, 0.224, 0.078], timber),
          ...[-1, 1].flatMap((side) => [
            support(side < 0 ? "leg-fl" : "leg-fr", side * 0.754, 0.248, 0, 0.608, 0.068),
            support(side < 0 ? "leg-bl" : "leg-br", side * 0.754, -0.248, 0, 0.798, 0.068),
            support(side < 0 ? "arm-l" : "arm-r", side * 0.754, 0.04, 0.608, 0.664, 0.08, iron, 0.508),
          ]),
          part("support-bar", [0, 0.34, 0], [1.44, 0.08, 0.12], iron),
          part("back-rail", [0, 0.525, -0.248], [1.44, 0.11, 0.078], timber),
        ],
      );

    case "prop_hanok_main_gate": {
      // 용마루 양쪽으로 기와를 기울이고 처마 끝이 기둥보다 길게 뻗도록 한다.
      const gate: SubPartBlueprint[] = [];
      for (const side of [-1, 1]) {
        const id = side < 0 ? "l" : "r";
        const slope = side < 0 ? "rear" : "front";
        gate.push(
          part(`roof-${slope}`, [0, 2.91, side * 0.335], [side < 0 ? fw - 0.02 : fw, 0.13, 0.72], "#455265", "box", [side * 0.45, 0, 0]),
          part(`eave-${slope}`, [0, 2.735, side * 0.64], [fw - 0.04, 0.11, 0.112], "#343e50"),
          part(`pillar-${id}`, [side * 1.24, 1.33, 0], [0.26, 2.34, 0.26], "#703d31", "cylinder"),
          part(`door-leaf-${id}`, [side * 0.56, 1.33, 0], [1.1, 2.34, 0.14], "#a96748"),
          part(`crossbar-${id}`, [side * 0.56, 1.16, 0.09], [1.1, 0.12, 0.04], "#764535"),
          part(`knocker-${id}`, [side * 0.16, 1.16, 0.14], [0.15, 0.06, 0.15], "#c19a57", "cylinder", wheelAxis),
        );
      }
      return emit(
        { shape: "box", pos: [cx, 2.65, cz], scale: [2.92, 0.3, 0.92], color: "#80503e" },
        [
          part("giwa-ridge", [0, 3.125, 0], [fw - 0.06, 0.15, 0.2], "#293448"),
          ...gate,
          part("stone-threshold", [0, 0.08, 0], [2.98, 0.16, 0.98], "#9d9c98"),
        ],
      );
    }

    case "prop_red_torii_gate":
      return emit(
        { shape: "box", pos: [cx, 3.38, cz], scale: [3.04, 0.24, 0.48], color: "#bc4131" },
        [
          part("cap", [0, 3.55, 0], [fw, 0.1, 0.56], "#2e3441"),
          part("nuki-beam", [0, 2.82, 0], [2.84, 0.18, 0.18], "#b34635"),
          part("pillar-l", [-1.08, 1.87, 0], [0.282, 2.78, 0.282], "#c1533e", "cylinder"),
          part("pillar-r", [1.08, 1.87, 0], [0.282, 2.78, 0.282], "#c1533e", "cylinder"),
          part("base-l", [-1.08, 0.24, 0], [0.384, 0.48, 0.384], iron, "cylinder"),
          part("base-r", [1.08, 0.24, 0], [0.384, 0.48, 0.384], iron, "cylinder"),
          part("plaque", [0, 3.085, 0], [0.3, 0.35, 0.16], "#d4ad65"),
        ],
      );

    case "prop_cherry_blossom_tree":
    case "prop_autumn_ginkgo_tree": {
      const spring = prop.id === "prop_cherry_blossom_tree";
      const canopy = spring ? "#f0b3c9" : "#edbc44";
      const trunkHeight = spring ? 2.66 : 2.9;
      return emit(
        { shape: "cylinder", pos: [cx, 0.03 + trunkHeight / 2, cz], scale: [0.36, trunkHeight, 0.36], color: "#694d40" },
        [
          part(spring ? "crown-main" : "canopy-core", [0, fh - 1.38, 0],
            [fw * 0.73, 2.15, fd * 0.72], canopy, "sphere"),
          part(spring ? "crown-left" : "canopy-side-l", [-fw * 0.26, fh - 1.7, 0.32],
            [fw * 0.48, 1.56, fd * 0.52], spring ? "#e9a4bd" : "#da9f38", "sphere"),
          part(spring ? "crown-right" : "canopy-side-r", [fw * 0.25, fh - 1.57, -0.38],
            [fw * 0.5, 1.62, fd * 0.55], spring ? "#e599b5" : "#d79a2d", "sphere"),
          part(spring ? "crown-top" : "canopy-upper", [0.18, fh - 0.68, 0.1],
            [1.84, 1.36, 1.83], spring ? "#f8d6df" : "#f8d869", "sphere"),
          part(spring ? "petal-ring" : "leaf-carpet", [0, 0.015, 0], [2.1, 0.03, 1.8], canopy, "cylinder"),
        ],
      );
    }

    case "prop_apartment_keypad_door":
      // 문틀 → 문짝 → 도어락 → 표시창 순서로 깊이를 쌓아 정면에서 문짝이 사라지지 않게 한다.
      return emit(
        { shape: "box", pos: [cx, 1.055, cz - 0.01], scale: [0.93, 2.05, 0.06], color: "#667785" },
        [
          part("door-frame", [0, fh / 2, -0.065], [fw, fh, 0.05], "#354251"),
          part("digital-keypad", [0.33, 1.12, 0.04], [0.1, 0.28, 0.04], "#202b3f"),
          part("keypad-led", [0.33, 1.16, 0.075], [0.07, 0.12, 0.03], "#64bfcc"),
          part("lever-handle", [0.28, 1.02, 0.075], [0.16, 0.04, 0.03], "#cbd5e1"),
          part("unit-plate", [0, 1.68, 0.035], [0.24, 0.1, 0.03], "#dbc28d"),
        ],
      );

    case "prop_convenience_snack_shelf":
      return emit(
        { shape: "box", pos: [cx, fh / 2, cz - 0.225], scale: [fw, fh, 0.1], color: "#efede6" },
        [
          part("tier-1", [0, 0.32, 0.05], [1.36, 0.06, 0.45], "#b9c4cc"),
          part("tier-2", [0, 0.76, 0.05], [1.36, 0.06, 0.45], "#b9c4cc"),
          part("tier-3", [0, 1.2, 0.05], [1.36, 0.06, 0.45], "#b9c4cc"),
          part("snacks-row-a", [-0.32, 0.91, 0.04], [0.59, 0.24, 0.34], "#d3675f"),
          part("snacks-row-b", [0.32, 0.91, 0.04], [0.59, 0.24, 0.34], "#ecb34b"),
          part("boxed-goods", [0, 0.51, 0.04], [1.22, 0.32, 0.34], "#82a890"),
          part("drinks-row", [0, 1.35, 0.04], [1.22, 0.24, 0.34], "#78b8d4"),
          part("header-sign", [0, 1.66, -0.025], [fw, 0.18, 0.3], "#397a9e"),
        ],
      );

    case "prop_pojangmacha_cart":
      return emit(
        { shape: "box", pos: [cx, 0.52, cz - 0.28], scale: [2.28, 0.76, 1.1], color: "#88949e" },
        [
          part("tent-canopy", [0, 2.04, 0], [fw, 0.28, fd], "#e37c3d"),
          part("tent-roof", [0, 2.24, 0], [2.4, 0.12, 1.72], "#bb572d"),
          support("pole-l", -1.1, -0.25, 0.9, 1.9, 0.06),
          support("pole-r", 1.1, -0.25, 0.9, 1.9, 0.06),
          part("cooking-bar", [0, 0.94, 0.18], [2.34, 0.08, 0.48], "#dbe0df"),
          part("broth-pot", [-0.38, 1.09, 0.18], [0.36, 0.22, 0.36], "#a2b1c1", "cylinder"),
          ...[-1, 1].flatMap((side) => [
            wheel(side < 0 ? "wheel-fl" : "wheel-fr", side * 0.96, 0.24, 0.18, 0.086),
            wheel(side < 0 ? "wheel-bl" : "wheel-br", side * 0.96, -0.8, 0.18, 0.086),
          ]),
          ...[-1, 0, 1].flatMap((i) => [
            part(`stool-${i + 2}`, [i * 0.65, 0.2, 0.72], [0.276, 0.4, 0.276], "#b64b3b", "cylinder"),
            part(`seat-${i + 2}`, [i * 0.65, 0.43, 0.72], [0.342, 0.06, 0.342], "#da6850", "cylinder"),
          ]),
        ],
      );

    case "prop_city_bus":
    case "prop_yellow_sedan_taxi":
    case "prop_white_hatchback_car": {
      // 양쪽 바퀴를 따로 두어 저각 구도에서도 차체 아래로 반대편 바닥이 보인다.
      const bus = prop.id === "prop_city_bus";
      const taxi = prop.id === "prop_yellow_sedan_taxi";
      const diameter = bus ? 0.912 : 0.624;
      const thickness = bus ? 0.28 : 0.19;
      const tires: SubPartBlueprint[] = [];
      for (const axle of [-1, 1]) {
        const x = axle * fw * (bus ? 0.32 : 0.31);
        for (const side of [-1, 1]) {
          const id = (axle < 0 ? "f" : "r") + (side < 0 ? "r" : bus ? "l" : "");
          tires.push(
            wheel(`wheel-${id}`, x, side * (fd / 2 - 0.03 - thickness / 2), diameter, thickness),
            part(`hub-${id}`, [x, diameter / 2, side * (fd / 2 - 0.015)],
              [diameter * 0.55, 0.03, diameter * 0.55], "#abb6c0", "cylinder", wheelAxis),
          );
        }
      }
      if (bus) {
        return emit(
          { shape: "box", pos: [cx, 1.62, cz], scale: [fw - 0.12, 2.48, fd - 0.16], color: "#416caa" },
          [
            ...tires,
            part("window-band", [0, 1.98, 0], [fw - 0.08, 1.1, fd - 0.12], "#597788"),
            part("roof-ac", [0, 2.98, 0], [5.06, 0.24, 1.76], "#e9eceb"),
            part("led-dest", [-fw / 2 + 0.03, 2.66, 0], [0.06, 0.24, 1.6], "#e7aa46"),
            ...[-1, 0, 1].map((i) => part(`window-post-${i + 2}`, [2.24 * i, 1.98, 0],
              [0.12, 1.12, fd - 0.1], "#394653")),
          ],
        );
      }
      const cabinX = taxi ? 0.1 : 0.25;
      const cabinWidth = fw * (taxi ? 0.54 : 0.62);
      const roof = taxi ? fh - 0.14 : fh;
      return emit(
        { shape: "box", pos: [cx, 0.54, cz], scale: [fw - 0.12, 0.6, fd - 0.16], color: taxi ? "#e8a13a" : "#eeeef1" },
        [
          ...tires,
          part(taxi ? "cabin" : "hatch-cabin", [cabinX, roof - 0.05, 0],
            [cabinWidth, 0.1, fd - 0.26], taxi ? "#f5bb50" : "#dae0e4"),
          part(taxi ? "windshield" : "glass-band", [cabinX, (roof + 0.74) / 2, 0], [cabinWidth + 0.06, roof - 0.94, fd - 0.32], "#678799"),
          part("headlamp", [-fw / 2 + 0.03, 0.62, 0], [0.06, 0.14, fd * 0.78], "#fff2c7"),
          part("taillight", [fw / 2 - 0.03, 0.62, 0], [0.06, 0.14, fd * 0.78], "#b5524b"),
          ...(taxi ? [part("taxi-crown", [0.05, 1.41, 0], [0.46, 0.14, 0.26], "#ffe08c")] : []),
        ],
      );
    }

    case "prop_delivery_scooter":
      return emit(
        { shape: "box", pos: [cx + 0.04, 0.47, cz], scale: [1.3, 0.4, 0.42], color: "#dce4e9" },
        [
          part("front-shield", [-0.49, 0.79, 0], [0.18, 0.62, 0.48], "#e8ecea", "box", [0, 0, -0.24]),
          part("handlebar", [-0.43, 1.055, 0], [0.044, 0.7, 0.044], iron, "cylinder", wheelAxis),
          part("delivery-box", [0.54, 0.91, 0], [0.48, 0.48, 0.5], "#3c9ca6"),
          part("seat", [0.05, 0.73, 0], [0.48, 0.12, 0.34], iron),
          wheel("wheel-f", -0.64, 0, 0.468, 0.18),
          wheel("wheel-r", 0.6, 0, 0.468, 0.18),
          support("fork", -0.64, 0, 0.234, 0.42, 0.09, iron, 0.24),
        ],
      );

    case "prop_cafe_table_set": {
      const chairs: SubPartBlueprint[] = [];
      for (const side of [-1, 1]) {
        const id = side < 0 ? "chair-l" : "chair-r";
        const x = side * 0.55;
        chairs.push(
          part(`${id}-seat`, [x, 0.43, 0], [0.39, 0.06, 0.39], "#bf895c", "cylinder"),
          part(`${id}-back`, [side * 0.694, 0.665, 0], [0.046, 0.19, 0.33], timber),
        );
        // 네 다리 모두 원형 좌판 안쪽에 두고 바깥 두 다리는 등받이까지 연장한다.
        for (const z of [-0.102, 0.102]) {
          const end = z < 0 ? "far" : "near";
          chairs.push(
            support(`${id}-leg-front-${end}`, x - side * 0.104, z, 0, 0.4, 0.034, timber),
            support(`${id}-leg-back-${end}`, x + side * 0.104, z, 0, 0.716, 0.034, timber),
          );
        }
      }
      return emit(
        { shape: "cylinder", pos: [cx, 0.73, cz], scale: [0.78, 0.06, 0.78], color: "#b67b50" },
        [
          part("table-disc", [0, 0.02, 0], [0.456, 0.04, 0.456], iron, "cylinder"),
          part("table-post", [0, 0.355, 0], [0.078, 0.63, 0.078], iron, "cylinder"),
          part("table-bracket", [0, 0.685, 0], [0.24, 0.03, 0.24], iron, "cylinder"),
          ...chairs,
          ...[-1, 1].flatMap((side) => [
            part(side < 0 ? "coffee-cups" : "coffee-cup-r", [side * 0.218, 0.798, side * 0.062],
              [0.084, 0.076, 0.084], "#f7ecdc", "cylinder"),
            part(side < 0 ? "coffee-l" : "coffee-r", [side * 0.218, 0.823, side * 0.062],
              [0.066, 0.03, 0.066], "#683f2e", "cylinder"),
          ]),
        ],
      );
    }

    case "prop_teal_fabric_sofa":
      return emit(
        { shape: "box", pos: [cx, 0.21, cz], scale: [fw, 0.2, fd], color: "#478f8a" },
        [
          ...[-1, 1].flatMap((side) => [
            support(side < 0 ? "leg-fl" : "leg-fr", side * 0.9, 0.34, 0, 0.11, 0.088, "#705342"),
            support(side < 0 ? "leg-bl" : "leg-br", side * 0.9, -0.34, 0, 0.11, 0.088, "#705342"),
            support(side < 0 ? "arm-l" : "arm-r", side * 0.95, 0.09, 0.31, 0.65, 0.2, "#326b6b", 0.7),
          ]),
          part("backrest", [0, 0.575, -0.36], [fw, 0.53, 0.2], "#407f7b"),
          ...[-1, 0, 1].map((i) => part(`cushion-${i + 2}`, [0.566 * i, 0.38, 0.09],
            [0.554, 0.14, 0.684], "#569d96")),
        ],
      );

    case "prop_wooden_single_bed":
      return emit(
        { shape: "box", pos: [cx, 0.24, cz + 0.01], scale: [fw, 0.14, 1.9], color: "#b17c53" },
        [
          part("headboard", [0, 0.44, -0.99], [fw, 0.88, 0.1], timber),
          part("footboard", [0, 0.19, 1], [fw, 0.38, 0.08], timber),
          part("mattress", [0, 0.4, 0.01], [1, 0.18, 1.88], "#f6efe3"),
          part("duvet", [0, 0.53, 0.26], [1.02, 0.08, 1.36], "#9dbece"),
          part("duvet-fold", [0, 0.59, -0.31], [1.02, 0.04, 0.22], "#cadae1"),
          part("pillow", [0, 0.55, -0.68], [0.72, 0.12, 0.36], "#fffbf3"),
        ],
      );

    case "prop_dual_monitor_office_desk":
    default: {
      const monitors: SubPartBlueprint[] = [];
      for (const side of [-1, 1]) {
        const id = side < 0 ? "l" : "r";
        const x = side * 0.304;
        const yaw = -side * 0.16;
        // 모니터를 안쪽으로 돌린 만큼 화면도 같은 방향으로 밀어 베젤 위에 맞춘다.
        monitors.push(
          support(`leg-${id}`, 0.618 * side, -0.065, 0, 0.71, 0.06, iron, 0.54),
          part(`monitor-base-${id}`, [x, 0.775, -0.16], [0.21, 0.03, 0.16], iron, "box", [0, yaw, 0]),
          support(`monitor-post-${id}`, x, -0.16, 0.79, 0.85, 0.056, iron, 0.038),
          part(`monitor-${id}`, [x, 1.015, -0.16], [0.56, 0.33, 0.044], "#202937", "box", [0, yaw, 0]),
          part(`display-${id}`, [x + Math.sin(yaw) * 0.0365, 1.015, -0.16 + Math.cos(yaw) * 0.0365],
            [0.52, 0.292, 0.03], "#4a6379", "box", [0, yaw, 0]),
        );
      }
      return emit(
        { shape: "box", pos: [cx, 0.735, cz - 0.065], scale: [fw, 0.05, 0.62], color: "#d9d2c6" },
        [
          ...monitors,
          part("keyboard", [0, 0.775, 0.11], [0.42, 0.03, 0.16], iron),
          part("task-chair", [0, 0.44, 0.12], [0.48, 0.08, 0.43], "#435364"),
          part("chair-back", [0, 0.71, 0.32], [0.46, 0.46, 0.07], iron),
          part("chair-post", [0, 0.22, 0.12], [0.066, 0.36, 0.066], iron, "cylinder"),
          part("chair-foot", [0, 0.02, 0.12], [0.426, 0.04, 0.426], iron, "cylinder"),
        ],
      );
    }
  }
}

/** 바닥과 두 벽, 창틀과 조명, 장면마다 다른 구조물을 도형으로 구성한다. */
export function buildAsset3dDioramaDetailedPrimitives(
  diorama: StudioAsset3dIsometricDioramaEntry,
  options?: {
    readonly competitorId?: StudioBg3dReaCompetitorId;
  },
): readonly Bg3dPrimitiveItem[] {
  const competitor =
    STUDIO_BG3D_REA_COMPETITOR_PROFILES.find((c) => c.id === options?.competitorId) ??
    STUDIO_BG3D_REA_COMPETITOR_PROFILES[0]!;

  const paletteByGenre: Record<
    StudioAsset3dIsometricDioramaEntry["genre"],
    { floor: string; wallBack: string; wallLeft: string; trim: string; accent: string; light: string }
  > = {
    "daily-school": { floor: "#d8c3a5", wallBack: "#f4f1ea", wallLeft: "#eae4dc", trim: "#94a3b8", accent: "#38bdf8", light: "#fef9c3" },
    "romance-fantasy": { floor: "#f5ebe0", wallBack: "#faf3dd", wallLeft: "#f3e9d2", trim: "#d4af37", accent: "#fbbf24", light: "#fef08a" },
    murim: { floor: "#94a3b8", wallBack: "#e2e8f0", wallLeft: "#cbd5e1", trim: "#475569", accent: "#0d9488", light: "#fde68a" },
    "hunter-action": { floor: "#1e293b", wallBack: "#0f172a", wallLeft: "#1e293b", trim: "#334155", accent: "#8b5cf6", light: "#38bdf8" },
    cyberpunk: { floor: "#0f172a", wallBack: "#1e1b4b", wallLeft: "#172554", trim: "#06b6d4", accent: "#ec4899", light: "#22d3ee" },
    "joseon-historical": { floor: "#b08968", wallBack: "#ede0d4", wallLeft: "#e6ccb2", trim: "#7f5539", accent: "#b91c1c", light: "#fde68a" },
  };

  const pal = paletteByGenre[diorama.genre];
  const compRef = { id: `varco3d-diorama:${diorama.id}`, name: diorama.labelKo };
  const baseTag = ["varco3d-diorama", diorama.genre, diorama.id] as const;
  const archTag = ["varco3d-diorama-detail", diorama.genre, diorama.id, `rea:${competitor.id}`] as const;

  const items: Bg3dPrimitiveItem[] = [
    makeReaBg3dPrim(`varco-diorama-floor-${diorama.id}`, "box", [0, -0.06, 0], [10, 0.12, 8], pal.floor, 0.58, 0.08, baseTag, compRef),
    makeReaBg3dPrim(`varco-diorama-wall-back-${diorama.id}`, "box", [0, 1.8, -3.9], [10, 3.6, 0.2], pal.wallBack, 0.68, 0.05, baseTag, compRef),
    makeReaBg3dPrim(`varco-diorama-wall-left-${diorama.id}`, "box", [-4.9, 1.8, 0], [0.2, 3.6, 8], pal.wallLeft, 0.68, 0.05, baseTag, compRef),
    makeReaBg3dPrim(`varco-diorama-baseboard-back-${diorama.id}`, "box", [0, 0.1, -3.76], [9.8, 0.18, 0.06], pal.trim, 0.42, 0.28, archTag, compRef),
    makeReaBg3dPrim(`varco-diorama-baseboard-left-${diorama.id}`, "box", [-4.76, 0.1, 0], [0.06, 0.18, 7.8], pal.trim, 0.42, 0.28, archTag, compRef),
    makeReaBg3dPrim(`varco-diorama-cornice-back-${diorama.id}`, "box", [0, 3.48, -3.72], [9.9, 0.18, 0.16], pal.trim, 0.36, 0.35, archTag, compRef),
    makeReaBg3dPrim(`varco-diorama-cornice-left-${diorama.id}`, "box", [-4.72, 3.48, 0], [0.16, 0.18, 7.9], pal.trim, 0.36, 0.35, archTag, compRef),
  ];

  if (competitor.architecturalDressingFlags.ceilingLightGrid) {
    items.push(
      makeReaBg3dPrim(`varco-diorama-light-beam-l-${diorama.id}`, "box", [-2.2, 3.46, -1.2], [2.4, 0.06, 0.36], pal.light, 0.15, 0.1, archTag, compRef),
      makeReaBg3dPrim(`varco-diorama-light-beam-r-${diorama.id}`, "box", [2.2, 3.46, -1.2], [2.4, 0.06, 0.36], pal.light, 0.15, 0.1, archTag, compRef),
    );
  }

  if (competitor.architecturalDressingFlags.windowMullionsAndBlinds) {
    items.push(
      makeReaBg3dPrim(`varco-diorama-win-glass-${diorama.id}`, "box", [-4.76, 1.95, -1.4], [0.04, 1.65, 2.6], pal.accent, 0.12, 0.3, archTag, compRef),
      makeReaBg3dPrim(`varco-diorama-win-sill-${diorama.id}`, "box", [-4.68, 1.08, -1.4], [0.18, 0.08, 2.76], pal.trim, 0.38, 0.35, archTag, compRef),
      makeReaBg3dPrim(`varco-diorama-win-mullion-${diorama.id}`, "box", [-4.73, 1.95, -1.4], [0.06, 1.68, 0.08], pal.trim, 0.38, 0.45, archTag, compRef),
    );
  }

  switch (diorama.id) {
    case "diorama_school_hallway":
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-door-${diorama.id}`, "box", [-2.4, 1.15, -3.74], [1.6, 2.2, 0.08], "#b45309", 0.5, 0.1, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-board-${diorama.id}`, "box", [1.6, 1.65, -3.74], [2.8, 1.2, 0.06], "#15803d", 0.65, 0.05, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-wainscot-${diorama.id}`, "box", [0, 0.6, -3.77], [9.6, 1.1, 0.04], "#cbd5e1", 0.55, 0.12, archTag, compRef),
      );
      break;
    case "diorama_school_rooftop":
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-penthouse-${diorama.id}`, "box", [-2.8, 1.45, -2.5], [2.8, 2.9, 2.2], "#cbd5e1", 0.62, 0.12, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-watertank-${diorama.id}`, "cylinder", [2.6, 1.6, -2.3], [1.8, 2.4, 1.8], "#0284c7", 0.38, 0.35, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-fence-${diorama.id}`, "box", [0, 1.1, 3.8], [9.6, 2.1, 0.08], "#64748b", 0.35, 0.72, archTag, compRef),
      );
      break;
    case "diorama_subway_car":
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-seat-back-${diorama.id}`, "box", [-2.2, 0.48, -3.2], [3.8, 0.52, 0.62], "#0284c7", 0.45, 0.2, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-subway-door-${diorama.id}`, "box", [2.2, 1.25, -3.72], [1.8, 2.3, 0.08], "#94a3b8", 0.25, 0.75, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-handrail-${diorama.id}`, "cylinder", [0, 2.35, -1.6], [0.06, 8.8, 0.06], "#e2e8f0", 0.2, 0.85, archTag, compRef, [0, 0, Math.PI / 2]),
      );
      break;
    case "diorama_joseon_palace_hall":
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-dais-${diorama.id}`, "box", [0, 0.28, -2.4], [4.4, 0.56, 2.4], "#7f1d1d", 0.45, 0.18, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-throne-${diorama.id}`, "box", [0, 1.15, -2.5], [1.6, 1.2, 1.1], "#dc2626", 0.35, 0.4, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-screen-${diorama.id}`, "box", [0, 1.85, -3.35], [3.6, 2.2, 0.14], "#d4af37", 0.38, 0.55, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-pillar-l-${diorama.id}`, "cylinder", [-3.2, 1.75, -2.2], [0.38, 3.5, 0.38], "#991b1b", 0.42, 0.15, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-pillar-r-${diorama.id}`, "cylinder", [3.2, 1.75, -2.2], [0.38, 3.5, 0.38], "#991b1b", 0.42, 0.15, archTag, compRef),
      );
      break;
    case "diorama_rofan_imperial_ballroom":
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-carpet-${diorama.id}`, "box", [0, 0.03, 0], [2.6, 0.04, 7.2], "#991b1b", 0.65, 0.08, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-chandelier-${diorama.id}`, "sphere", [0, 3.05, -0.5], [1.6, 0.9, 1.6], "#fef08a", 0.12, 0.75, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-col-l-${diorama.id}`, "cylinder", [-3.0, 1.75, -2.8], [0.42, 3.5, 0.42], "#fef3c7", 0.28, 0.35, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-col-r-${diorama.id}`, "cylinder", [3.0, 1.75, -2.8], [0.42, 3.5, 0.42], "#fef3c7", 0.28, 0.35, archTag, compRef),
      );
      break;
    case "diorama_hunter_boss_dungeon":
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-altar-${diorama.id}`, "cylinder", [0, 0.32, -1.6], [3.2, 0.64, 3.2], "#312e81", 0.45, 0.5, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-mana-core-${diorama.id}`, "sphere", [0, 1.65, -1.6], [1.1, 1.5, 1.1], "#a855f7", 0.1, 0.8, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-obelisk-l-${diorama.id}`, "box", [-3.2, 1.6, -2.2], [0.65, 3.2, 0.65], "#1e1b4b", 0.35, 0.65, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-obelisk-r-${diorama.id}`, "box", [3.2, 1.6, -2.2], [0.65, 3.2, 0.65], "#1e1b4b", 0.35, 0.65, archTag, compRef),
      );
      break;
    case "diorama_cyberpunk_neon_alley":
    case "diorama_pc_bang":
    case "diorama_kpop_concert_stage":
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-led-wall-${diorama.id}`, "box", [0, 1.95, -3.68], [5.4, 2.4, 0.12], "#06b6d4", 0.14, 0.65, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-neon-bar-${diorama.id}`, "box", [0, 3.15, -3.58], [6.8, 0.22, 0.16], "#ec4899", 0.12, 0.55, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-stage-deck-${diorama.id}`, "box", [0, 0.18, -1.8], [5.8, 0.36, 2.8], "#1e293b", 0.3, 0.65, archTag, compRef),
      );
      break;
    default:
      items.push(
        makeReaBg3dPrim(`varco-diorama-focal-counter-${diorama.id}`, "box", [0, 0.55, -2.6], [4.2, 1.1, 0.9], pal.trim, 0.42, 0.25, archTag, compRef),
        makeReaBg3dPrim(`varco-diorama-focal-backdrop-${diorama.id}`, "box", [0, 2.05, -3.72], [4.6, 1.6, 0.1], pal.accent, 0.32, 0.22, archTag, compRef),
      );
      break;
  }

  return items;
}

export function resolveReaDioramaSummaryKo(
  dioramaId: string,
  selectedPropIds: readonly string[],
  competitorId: StudioBg3dReaCompetitorId = "acon3d-carpenstreet",
): {
  readonly diorama: StudioAsset3dIsometricDioramaEntry;
  readonly props: readonly StudioAsset3dWebtoonPropEntry[];
  readonly competitor: StudioBg3dReaCompetitorProfile;
  readonly totalEstimatedPrimitives: number;
} {
  const diorama =
    STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.find((d) => d.id === dioramaId) ??
    STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES[0]!;
  const props = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.filter((p) => selectedPropIds.includes(p.id));
  const competitor =
    STUDIO_BG3D_REA_COMPETITOR_PROFILES.find((c) => c.id === competitorId) ??
    STUDIO_BG3D_REA_COMPETITOR_PROFILES[0]!;
  const dioramaPrimCount = buildAsset3dDioramaDetailedPrimitives(diorama, { competitorId }).length;
  const propPrimCount = props.reduce(
    (acc, p, idx) => acc + buildAsset3dPropDetailedPrimitives(p, [idx * 1.5, 0]).length,
    0,
  );
  return {
    diorama,
    props,
    competitor,
    totalEstimatedPrimitives: dioramaPrimCount + propPrimCount,
  };
}
