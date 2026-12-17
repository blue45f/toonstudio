import { activePublicJourney, PUBLIC_JOURNEY as DESTINATION_JOURNEY, type PublicJourneyId } from "./public-site-destinations";
import { isDiscoverPurposeRoute } from "./site-public-routes";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

export type PublicJourneyPhase = "discover" | "learn" | "resources" | "create" | "share";
const PHASE: Record<PublicJourneyId, PublicJourneyPhase> = {
  discover: "discover", learn: "learn", market: "resources", make: "create", share: "share",
};
export const PUBLIC_JOURNEY = DESTINATION_JOURNEY.map((step) => ({ ...step, id: PHASE[step.id] }));

/** Compatibility phase names share the canonical segment-boundary/alias policy. */
export function publicJourneyPhase(pathname: string): PublicJourneyPhase | undefined {
  const current = activePublicJourney(pathname);
  return current ? PHASE[current] : undefined;
}

const DESTINATIONS = {
  research: { href: "/research", phase: "discover", ko: "자료 찾기", en: "Find references" },
  learn: { href: "/learn", phase: "learn", ko: "배우기", en: "Learn" },
  resources: { href: "/market/browse", phase: "resources", ko: "소재 고르기", en: "Browse materials" },
  story: { href: "/story-lab", phase: "create", ko: "이야기 정리하기", en: "Plan a story" },
  share: { href: "/showcase", phase: "share", ko: "창작 쇼케이스", en: "Creator Showcase" },
} as const;

type DestinationKey = keyof typeof DESTINATIONS;
const NEXT: Record<PublicJourneyPhase, readonly DestinationKey[]> = {
  discover: ["research", "learn", "story"],
  learn: ["resources", "story", "share"],
  resources: ["learn", "story", "share"],
  create: ["research", "resources", "share"],
  share: ["research", "learn", "resources"],
};

/** Only real, read-only destinations; never automatically enters the editor. */
export function publicSiteNextSteps(pathname: string) {
  // 작품을 읽고 고르는 화면(찾기·랭킹·캘린더 등)에는 창작 쪽 다음 작업을 붙이지 않는다. 길은 헤더 '작품 찾기'가 맡는다.
  if (isDiscoverPurposeRoute(pathname)) return [];
  const phase = publicJourneyPhase(pathname);
  const keys: readonly DestinationKey[] = phase ? NEXT[phase] : ["research", "learn", "resources"];
  return keys.map((key) => DESTINATIONS[key]).filter((destination) => {
    const normalized = trimTrailingSlashes(pathname.toLowerCase());
    return normalized !== destination.href && !normalized.startsWith(`${destination.href}/`);
  });
}
