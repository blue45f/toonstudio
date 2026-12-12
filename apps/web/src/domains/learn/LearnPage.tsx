import { Check, Copy, Download } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useLocation } from "react-router-dom";

import { AccessibleWebtoonGuidePage } from "./AccessibleWebtoonGuidePage";
import { LearnPage as LearnContent } from "./LearnContent";
import { LearningHome, LearningPathPage } from "./LearningHome";
import { LearningClassesPage } from "./LearningClassesPage";
import { LearningClassroomPage } from "./LearningClassroomPage";
import { LearningContractChecklistPage } from "./LearningContractChecklistPage";
import { LearningResourcesPage } from "./LearningResourcesPage";
import { LearningRecordsPage } from "./LearningRecordsPage";
import { LearnSectionShell } from "./LearnSectionShell";
import { downloadLearnCurriculumRoutesCsv } from "./learn-routes-csv";
import { TracePracticePage } from "./TracePracticePage";
import { WebtoonCareerPage } from "./WebtoonCareerPage";
import { WebtoonProcessPage } from "./WebtoonProcessPage";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

import "./learning-academy.css";

const LazyLtiDeepLinkingPage = lazy(() =>
  import("./LtiDeepLinkingPage").then((m) => ({
    default: m.LtiDeepLinkingPage,
  })),
);

const LazyDirectionLearningPage = lazy(() => import("./direction/DirectionLearningPage"));

/**
 * 학습 본문 전환 — 섹션 셸(내비·배너·진행 스트립)은 LearnSectionShell이 소유하고,
 * 이 컴포넌트는 /learn/* 경로별로 어떤 화면을 본문에 넣을지만 정한다.
 */
export function LearnPage() {
  const bt = useBilingual("LearnPage");
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const location = useLocation();
  const [copyResult, setCopyResult] = useState<{ route: string; ok: boolean } | null>(null);
  const route = `${location.pathname}${location.search}${location.hash}`;
  const copied = copyResult?.route === route && copyResult.ok;
  const normalizedPath = trimTrailingSlashes(location.pathname) || "/";

  const copyCurrentLearnLink = async () => {
    const ok = await copyText(`${window.location.origin}${route}`);
    setCopyResult({ route, ok });
  };

  const isHome = normalizedPath === "/learn";
  const pathMatch = normalizedPath.match(/^\/learn\/paths\/([^/]+)$/u);
  const isLtiDeepLinking = normalizedPath === "/learn/lti/deep-linking";
  const academyPage = normalizedPath === "/learn/resources"
    ? <LearningResourcesPage />
    : normalizedPath === "/learn/classroom"
      ? <LearningClassroomPage />
      : normalizedPath === "/learn/classes"
        ? <LearningClassesPage />
        : normalizedPath === "/learn/trace"
          ? <TracePracticePage />
          : null;
  const referencePage = normalizedPath === "/learn/process"
    ? <WebtoonProcessPage />
    : normalizedPath === "/learn/careers"
      ? <WebtoonCareerPage />
      : normalizedPath === "/learn/contract-checklist"
        ? <LearningContractChecklistPage />
        : normalizedPath === "/learn/accessibility"
          ? <AccessibleWebtoonGuidePage />
          : null;

  return (
    <LearnSectionShell>
      {normalizedPath === "/learn/direction" ? (
        <Suspense fallback={<p role="status">{bt("연출 실습을 준비하고 있어요.", "Loading direction practice.")}</p>}>
          <LazyDirectionLearningPage />
        </Suspense>
      ) : isLtiDeepLinking ? (
        <Suspense fallback={<p role="status">{bt("강의 연결을 확인하고 있어요.", "Checking the course link.")}</p>}>
          <LazyLtiDeepLinkingPage />
        </Suspense>
      ) : normalizedPath === "/learn/records" ? (
        <LearningRecordsPage />
      ) : (
        academyPage ?? referencePage ?? (isHome ? <LearningHome /> : pathMatch ? <LearningPathPage pathId={pathMatch[1]} /> : <LearnContent />)
      )}
      <div className="mt-8 flex flex-wrap items-center justify-end gap-2 border-t border-line/60 pt-4 print:hidden">
        {copyResult?.route === route && !copyResult.ok ? (
          <p role="status" className="text-sm text-fg-2">
            {bt("복사하지 못했어요. 주소 표시줄에서 학습 링크를 복사하세요.", "Couldn’t copy the link. Copy it from the address bar.")}
          </p>
        ) : null}
        {/* 강의실에서 보낸 일회성 연결 주소는 공유 대상에 넣지 않는다. */}
        {!isLtiDeepLinking && (
          <button
            type="button"
            data-testid="learn-copy-route-link"
            onClick={() => void copyCurrentLearnLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? bt("학습 링크 복사됨", "Link copied") : bt("현재 학습 링크 복사", "Copy learning link")}
          </button>
        )}
        <button
          type="button"
          data-testid="learn-export-curriculum-csv"
          onClick={() => downloadLearnCurriculumRoutesCsv(locale)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Download size={14} aria-hidden="true" />
          {bt("전체 학습 목차 CSV", "Curriculum map CSV")}
        </button>
      </div>
    </LearnSectionShell>
  );
}
