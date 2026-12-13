import type { Bi } from "@/shared/components/manuscript/core/print-types";
import { plateForPath } from "@/shared/components/manuscript/core/route-plate";
import { EditorProofBase } from "@/shared/components/manuscript/structure/proof-bases/editor";
import type { EditorProofSpot } from "@/shared/components/manuscript/structure/proof-bases/editor-geometry";
import { EDITOR_PROOF_SPOTS, EDITOR_PROOF_VIEWBOX } from "@/shared/components/manuscript/structure/proof-bases/editor-geometry";
import type { ProofPin } from "@/shared/components/manuscript/structure/ProofSheet";
import { ProofSheet } from "@/shared/components/manuscript/structure/ProofSheet";

interface BridgeSpot {
  readonly spot: EditorProofSpot;
  readonly href: string;
  readonly label: Bi;
  readonly side: ProofPin["side"];
  readonly slotY: number;
}

/**
 * 소개 쪽 "한 작품 안에서" 다섯 갈래 — 작업실 화면 한 장에 번호 핀을 꽂고 이름표를 목적지 링크로 단다.
 * 핀과 바탕 면의 판은 목적지 구역의 판(길찾기 색)이다.
 */
const BRIDGE_SPOTS: readonly BridgeSpot[] = [
  { spot: "brush", href: "/studio/canvas", label: { ko: "펜으로 그리기", en: "Draw with a pen" }, side: "left", slotY: 120 },
  { spot: "model", href: "/studio/assets/characters/new", label: { ko: "캐릭터 만들기", en: "Create a character" }, side: "left", slotY: 290 },
  { spot: "review", href: "/production", label: { ko: "연재 관리", en: "Manage series" }, side: "right", slotY: 392 },
  { spot: "space", href: "/studio/space", label: { ko: "가상 스튜디오", en: "Virtual studio" }, side: "left", slotY: 432 },
  { spot: "assist", href: "/studio/ai-lab", label: { ko: "AI 도우미", en: "AI tools" }, side: "right", slotY: 204 },
];

const PINS: readonly ProofPin[] = BRIDGE_SPOTS.map((item, index) => {
  const [x, y] = EDITOR_PROOF_SPOTS[item.spot];
  return { n: index + 1, x, y, label: item.label, href: item.href, side: item.side, slotY: item.slotY, plate: plateForPath(item.href) };
});

const TONES = Object.fromEntries(BRIDGE_SPOTS.map((item) => [item.spot, plateForPath(item.href)])) as Record<EditorProofSpot, ReturnType<typeof plateForPath>>;

export function StudioIntroProof() {
  return (
    <ProofSheet
      base={<EditorProofBase plate="vermilion" tones={TONES} />}
      viewBox={EDITOR_PROOF_VIEWBOX}
      pins={PINS}
      plate="vermilion"
      label={{ ko: "작업별 바로가기 다섯 곳", en: "Five paths marked on one studio screen" }}
    />
  );
}
