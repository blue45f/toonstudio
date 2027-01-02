import { Clapperboard, FolderKanban, Plus } from "lucide-react";
import { Suspense, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

import { ProductIntentStart } from "@/domains/creator-resources/public/product-intent-start";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { PRODUCT_IDENTITY } from "@/shared/lib/product-identity";

import { creatorSectionFromHash } from "./creator-home-navigation";
import { AboutJourneyPager } from "./public/intro-primitives";
import { StageCutBuilder } from "./public/stage-cut-builder";
import { StudioAnnotatedTour } from "./StudioAnnotatedTour";
import { StudioIntroBridge, StudioIntroClosing, StudioIntroFlow } from "./StudioIntroNarrative";
import { StudioSupportLinks } from "./StudioSupportLinks";

import "./intent-start.css";
import "./studio-tour.css";

/**
 * 문서 내려받기는 소개 서사의 첫 화면이 아니다. 내려받기 문서 원본이
 * 경쟁 비교·기술 도감까지 끌어오므로 별도 청크로 나눠, 소개가 펼쳐질 때
 * 첫 렌더를 막지 않는다.
 */
const StudioTourDownload = lazyRetry(() =>
  import("./StudioTourDownload").then((module) => ({
    default: module.StudioTourDownload,
  })),
  "StudioTourDownload",
);

const SCOPE = "domains.marketing.CreatorHomeExperience";
/** Public section links retain their known heading (including legacy aliases). */
const DISCLOSURE_ANCHORS = new Set(["#creator-tour", "#creator-tour-title", "#creator-closing"]);
const DISCLOSURE_HEADINGS = new Set([
  "creator-toolkit-title", "creator-process-title", "creator-bridge-title",
  "creator-support-title", "creator-closing-title",
]);

export function CreatorStudioIntroduction() {
  const language = useI18n((state) => state.lang);
  const bi = useBilingualLocalizer(SCOPE);
  const docLocale: "ko" | "en" = language.toLowerCase().startsWith("ko") ? "ko" : "en";

  const { hash } = useLocation();
  const disclosure = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    const section = creatorSectionFromHash(hash);
    if (disclosure.current && (DISCLOSURE_ANCHORS.has(hash) ||
      (section && DISCLOSURE_HEADINGS.has(section.headingId)))) {
      disclosure.current.open = true;
    }
  }, [hash]);

  return (
    <PageEntrance variant="rise"><>
      <div className="cf-shell stage-cut-shell">
        <StageCutBuilder
          titleId="creator-hero-title"
          title={bi(PRODUCT_IDENTITY.ko.headline.join(" "), PRODUCT_IDENTITY.en.headline.join(" "))}
          more={[
            { label: bi("새 작품", "New work"), to: "/create", icon: Plus },
            { label: bi("내 작업", "My work"), to: "/studio", icon: FolderKanban },
            { label: bi("제품 투어", "Product tour"), to: "/product-tour", icon: Clapperboard },
          ]}
        />
      </div>

      {/* 시작 방법·제작 흐름·연습·도움·문서는 한 번 눌러 펼친다. 순서와 주소(#creator-*)는 그대로다. */}
      <details className="stage-cut-more" ref={disclosure}>
        <summary className="cf-shell stage-cut-more__summary">{bi("연습·도움", "Practice & help")}</summary>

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
                "다섯 가지 연습과 소재 마켓, 협업, 도움말 링크를 PDF·DOCX·Markdown으로 받아 보세요.",
                "Save five exercises and links to assets, collaborators and help as PDF, DOCX or Markdown.",
              )}
            />
          </Suspense>
        </div>

        <StudioIntroClosing />
      </details>

      <div className="cf-shell cf-tour-end">
        <AboutJourneyPager current="/about/studio" />
      </div>
    </></PageEntrance>
  );
}
