import { proceduralDetailPart as part, proceduralEdgedSlab, proceduralOpenFrame } from "./studio-bg3d-procedural-detail-parts";
import type { StudioBg3dProceduralStarterAsset } from "./studio-bg3d-procedural-starter-pack";

type Blueprint = Pick<StudioBg3dProceduralStarterAsset, "id" | "category" | "label" | "description" | "tags" | "bounds" | "parts">;

/** 실측 치수와 재질을 가진 조립 초안이다. 렌더·아트 검수 승인 등급은 부여하지 않는다. */
export const STUDIO_BG3D_PROCEDURAL_DETAIL_BLUEPRINTS: readonly Blueprint[] = Object.freeze([
  {
    id: "ts3d-joinery-writing-desk", category: "furniture", label: "테두리와 지지대가 있는 책상",
    description: "높이 75cm · 분리된 상판 테두리 · 네 다리와 하부 지지대 · 목재와 도장 금속",
    tags: ["desk", "joinery", "furniture", "책상", "조립 초안"], bounds: { width: 1.2, height: 0.75, depth: 0.65 },
    parts: [
      ...proceduralEdgedSlab("desktop", [0, 0.725, 0], [1.2, 0.05, 0.65], 0.018, "wood"),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => part(`leg-${x < 0 ? "left" : "right"}-${z < 0 ? "back" : "front"}`,
        "원형 지지 다리", "cylinder", [x * 0.5, 0.35, z * 0.23], [0.045, 0.7, 0.045], "painted-metal"))),
      ...[-1, 1].map((x) => part(`brace-${x < 0 ? "left" : "right"}`, "좌우 상판 지지대", "box",
        [x * 0.5, 0.66, 0], [0.04, 0.08, 0.46], "painted-metal")),
      part("rear-apron", "뒤쪽 흔들림 방지대", "box", [0, 0.66, -0.23], [0.96, 0.08, 0.04], "painted-metal"),
    ],
  },
  {
    id: "ts3d-open-frame-window", category: "opening", label: "실제 개구부가 있는 창틀",
    description: "폭 120cm 프레임 · 네 곳의 열린 틈 · 분할 멀리언과 입체 창턱",
    tags: ["window", "opening", "frame", "창틀", "조립 초안"], bounds: { width: 1.32, height: 1.33, depth: 0.2 },
    parts: [
      ...proceduralOpenFrame("frame", [0, 0.705, 0], [1.2, 1.25, 0.12], 0.07, "painted-metal"),
      part("vertical-mullion", "세로 분할대", "box", [0, 0.705, 0], [0.045, 1.11, 0.1], "painted-metal"),
      ...[-1, 1].map((side) => part(`horizontal-mullion-${side < 0 ? "left" : "right"}`, "가로 분할대", "box",
        [side * 0.27625, 0.705, 0], [0.5075, 0.045, 0.1], "painted-metal")),
      ...proceduralEdgedSlab("sill", [0, 0.04, 0], [1.32, 0.08, 0.2], 0.02, "wood"),
    ],
  },
  {
    id: "ts3d-slatted-platform-bench", category: "street", label: "틈과 등받이가 있는 벤치",
    description: "좌석 높이 45cm · 분리된 좌판과 등받이 슬랫 · 금속 지지대",
    tags: ["bench", "slats", "street", "벤치", "조립 초안"], bounds: { width: 1.6, height: 0.9, depth: 0.5025 },
    parts: [
      ...Array.from({ length: 5 }, (_, index) => part(`seat-slat-${index + 1}`, "좌판 슬랫", "box",
        [0, 0.435, -0.18 + index * 0.09], [1.6, 0.03, 0.07], "wood")),
      ...[-1, 1].flatMap((x) => [
        part(`support-${x < 0 ? "left" : "right"}`, "좌판 받침", "box", [x * 0.56, 0.4, 0], [0.05, 0.04, 0.46], "painted-metal"),
        ...[-1, 1].map((z) => part(`leg-${x < 0 ? "left" : "right"}-${z < 0 ? "back" : "front"}`, "벤치 다리", "cylinder",
          [x * 0.56, 0.19, z * 0.19], [0.045, 0.38, 0.045], "painted-metal")),
        part(`back-post-${x < 0 ? "left" : "right"}`, "등받이 지지대", "box", [x * 0.56, 0.64, -0.225], [0.045, 0.52, 0.045], "painted-metal"),
      ]),
      ...[0.58, 0.71, 0.84].map((y, index) => part(`back-slat-${index + 1}`, "등받이 슬랫", "box",
        [0, y, -0.26], [1.6, 0.09, 0.025], "wood")),
    ],
  },
]);
