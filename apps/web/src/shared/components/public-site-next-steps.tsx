import { SiteNextLinks } from "./site-experience/SiteNextLinks";
import { publicSiteNextSteps } from "./public-site-pathways";
import { supportsPublicSiteOnwardJourney } from "./site-public-routes";

/** 현재 화면에서 이어지는 다음 작업을 글자 링크 두세 개로 안내한다. 다음 작업이 없는 화면은 그리지 않는다. */
export function PublicSiteNextSteps({ pathname }: { pathname: string }) {
  if (!supportsPublicSiteOnwardJourney(pathname)) return null;
  const links = publicSiteNextSteps(pathname).map(({ href, ko, en }) => ({ href, ko, en }));
  return <SiteNextLinks key={pathname} links={links} testId="public-site-next" />;
}

/**
 * AppShell이 지연 로드하는 이름. 작업실 체험 데모는 홈(자체 도구 소개 칸)에만 두고
 * 다른 공개 화면에는 다음 작업 링크만 남긴다.
 */
export function PublicSiteAtelierJourney({ pathname }: { pathname: string }) {
  return <PublicSiteNextSteps pathname={pathname} />;
}
