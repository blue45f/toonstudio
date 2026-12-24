import type { El } from "../../studio-element-model";
import type { PlotrCutCard } from "./story-beat-types";

type Segment = readonly [number, number, number, number];

/** 래스터 출력의 컷 경계 clip을 편집 가능한 선 끝점으로 보존한다. */
function clipSegment([x1, y1, x2, y2]: Segment, width: number, height: number): Segment | null {
  const dx = x2 - x1; const dy = y2 - y1;
  let start = 0; let end = 1;
  const boundaries: readonly (readonly [number, number])[] = [[-dx, x1], [dx, width - x1], [-dy, y1], [dy, height - y1]];
  for (const [p, q] of boundaries) {
    if (p === 0) { if (q < 0) return null; continue; }
    const ratio = q / p;
    if (p < 0) start = Math.max(start, ratio); else end = Math.min(end, ratio);
    if (start > end) return null;
  }
  const clampX = (value: number) => Math.max(0, Math.min(width, value));
  const clampY = (value: number) => Math.max(0, Math.min(height, value));
  return [clampX(x1 + start * dx), clampY(y1 + start * dy), clampX(x1 + end * dx), clampY(y1 + end * dy)];
}

/** story-image-export-renderer와 같은 36방향·24행 구도를 원고의 선 요소로 옮긴다. */
export function storyNativeCutEffects(cut: PlotrCutCard, pageId: string, width: number, height: number): El[] {
  if (![width, height].every((value) => Number.isFinite(value) && value > 0)) throw new RangeError("컷 효과를 배치할 원고 크기가 올바르지 않아요.");
  const elements: El[] = []; const segments: Segment[] = [];
  if (cut.effectLine === "focus" || cut.effectLine === "flash") {
    const cx = width * 0.5; const cy = height * 0.48;
    for (let index = 0; index < 36; index++) {
      const angle = index * Math.PI / 18;
      segments.push([cx + Math.cos(angle) * width * 0.28, cy + Math.sin(angle) * height * 0.28, cx + Math.cos(angle) * width, cy + Math.sin(angle) * height]);
    }
  } else if (cut.effectLine === "speed" || cut.effectLine === "fall") {
    for (let index = 0; index < 24; index++) {
      const t = (index + 0.5) / 24;
      if (cut.effectLine === "speed") {
        segments.push([0, height * t, width * (0.2 + index % 4 * 0.04), height * (t - 0.06)], [width * 0.78, height * t, width, height * (t - 0.06)]);
      } else segments.push([width * t, 0, width * (t + 0.02), height * 0.32]);
    }
  }
  for (const [index, segment] of segments.entries()) {
    const points = clipSegment(segment, width, height);
    if (points) elements.push({ id: `${pageId}-effect-${index}`, type: "draw", kind: "line", mode: "pen", points: [...points],
      stroke: "#141822", strokeWidth: Math.max(1, width / 320), opacity: 0.45, noClip: true, name: "컷 효과선", groupId: `${pageId}-effects` });
  }
  // 저장 규칙은 굵기 0인 획을 받지 않는다. 보이지 않는 선이라 굵기는 모양에 영향이 없다.
  if (cut.effectLine === "flash") elements.push({ id: `${pageId}-flash`, type: "draw", kind: "rect", mode: "pen", points: [0, 0, width, height],
    fill: "#fff7be", stroke: "transparent", strokeWidth: 1, opacity: 0.25, noClip: true, name: "플래시 빛", groupId: `${pageId}-effects` });
  if (cut.panelBorderEnabled) {
    const border = Math.max(1, Math.min(16, cut.panelBorderWidthPx));
    elements.push({ id: `${pageId}-frame`, type: "frame", x: border / 2, y: border / 2, width: Math.max(1, width - border), height: Math.max(1, height - border),
      bgColor: "transparent", stroke: "#171b25", strokeWidth: border, noClip: true, name: "컷 테두리" });
  }
  return elements;
}

/** 효과음은 대사와 별개다. 말풍선을 끈 원고에서도 텍스트와 줄바꿈을 보존한다. */
export function storyNativeCutSoundEffect(cut: PlotrCutCard, pageId: string, width: number, top: number): { readonly element: El; readonly bottom: number } | null {
  if (!cut.sfxText.trim()) return null;
  const fontSize = 32; const textWidth = width - 48;
  const lines = cut.sfxText.split("\n").reduce((total, line) => total + Math.max(1, Math.ceil([...line].length / Math.max(1, textWidth / fontSize))), 0);
  return { element: { id: `${pageId}-sfx`, type: "text", text: cut.sfxText, x: 24, y: top, width: textWidth,
    fontSize, fontStyle: "bold", fill: "#171b25", rotation: 0, lineHeight: 1.4, noClip: true, name: "효과음" }, bottom: top + lines * fontSize * 1.4 + 24 };
}
