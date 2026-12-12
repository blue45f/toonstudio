import { trimTrailingSlashes } from "./trim-trailing-slashes";

/** 홈·팀·작품 목록에 직접 들어왔을 때만 안내한다. 복귀·공유 주소와 편집기에서는 작업을 가리지 않는다. */
const CREATOR_ONBOARDING_ENTRY_PATHS: ReadonlySet<string> = new Set(["/studio", "/home", "/team"]);

export function isCreatorOnboardingEntry(pathname: string, search = ""): boolean {
  if (search) return false;
  return CREATOR_ONBOARDING_ENTRY_PATHS.has(trimTrailingSlashes(pathname));
}
