// 브러시 품질 검증기의 빈 흰 원고에서 고른 프리셋별 확정 획(03-settled).
// 같은 곡선의 제품 출력이며, 현재 원고의 색·크기·실행 엔진과 독립된 참고 이미지다.
const SAMPLE_PATHS: ReadonlyMap<string, string> = new Map([
  ["g-pen-flex", "/assets/studio/brush-samples/g-pen-flex.png"],
  ["pencil-grain", "/assets/studio/brush-samples/pencil-grain.png"],
  ["watercolor", "/assets/studio/brush-samples/watercolor.png"],
]);

export function studioBrushReferenceSample(id: string): string | undefined {
  return SAMPLE_PATHS.get(id);
}
