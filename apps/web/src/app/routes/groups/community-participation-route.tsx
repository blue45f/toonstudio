import { CommunityParticipationPage } from "@/domains/community/participation/CommunityParticipationPage";
import { PageIntro } from "@/shared/components/page-intro/PageIntro";

/** 참여 화면의 진입 연출·이동 경로는 본문과 같은 지연 로딩 경계가 소유한다. */
export default function CommunityParticipationRoute() {
  return (
    <PageIntro variant="community">
      <CommunityParticipationPage />
    </PageIntro>
  );
}
