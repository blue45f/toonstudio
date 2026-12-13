import { FolderKanban } from "lucide-react";
import { lazy, Suspense } from "react";

import { ProductIntentStart } from "@/domains/creator-resources/public/product-intent-start";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { PRODUCT_IDENTITY } from "@/shared/lib/product-identity";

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
  const docLocale: "ko" | "en" = language.toLowerCase().startsWith("ko") ? "ko" : "en";

  return (
    <PageEntrance variant="rise"><>
      <div className="cf-hero cf-shell">
        <StudioIntroHeroStage
          titleId="creator-hero-title"
          title={bi(PRODUCT_IDENTITY.ko.headline.join(" "), PRODUCT_IDENTITY.en.headline.join(" "))}
          lede={bi(PRODUCT_IDENTITY.ko.description, PRODUCT_IDENTITY.en.description)}
          actions={(
            <>
              <IntroPrimaryLink href="/create">{bi("새 작품 시작하기", "Start a new work")}</IntroPrimaryLink>
              <IntroSecondaryLink href="/studio" icon={FolderKanban}>{bi("내 작업 열기", "Open my work")}</IntroSecondaryLink>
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
          {bi("펜부터 내보내기까지, 하나씩 연습해요", "Practice with the editor, from pen to export")}
        </h2>
        <StudioAnnotatedTour />
      </section>

      <section id="creator-support" className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-support-title">
        <h2 id="creator-support-title" tabIndex={-1} className="mb-3 text-base font-bold text-fg">
          {bi("그리다 막힐 때", "When you need a hand")}
        </h2>
        <StudioSupportLinks />
      </section>

      <div className="cf-shell">
        <Suspense fallback={null}>
          <StudioTourDownload
            locale={docLocale}
            heading={bi("작업실 둘러보기를 문서로 내려받기", "Download the studio tour")}
            description={bi(
              "다섯 가지 연습과 소재 찾기, 협업, 도움말 링크를 PDF·DOCX·Markdown으로 받아 보세요.",
              "Save five exercises and links to assets, collaborators and help as PDF, DOCX or Markdown.",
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
