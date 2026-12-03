/**
 * New-selection policy only. Existing documents retain their exact prop ID, color and transform.
 * Decisions are based on the rendered silhouette, not file size, triangle count or a 'Blender' name.
 * The rendering/serialization catalogue deliberately retains these definitions for compatibility.
 */
export const STUDIO_VRM_PROP_VISUAL_QUARANTINE: Readonly<Record<string, string>> = Object.freeze({
  shoulderbag: "어깨 접촉점과 스트랩 방향이 몸 안으로 묻혀 착용 품질 재검수가 필요함",
  cape: "어깨 재단과 드레이프가 없는 직사각형 평판",
  scarf: "천의 접힘 없이 굵은 링과 직사각형 막대로 표현됨",
  holster: "착용 스트랩과 수납 구조 없이 상자와 막대로 표현됨",
  belt: "납작한 벨트 대신 굵은 관으로 표현됨",
  gloves: "손가락·손바닥 형태 없이 단일 구로 표현됨",
  apron: "체형 재단·목끈 연결 없이 평판과 막대로 표현됨",
  tail: "연속된 곡선 없이 원통과 구가 떨어져 있음",
});

export function isStudioVrmPropSelectable(id: string): boolean {
  return !Object.prototype.hasOwnProperty.call(STUDIO_VRM_PROP_VISUAL_QUARANTINE, id);
}

export function studioVrmPropQualityNotice(id: string): string | null {
  return STUDIO_VRM_PROP_VISUAL_QUARANTINE[id] ?? null;
}
