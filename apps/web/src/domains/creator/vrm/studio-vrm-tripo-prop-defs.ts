// Tripo 채색 소품 팩(apps/web/public/assets/3d/tripo-prop-manifest.json)의 새 안정 ID 12개.
// 칠한 텍스처라 색을 바꾸지 않고(defaultColor null), 접촉점(머리 착용점·손잡이 중심·받침면 중심)을 GLB 원점에 두었다.
// 머리 소품의 실제 착용 위치는 studio-vrm-head-surface.ts 의 실측 소켓이 정한다.

import { anchor, handAnchor } from "./studio-vrm-prop-anchors";
import type { PropDef, PropFitProfile, PropFitReference, PropGripKind, PropGripProfile } from "./studio-vrm-props";

type TripoPropBase = Omit<PropDef, "anchors" | "geometrySource" | "grip" | "fit" | "wearSocket">;
type TripoPropProfile = Pick<PropDef, "anchors" | "fit"> & { grip?: PropGripProfile };

export const TRIPO_PROP_BASES = [
  { id: "gat", label: "갓", category: "head", defaultBone: "head", defaultPosition: [0, 0.135, 0], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "사극 선비 컷. 넓은 챙이 머리 위에 얹혀요." },
  { id: "binyeo", label: "비녀", category: "head", defaultBone: "head", defaultPosition: [0, 0.065, -0.1], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "사극 쪽머리 컷. 뒷머리에 가로로 꽂혀요." },
  { id: "tiara", label: "티아라", category: "head", defaultBone: "head", defaultPosition: [0, 0.13, 0], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "공주·시상식 컷. 앞머리 위에 보석 장식이 와요." },
  { id: "strawHat", label: "밀짚모자", category: "head", defaultBone: "head", defaultPosition: [0, 0.125, 0], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "여름·바닷가 컷." },
  { id: "gradCap", label: "학사모", category: "head", defaultBone: "head", defaultPosition: [0, 0.12, 0], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "졸업식 컷. 술이 오른쪽 앞으로 늘어져요." },
  { id: "bunnyEars", label: "토끼 귀 머리띠", category: "head", defaultBone: "head", defaultPosition: [0, 0.18, 0], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "코스프레·축제 컷." },
  { id: "rose", label: "장미 한 송이", category: "hand", defaultBone: "rightHand", defaultPosition: [0.02, 0, 0], defaultRotationDeg: [0, 0, -30], defaultScale: 1, defaultColor: null, hint: "고백·이별 컷. 긴 줄기를 쥐고 꽃을 내밀어요." },
  { id: "giftBox", label: "선물 상자", category: "hand", defaultBone: "leftHand", defaultPosition: [0, 0.02, 0.02], defaultRotationDeg: [10, 0, 0], defaultScale: 1, defaultColor: null, hint: "생일·기념일 컷. 손바닥에 올려 내밀어요." },
  { id: "briefcase", label: "서류 가방", category: "hand", defaultBone: "rightHand", defaultPosition: [0.02, -0.06, 0.02], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "출근·비즈니스 컷. 손잡이를 쥐면 손 아래로 매달려요." },
  { id: "shoppingBag", label: "쇼핑백", category: "hand", defaultBone: "rightHand", defaultPosition: [0.02, -0.06, 0.02], defaultRotationDeg: [0, 0, 0], defaultScale: 1, defaultColor: null, hint: "쇼핑·데이트 컷. 끈을 쥐면 손 아래로 매달려요." },
  { id: "archeryBow", label: "활", category: "hand", defaultBone: "leftHand", defaultPosition: [0.02, 0, 0], defaultRotationDeg: [-99, 11, -14], defaultScale: 1, defaultColor: null, hint: "궁수·사극 컷. 가운데 손잡이를 쥐어요." },
  { id: "teddyBear", label: "곰 인형", category: "hand", defaultBone: "leftHand", defaultPosition: [0, 0.02, 0.02], defaultRotationDeg: [10, 0, 0], defaultScale: 1, defaultColor: null, hint: "아이·선물 컷. 손바닥에 앉혀 안아 들어요." },
] as const satisfies readonly TripoPropBase[];

export type TripoPropId = (typeof TRIPO_PROP_BASES)[number]["id"];

function grip(kind: PropGripKind, radius: number, fingerCurlDeg: number, thumbOppositionDeg: number): PropGripProfile {
  return { kind, radius, fingerCurlDeg, thumbOppositionDeg };
}

function fit(reference: PropFitReference, designReference: number, minScale: number, maxScale: number): PropFitProfile {
  return { reference, designReference, minScale, maxScale };
}

const headSurface = (maxScale = 1.45): TripoPropProfile => ({
  anchors: [anchor("surface", "surface", [0, 0, 0])],
  fit: fit("head", 0.18, 0.72, maxScale),
});

export const TRIPO_PROP_PROFILES: Readonly<Record<TripoPropId, TripoPropProfile>> = {
  gat: headSurface(),
  binyeo: headSurface(1.4),
  tiara: headSurface(),
  strawHat: headSurface(),
  gradCap: headSurface(),
  bunnyEars: headSurface(),
  rose: {
    // 꽃받침 8cm 아래, 지름 6mm 줄기의 중심선을 쥔다. 마법봉처럼 꽃이 엄지 쪽으로 나온다.
    anchors: [handAnchor("primary", "primary", [0, -0.08, 0], 0.004)],
    grip: grip("cylinder", 0.004, 56, 40),
    fit: fit("hand", 0.075, 0.7, 1.45),
  },
  giftBox: {
    anchors: [handAnchor("primary", "primary", [0, 0, 0], 0.02)],
    grip: grip("flat", 0.02, 18, 20),
    fit: fit("hand", 0.075, 0.7, 1.4),
  },
  briefcase: {
    // 손잡이 튜브 중심선이 원점이다. 의료 가방과 같이 손가락 방향(-Y)으로 매달리고 앞면(+Z)이 손등 쪽을 본다.
    anchors: [handAnchor("primary", "primary", [0, 0, 0], 0.012, [0, -1, 0], [0, 0, 1])],
    grip: grip("handle", 0.012, 60, 44),
    fit: fit("hand", 0.075, 0.72, 1.45),
  },
  shoppingBag: {
    anchors: [handAnchor("primary", "primary", [0, 0, 0], 0.01, [0, -1, 0], [0, 0, 1])],
    grip: grip("handle", 0.01, 62, 46),
    fit: fit("hand", 0.075, 0.72, 1.45),
  },
  archeryBow: {
    // 손잡이 단면(폭 3.5cm·깊이 5.4cm)의 중심. 줄(-Z)은 손목 쪽, 활 등(+Z)은 손가락 쪽을 향한다.
    anchors: [handAnchor("primary", "primary", [0.007, 0, 0], 0.017)],
    grip: grip("cylinder", 0.017, 58, 44),
    fit: fit("avatarHeight", 1.65, 0.72, 1.45),
  },
  teddyBear: {
    anchors: [handAnchor("primary", "primary", [0, 0, 0], 0.02)],
    grip: grip("flat", 0.02, 18, 20),
    fit: fit("hand", 0.075, 0.7, 1.4),
  },
};
