import { useLocation } from "react-router-dom";

import { SiteNextLinks } from "./SiteNextLinks";
import { useSiteExperience } from "./site-experience-context";
import { EXPERIENCE_DESTINATIONS, nextExperienceDestinations } from "./site-experience-model";

/** 공개 탐색 화면 아래 '다음 작업' 글자 링크. 그림·체험 데모·화면 효과 단추는 두지 않는다(화면 효과는 설정에서). */
export function SiteNextSteps() {
  const { pathname } = useLocation();
  const settings = useSiteExperience();
  const ids = nextExperienceDestinations(pathname);
  if (!settings || ids.length === 0) return null;
  const links = ids.map((id) => {
    const destination = EXPERIENCE_DESTINATIONS[id];
    return { href: destination.href, ko: destination.ko[0], en: destination.en[0] };
  });
  return <SiteNextLinks key={pathname} links={links} testId="site-next-steps" />;
}
