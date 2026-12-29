import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { STUDIO_DISCOVERY_ROUTE_IDS, studioRouteRegistration } from "../workspace/route-registry";

/** "도구 모음" 맨 아래의 전문 도구 목록. 통합 검색과 더보기에 없는 경로라서 여기가 들어가는 길이다. */
export function StudioProjectLibrarySpecialistTools() {
  const bt = useBilingual("StudioProjectLibrarySpecialistTools");
  return (
    <section aria-labelledby="studio-library-specialist-tools-title" data-studio-specialist-tools="true" className="studio-library-specialist-tools">
      <h2 id="studio-library-specialist-tools-title">{bt("전문 도구", "Specialist tools")}</h2>
      <nav aria-label={bt("전문 도구", "Specialist tools")}>
        {STUDIO_DISCOVERY_ROUTE_IDS.map((id) => {
          const route = studioRouteRegistration(id);
          const label = id === "ai-lab" ? bt("외부 AI 연결", "Connect external AI") : bt(route.titleKo, route.titleEn);
          return <Link key={id} href={route.pattern}>{label}</Link>;
        })}
        <Link href="/read/spatial">{bt("공간 웹툰 감상", "Read spatial webtoons")}</Link>
      </nav>
    </section>
  );
}
