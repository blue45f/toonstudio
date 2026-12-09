import { withRouteBreadcrumb, type AppBreadcrumbItem } from "@/app/components/breadcrumb";
import { CommunityParticipationPage } from "@/domains/community/participation/CommunityParticipationPage";
import { PageIntro } from "@/shared/components/page-intro/PageIntro";

const PARTICIPATION_TRAIL: readonly AppBreadcrumbItem[] = [
  { ko: "홈", en: "Home", href: "/" },
  { ko: "커뮤니티", en: "Community", href: "/community" },
  { ko: "독자·작가 참여", en: "Reader & creator participation" },
];

/** 참여 화면의 진입 연출·이동 경로는 본문과 같은 지연 로딩 경계가 소유한다. */
export default function CommunityParticipationRoute() {
  return (
    <PageIntro variant="community">
      {withRouteBreadcrumb(PARTICIPATION_TRAIL, <CommunityParticipationPage />)}
    </PageIntro>
  );
}
