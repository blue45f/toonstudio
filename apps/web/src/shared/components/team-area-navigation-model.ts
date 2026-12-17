import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

export type TeamAreaSection = "overview" | "people" | "recruiting";

export interface TeamAreaDestination {
  readonly id: TeamAreaSection;
  readonly href: string;
  /** [한국어, English] 짧은 이름. */
  readonly label: readonly [string, string];
}

export const TEAM_AREA_DESTINATIONS: readonly TeamAreaDestination[] = [
  { id: "overview", href: "/team", label: ["협업 홈", "Team home"] },
  { id: "people", href: "/team/people", label: ["사람·권한", "People"] },
  { id: "recruiting", href: "/team/recruiting", label: ["인재·지원", "Hiring"] },
] as const;

function normalizePathname(pathname: string): string {
  const normalized = trimTrailingSlashes(pathname);
  return normalized || "/";
}

export function teamAreaSectionForPath(pathname: string): TeamAreaSection {
  const normalized = normalizePathname(pathname);
  if (
    normalized === "/team/recruiting"
    || normalized.startsWith("/team/recruiting/")
    || normalized === "/collaborate/workspace"
  ) return "recruiting";
  if (
    normalized === "/team/people"
    || normalized.startsWith("/team/people/")
    || normalized === "/production/workspaces"
    || normalized.startsWith("/production/workspaces/")
  ) return "people";
  return "overview";
}
