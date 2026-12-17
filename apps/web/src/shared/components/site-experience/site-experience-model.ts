import { supportsSiteExperience } from "./site-experience-policy.ts";
import { trimTrailingSlashes } from "../../lib/trim-trailing-slashes.ts";

// Retain the existing public model contract while keeping shell policy lightweight.
export { EXPERIENCE_MODE_KEY, parseExperienceMode, supportsSiteExperience, type ExperienceMode, type ExperienceLocale } from "./site-experience-policy.ts";

export const EXPERIENCE_DESTINATIONS = {
  discover: { href: "/discover", icon: "discover", ko: ["작품 찾기", "읽을 작품을 찾아요."], en: ["Find stories", "Find something to read."] },
  research: { href: "/research", icon: "research", ko: ["자료 찾기", "출처가 있는 참고 자료를 찾아요."], en: ["Find references", "Find sourced reference material."] },
  learn: { href: "/learn", icon: "learn", ko: ["배우기", "도구와 그리는 방법을 익혀요."], en: ["Learn", "Learn the tools and techniques."] },
  market: { href: "/market", icon: "market", ko: ["소재 고르기", "소재와 사용 조건을 확인해요."], en: ["Browse materials", "Check assets and their usage terms."] },
  showcase: { href: "/showcase", icon: "showcase", ko: ["창작 쇼케이스", "다른 창작자의 작품을 봐요."], en: ["Creator showcase", "See other creators' work."] },
  community: { href: "/community", icon: "community", ko: ["커뮤니티", "질문과 작업 이야기를 나눠요."], en: ["Community", "Ask questions and talk about your work."] },
  calendar: { href: "/calendar", icon: "calendar", ko: ["연재 캘린더", "요일별 연재 작품을 봐요."], en: ["Release calendar", "See series by weekday."] },
  library: { href: "/library", icon: "library", ko: ["내 서재", "저장한 작품을 이어 봐요."], en: ["My library", "Continue your saved stories."] },
} as const;

export type ExperienceDestinationId = keyof typeof EXPERIENCE_DESTINATIONS;

/** Exact allow-list destinations only: no arbitrary return URLs, IDs or queries. */
export function experienceDestinationForHref(href: string) {
  return Object.values(EXPERIENCE_DESTINATIONS).find((destination) => destination.href === href);
}

export function nextExperienceDestinations(pathname: string): ExperienceDestinationId[] {
  const path = trimTrailingSlashes(pathname).toLowerCase() || "/";
  if (!supportsSiteExperience(path)) return [];
  // Do not interrupt purchasing, publishing, settings, authentication or reading.
  if (/^\/(?:me|my|settings|login|register|auth|play|fortune)(?:\/|$)/u.test(path)
    || /^\/market\/(?:publish|manage|checkout|library|wishlist)(?:\/|$)/u.test(path)
    || /^\/(?:create|showcase)\/(?:promo|work|series)(?:\/|$)/u.test(path)
    || /^\/create\/(?!challenges(?:\/|$))/u.test(path)
    || /^\/(?:terms|privacy|copyright)(?:\/|$)/u.test(path)) return [];
  let ids: ExperienceDestinationId[];
  if (/^\/(?:learn|help|guide)(?:\/|$)/u.test(path)) ids = ["research", "market", "showcase"];
  else if (/^\/(?:research|references|insights|now|opportunities|market)(?:\/|$)/u.test(path)) ids = ["learn", "showcase", "community"];
  else if (/^\/(?:showcase|create|community|reviews|pencafe)(?:\/|$)/u.test(path)) ids = ["discover", "learn", "market"];
  else if (path === "/library") ids = ["calendar", "discover", "showcase"];
  else if (/^\/(?:discover|search|ranking|calendar|explore|recommend|random|tags|authors|author|title|compare)(?:\/|$)/u.test(path)) ids = ["research", "library", "learn"];
  else if (["/", "/make", "/about", "/about/data", "/contact", "/support", "/sitemap", "/news", "/now", "/insights", "/opportunities"].includes(path)) ids = ["discover", "learn", "showcase"];
  else return [];
  return ids.filter((id) => EXPERIENCE_DESTINATIONS[id].href !== path);
}
