import { Link2 } from "lucide-react";

import { DocumentReadingProgress, LegalDocOutline, LegalRelatedDocs } from "./LegalDocTools";
import { DocumentToneSurface } from "./document-tone-surface";

// copyright.* 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./copyright-i18n";

import { SectionArt } from "@/shared/components/section-art";
import { Container } from "@/shared/components/section";
import { useT } from "@/shared/lib/i18n";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CopyrightPage", ko, en);

// 저작권·콘텐츠 안내(/copyright).
export function CopyrightPage() {
  const t = useT();
  useBilingualI18nRevision();
  useDocumentTitle(bi("저작권·콘텐츠 안내", "Copyright & Content Notice"));

  const sections = [
    {
      id: "copyright-section-sources",
      title: t("copyright.section1.title"),
      body: t("copyright.section1.body"),
    },
    {
      id: "copyright-section-covers",
      title: t("copyright.section2.title"),
      body: t("copyright.section2.body"),
    },
    {
      id: "copyright-section-metrics",
      title: t("copyright.section3.title"),
      body: bi(
        "네이버 웹툰의 별점은 실제로 수집한 값입니다. 조회수와 관심수는 공개 집계가 비공개로 바뀌어 추정값(≈)으로 표기합니다. 다른 플랫폼의 평점, 조회수, 완독률 같은 일부 지표도 추정값(≈)으로 표기하고, 추정값은 따로 구분해 표시합니다.",
        "Star ratings for Naver Webtoon are actually collected values; views and interest counts are shown as estimates (≈) because public aggregation was switched off. Some metrics from other platforms — ratings, views, completion rates — are also estimates (≈), always marked clearly as such.",
      ),
    },
    {
      id: "copyright-section-rights",
      title: t("copyright.section4.title"),
      body: bi(
        "작품마다 메타데이터와 표지의 권리는 해당 플랫폼과 권리자에게 있습니다. 서비스는 이를 정보 제공과 인용 목적으로 쓰며, 출처인 플랫폼 링크를 함께 제공합니다.",
        "Rights to each work's metadata and covers belong to the respective platform and rightsholders. The service uses them for informational and quotation purposes, always with a source (platform) link.",
      ),
    },
    {
      id: "copyright-section-takedown",
      title: t("copyright.section5.title"),
      body: t("copyright.section5.body"),
    },
  ];

  return (
    <DocumentToneSurface kind="legal">
      <Container size="prose" className="py-8 sm:py-12 lg:py-16">
        <DocumentReadingProgress />
        <p className="eyebrow text-accent">COPYRIGHT</p>
        <h1 className="mt-3 text-pretty text-[clamp(1.6rem,7vw,1.875rem)] font-bold leading-tight sm:text-4xl">
          {t("copyright.title")}
        </h1>

        <SectionArt
          image="explore"
          className="mt-6 aspect-[21/9] w-full rounded-2xl border border-line object-cover"
        />

        <LegalDocOutline sections={sections.map((section) => ({ id: section.id, label: section.title }))} />

        <div className="mt-8 space-y-7 text-sm leading-relaxed text-fg-2">
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-28">
              <div className="group mb-2 flex items-start gap-2">
                <h2 className="min-w-0 text-base font-bold text-fg">{section.title}</h2>
                <a
                  href={`#${section.id}`}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-fg-3 opacity-70 transition hover:bg-panel hover:text-accent focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  aria-label={bi(`${section.title} 섹션 링크`, `Link to section: ${section.title}`)}
                  title={bi("이 섹션으로 연결", "Link to this section")}
                >
                  <Link2 size={14} aria-hidden="true" />
                </a>
              </div>
              <p>{section.body}</p>
              {section.id === "copyright-section-takedown" ? (
                <p className="mt-2">
                  <Link href="/support" className="text-accent underline underline-offset-2">
                    {t("copyright.leaveInquiry")}
                  </Link>
                </p>
              ) : null}
            </section>
          ))}
        </div>

        <LegalRelatedDocs currentHref="/copyright" />
      </Container>
    </DocumentToneSurface>
  );
}
