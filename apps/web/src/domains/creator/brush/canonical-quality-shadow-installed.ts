/**
 * 붓 품질 비교(quality shadow)가 켜져 있는지만 아는 자리. 켜는 곳은 시험과 진단뿐이라 제품에서는 늘 꺼져 있다.
 * 비교 코드는 백 KB가 넘으므로, 획을 마칠 때 이 값만 보고 켜져 있을 때만 불러온다.
 */
let installed = false;

export function hasStudioCanonicalVNextQualityShadowRuntime(): boolean {
  return installed;
}

/** 비교 코드가 켜고 끌 때만 부른다. */
export function markStudioCanonicalVNextQualityShadowRuntime(next: boolean): void {
  installed = next;
}
