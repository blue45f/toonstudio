import type { BgPrimitiveKind } from "../workspace/background-3d-metadata";

type Vec3 = readonly [number, number, number];

export interface StudioMarketplaceOfficial3dPart {
  readonly id: string;
  readonly name: string;
  readonly kind: BgPrimitiveKind;
  readonly position: Vec3;
  readonly rotation: Vec3;
  readonly scale: Vec3;
  readonly color: string;
}

export interface StudioMarketplaceOfficial3dBlueprint {
  readonly runtimeRef: string;
  readonly name: string;
  readonly cameraPosition: Vec3;
  readonly parts: readonly StudioMarketplaceOfficial3dPart[];
}

function part(
  id: string,
  name: string,
  kind: BgPrimitiveKind,
  position: Vec3,
  scale: Vec3,
  color: string,
  rotation: Vec3 = [0, 0, 0],
): StudioMarketplaceOfficial3dPart {
  return Object.freeze({
    id,
    name,
    kind,
    position: Object.freeze([...position]) as Vec3,
    rotation: Object.freeze([...rotation]) as Vec3,
    scale: Object.freeze([...scale]) as Vec3,
    color,
  });
}

const OFFICIAL_3D_BLUEPRINTS: readonly StudioMarketplaceOfficial3dBlueprint[] = Object.freeze([
  // e0000001-0000-4000-8000-000000000004: 판타지 롱소드 & 방패 (3D 무기)
  Object.freeze({
    runtimeRef: "knight-longsword-model",
    name: "판타지 롱소드 & 방패 (3D 무기)",
    cameraPosition: Object.freeze([1.8, 1.15, 2.4]) as Vec3,
    parts: Object.freeze([
      part("display-stand", "무기 거치대", "box", [0, 0.04, 0], [1.45, 0.08, 0.56], "#4a382b"),
      // 롱소드 (오른쪽 수직 거치)
      part("sword-pommel", "검 포멜", "sphere", [0.36, 0.14, 0], [0.11, 0.11, 0.11], "#cfa648"),
      part("sword-grip", "가죽 손잡이", "cylinder", [0.36, 0.3, 0], [0.11, 0.24, 0.11], "#4e3322"),
      part("sword-guard", "크로스가드", "box", [0.36, 0.44, 0], [0.38, 0.055, 0.06], "#cfa648"),
      part("sword-guard-left", "가드 왼 장식", "sphere", [0.17, 0.44, 0], [0.075, 0.075, 0.075], "#e0bd62"),
      part("sword-guard-right", "가드 오른 장식", "sphere", [0.55, 0.44, 0], [0.075, 0.075, 0.075], "#e0bd62"),
      part("sword-blade", "롱소드 검신", "box", [0.36, 0.94, 0], [0.09, 0.96, 0.025], "#cdd6df"),
      part("sword-fuller", "검신 혈조", "box", [0.36, 0.88, 0], [0.028, 0.72, 0.032], "#98a6b5"),
      part("sword-tip", "검끝", "pyramid", [0.36, 1.5, 0], [0.095, 0.18, 0.032], "#dce4ec"),
      // 기사단 방패 (왼쪽 살짝 기울여 거치)
      part("shield-cradle", "방패 받침", "box", [-0.32, 0.11, 0.02], [0.42, 0.08, 0.24], "#3d2f24"),
      part("shield-body", "기사단 원형 방패", "cylinder", [-0.32, 0.54, 0], [1.22, 0.06, 1.22], "#2c4669", [Math.PI / 2 - 0.12, 0.18, 0]),
      part("shield-rim", "방패 금장 테두리", "torus", [-0.32, 0.54, 0.03], [0.92, 0.92, 0.35], "#c9a045", [-0.12, 0.18, 0]),
      part("shield-cross-v", "방패 세로 문장", "box", [-0.32, 0.54, 0.04], [0.07, 0.62, 0.025], "#e0bd62", [-0.12, 0.18, 0]),
      part("shield-cross-h", "방패 가로 문장", "box", [-0.32, 0.54, 0.04], [0.62, 0.07, 0.025], "#e0bd62", [-0.12, 0.18, 0]),
      part("shield-boss", "방패 중앙 돌기", "sphere", [-0.31, 0.54, 0.06], [0.16, 0.16, 0.09], "#d7b056"),
    ]),
  }),

  // e0000001-0000-4000-8000-000000000005: 현대 스마트폰 & 태블릿 세트 (3D 소품)
  Object.freeze({
    runtimeRef: "smart-device-bundle",
    name: "현대 스마트폰 & 태블릿 세트 (3D 소품)",
    cameraPosition: Object.freeze([1.15, 0.85, 1.55]) as Vec3,
    parts: Object.freeze([
      part("desk-mat", "데스크 매트", "box", [0, 0.01, 0], [1.15, 0.02, 0.68], "#ded8ce"),
      // 태블릿 + 스탠드 (왼쪽)
      part("tablet-stand-base", "태블릿 받침대", "box", [-0.18, 0.035, -0.04], [0.34, 0.03, 0.24], "#475569"),
      part("tablet-stand-arm", "태블릿 지지대", "box", [-0.18, 0.16, -0.1], [0.14, 0.24, 0.03], "#64748b", [-0.32, 0, 0]),
      part("tablet-chassis", "태블릿 본체", "box", [-0.18, 0.22, -0.02], [0.56, 0.36, 0.024], "#1e293b", [-0.26, 0.08, 0]),
      part("tablet-screen", "태블릿 화면", "box", [-0.18, 0.22, -0.005], [0.52, 0.32, 0.008], "#bae6fd", [-0.26, 0.08, 0]),
      part("tablet-toolbar", "드로잉 툴바", "box", [-0.18, 0.355, -0.038], [0.48, 0.032, 0.01], "#38bdf8", [-0.26, 0.08, 0]),
      // 스마트폰 + 크래들 (오른쪽)
      part("phone-stand", "스마트폰 거치대", "box", [0.3, 0.04, 0.04], [0.14, 0.04, 0.14], "#475569"),
      part("phone-chassis", "스마트폰 본체", "box", [0.3, 0.165, 0.04], [0.125, 0.25, 0.018], "#0f172a", [-0.2, -0.18, 0]),
      part("phone-screen", "스마트폰 화면", "box", [0.298, 0.165, 0.052], [0.112, 0.232, 0.006], "#93c5fd", [-0.2, -0.18, 0]),
      part("phone-camera", "후면 카메라 섬", "box", [0.322, 0.24, 0.016], [0.045, 0.06, 0.012], "#334155", [-0.2, -0.18, 0]),
      // 스타일러스 펜 (앞쪽 수평 배치)
      part("stylus-body", "스타일러스 펜대", "cylinder", [0.04, 0.032, 0.22], [0.036, 0.34, 0.036], "#f8fafc", [0, 0.12, Math.PI / 2]),
      part("stylus-nib", "스타일러스 펜촉", "cone", [-0.15, 0.032, 0.244], [0.03, 0.055, 0.03], "#334155", [0, 0.12, Math.PI / 2]),
      part("stylus-button", "펜 사이드 버튼", "box", [-0.04, 0.044, 0.23], [0.045, 0.008, 0.012], "#94a3b8", [0, 0.12, 0]),
    ]),
  }),

  // e0000001-0000-4000-8000-000000000006: 로판 엔틱 티테이블 & 찻잔 (3D 소품)
  Object.freeze({
    runtimeRef: "antique-tea-table-and-cup",
    name: "로판 엔틱 티테이블 & 찻잔 (3D 소품)",
    cameraPosition: Object.freeze([1.85, 1.45, 2.35]) as Vec3,
    parts: Object.freeze([
      // 엔틱 원형 티테이블
      part("table-base", "엔틱 원형 받침", "cylinder", [0, 0.04, 0], [0.95, 0.08, 0.95], "#5d3a20"),
      part("table-pedestal", "조각 중앙 기둥", "cylinder", [0, 0.38, 0], [0.24, 0.62, 0.24], "#6e4627"),
      part("table-collar", "기둥 장식 구", "sphere", [0, 0.42, 0], [0.2, 0.16, 0.2], "#8f6138"),
      part("table-top", "대리석 원형 상판", "cylinder", [0, 0.72, 0], [1.95, 0.06, 1.95], "#f6f0e4"),
      part("table-gold-trim", "금장 상판 테두리", "torus", [0, 0.72, 0], [1.48, 1.48, 0.26], "#d4af37", [Math.PI / 2, 0, 0]),
      // 로얄 본차이나 티포트
      part("teapot-body", "본차이나 티포트", "sphere", [-0.22, 0.85, -0.06], [0.24, 0.21, 0.24], "#fffdf6"),
      part("teapot-lid", "티포트 금장 뚜껑", "cone", [-0.22, 0.98, -0.06], [0.14, 0.08, 0.14], "#d4af37"),
      part("teapot-spout", "티포트 주둥이", "cylinder", [-0.09, 0.86, -0.06], [0.06, 0.16, 0.06], "#fffbeb", [0, 0, -0.85]),
      part("teapot-handle", "티포트 손잡이", "torus", [-0.34, 0.86, -0.06], [0.16, 0.18, 0.12], "#d4af37"),
      // 찻잔 & 받침접시
      part("saucer", "찻잔 받침접시", "cylinder", [0.16, 0.76, 0.18], [0.36, 0.02, 0.36], "#fffbeb"),
      part("teacup", "로얄 찻잔", "cylinder", [0.16, 0.81, 0.18], [0.21, 0.09, 0.21], "#fffdf6"),
      part("teacup-handle", "찻잔 금장 손잡이", "torus", [0.23, 0.815, 0.18], [0.09, 0.1, 0.08], "#d4af37"),
      // 2단 디저트 트레이
      part("stand-stem", "디저트 스탠드 기둥", "cylinder", [0.18, 0.9, -0.18], [0.05, 0.3, 0.05], "#d4af37"),
      part("stand-tier-low", "하단 디저트 접시", "cylinder", [0.18, 0.8, -0.18], [0.48, 0.02, 0.48], "#fdf6e3"),
      part("stand-tier-high", "상단 디저트 접시", "cylinder", [0.18, 0.97, -0.18], [0.34, 0.02, 0.34], "#fdf6e3"),
      part("dessert-macaron-a", "로즈 마카롱", "sphere", [0.13, 0.835, -0.16], [0.075, 0.045, 0.075], "#f48fb1"),
      part("dessert-macaron-b", "레몬 마카롱", "sphere", [0.22, 1.0, -0.18], [0.07, 0.045, 0.07], "#fde68a"),
    ]),
  }),

  // e0000002-0000-4000-8000-000000000004: 고즈넉한 조선 한옥 사랑채 (3D 프리셋)
  Object.freeze({
    runtimeRef: "procedural-joseon-hanok",
    name: "고즈넉한 조선 한옥 사랑채 (3D 프리셋)",
    cameraPosition: Object.freeze([6.4, 4.1, 8.2]) as Vec3,
    parts: Object.freeze([
      // 화강암 기단 & 대청마루
      part("stone-stylobate", "화강암 기단", "box", [0, 0.18, 0], [6.8, 0.36, 5.2], "#8f8d88"),
      part("daecheong-floor", "대청마루", "box", [0, 0.41, 0.25], [6.4, 0.1, 4.7], "#a87646"),
      part("veranda-step", "댓돌 디딤석", "box", [0, 0.12, 2.82], [2.4, 0.24, 0.56], "#9d9b95"),
      // 전통 목재 기둥 4주 & 대들보
      part("pillar-fl", "앞 왼쪽 기둥", "box", [-2.85, 1.76, 1.85], [0.24, 2.6, 0.24], "#4d3221"),
      part("pillar-fr", "앞 오른쪽 기둥", "box", [2.85, 1.76, 1.85], [0.24, 2.6, 0.24], "#4d3221"),
      part("pillar-bl", "뒤 왼쪽 기둥", "box", [-2.85, 1.76, -2.05], [0.24, 2.6, 0.24], "#4d3221"),
      part("pillar-br", "뒤 오른쪽 기둥", "box", [2.85, 1.76, -2.05], [0.24, 2.6, 0.24], "#4d3221"),
      part("beam-front", "앞 도리 들보", "box", [0, 3.04, 1.85], [6.2, 0.22, 0.26], "#5c3b27"),
      // 회벽 + 창호지 격자 미닫이문
      part("back-plaster-wall", "사랑채 회벽", "box", [0, 1.74, -2.1], [5.8, 2.58, 0.14], "#e8e0d2"),
      part("side-plaster-wall", "측면 회벽", "box", [-2.9, 1.74, -0.1], [0.14, 2.58, 4.0], "#dfd6c7"),
      part("changhoji-left", "창호지 문 왼쪽", "box", [-0.95, 1.54, -1.96], [1.65, 1.95, 0.05], "#f5f0e2"),
      part("changhoji-right", "창호지 문 오른쪽", "box", [0.95, 1.54, -1.96], [1.65, 1.95, 0.05], "#f5f0e2"),
      part("lattice-center", "창호 문틀 중앙살", "box", [0, 1.54, -1.92], [0.09, 2.02, 0.07], "#6b4424"),
      part("lattice-h-top", "창호 가로살 상", "box", [0, 2.0, -1.92], [3.35, 0.06, 0.06], "#6b4424"),
      part("lattice-h-mid", "창호 가로살 중", "box", [0, 1.54, -1.92], [3.35, 0.06, 0.06], "#6b4424"),
      part("lattice-h-low", "창호 가로살 하", "box", [0, 1.08, -1.92], [3.35, 0.06, 0.06], "#6b4424"),
      // 전통 기와 처마 지붕 & 서까래
      part("eaves-rafters", "처마 서까래 목부", "box", [0, 3.24, 0.1], [7.4, 0.18, 5.4], "#6c4629"),
      part("giwa-roof-front", "기와 지붕 앞 경사", "box", [0, 3.74, 1.38], [7.9, 0.22, 3.3], "#353a42", [0.34, 0, 0]),
      part("giwa-roof-back", "기와 지붕 뒤 경사", "box", [0, 3.74, -1.26], [7.9, 0.22, 3.3], "#353a42", [-0.34, 0, 0]),
      part("giwa-ridge", "기와 용마루", "box", [0, 4.3, 0.06], [7.95, 0.28, 0.34], "#262a31"),
      // 사랑방 실내 소반 & 방석
      part("soban-top", "조선 소반 상판", "box", [0.15, 0.78, -0.35], [0.95, 0.06, 0.65], "#6b4225"),
      part("soban-legs", "소반 다리 받침", "box", [0.15, 0.61, -0.35], [0.76, 0.28, 0.52], "#58351d"),
      part("floor-cushion", "비단 방석", "box", [0.15, 0.51, 0.45], [0.74, 0.09, 0.74], "#8f383a"),
    ]),
  }),
]);

export function findStudioMarketplaceOfficial3dBlueprint(
  runtimeRef: string,
): StudioMarketplaceOfficial3dBlueprint | null {
  return OFFICIAL_3D_BLUEPRINTS.find((entry) => entry.runtimeRef === runtimeRef) ?? null;
}
