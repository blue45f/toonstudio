import { FolderKanban } from "lucide-react";
import { lazy, Suspense } from "react";

import { ProductIntentStart } from "@/domains/creator-resources/public/product-intent-start";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { PRODUCT_IDENTITY, resolveProductLocale } from "@/shared/lib/product-identity";

import { AboutJourneyPager, IntroPrimaryLink, IntroSecondaryLink } from "./public/intro-primitives";
import { StudioAnnotatedTour } from "./StudioAnnotatedTour";
import { StudioIntroBridge, StudioIntroClosing, StudioIntroFlow, StudioIntroHeroStage } from "./StudioIntroNarrative";
import { StudioSupportLinks } from "./StudioSupportLinks";

import "./intent-start.css";
import "./studio-tour.css";

/**
 * 문서 내려받기는 소개 서사의 첫 화면이 아니다. 내려받기 문서 원본이
 * 경쟁 비교·기술 도감까지 끌어오므로 별도 청크로 나눠, 소개가 펼쳐질 때
 * 첫 렌더를 막지 않는다.
 */
const StudioTourDownload = lazy(() =>
  import("./StudioTourDownload").then((module) => ({
    default: module.StudioTourDownload,
  })),
);

const SCOPE = "domains.marketing.CreatorHomeExperience";

export function CreatorStudioIntroduction() {
  const language = useI18n((state) => state.lang);
  const bi = useBilingualLocalizer(SCOPE);
  const identity = PRODUCT_IDENTITY[resolveProductLocale(language)];
  const docLocale: "ko" | "en" = language.toLowerCase().startsWith("ko") ? "ko" : "en";

  return (
    <PageEntrance variant="rise"><>
      <div className="cf-hero cf-shell">
        <StudioIntroHeroStage
          eyebrow={identity.category}
          titleId="creator-hero-title"
          title={identity.headline.join(" ")}
          lede={identity.description}
          actions={(
            <>
              <IntroPrimaryLink href="/studio/new">{bi("새 작품 시작하기", "Start a new work")}</IntroPrimaryLink>
              <IntroSecondaryLink href="/studio" icon={FolderKanban} className="border-white/40 bg-white/5 text-white hover:border-white/60 hover:bg-white/15 hover:text-white">{bi("내 프로젝트 열기", "Open my projects")}</IntroSecondaryLink>
            </>
          )}
        />
      </div>

      <div id="creator-start" className="cf-shell cf-home-wayfinding">
        <ProductIntentStart headingId="creator-toolkit-title" />
      </div>

      <StudioIntroFlow />
      <StudioIntroBridge />

      <section id="creator-tour" className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-tour-title">
        <h2 id="creator-tour-title" tabIndex={-1} className="mb-3 text-base font-bold text-fg">
          {bi("작업실 화면 구성 · 번호를 눌러 보세요", "Studio screen tour · tap a number")}
        </h2>
        <StudioAnnotatedTour />
      </section>

      <section id="creator-support" className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-support-title">
        <h2 id="creator-support-title" tabIndex={-1} className="mb-3 text-base font-bold text-fg">
          {bi("작품 밖으로 나가지 않고, 찾고 배우고 함께 만드세요.", "Find, learn and collaborate without leaving the work.")}
        </h2>
        <StudioSupportLinks />
      </section>

      <div className="cf-shell">
        <Suspense fallback={null}>
          <StudioTourDownload
            locale={docLocale}
            heading={bi("작업실 둘러보기를 문서로 내려받기", "Download the studio tour")}
            description={bi(
              "화면 구성 다섯 영역과 먼저 해 볼 행동, 지원 입구를 PDF·DOCX·Markdown 정리본으로 저장합니다.",
              "Save the five screen areas, what to try first in each, and the support entries as a PDF, DOCX or Markdown summary.",
            )}
          />
        </Suspense>
      </div>

      <StudioIntroClosing />

      <div className="cf-shell cf-tour-end">
        <AboutJourneyPager current="/about/studio" />
      </div>
    </></PageEntrance>
  );
}
