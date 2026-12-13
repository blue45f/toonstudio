import { canonicalSitePath } from "@/shared/lib/site-route-authority";

/** 개인 원고와 연재 일정을 분리한다. 선택한 작품 안의 편집 작업은 내 작업에 남긴다. */
export function isSeriesManagementPath(pathname: string): boolean {
  const path = canonicalSitePath(pathname);
  return ["/production", "/publish", "/studio/publish", "/studio/growth", "/collaborate", "/team"]
    .some((prefix) => path === prefix || path.startsWith(prefix + "/"));
}
