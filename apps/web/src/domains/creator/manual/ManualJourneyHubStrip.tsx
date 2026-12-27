import { BookOpen } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { preserveManualReturnQuery } from "./manual-workbench-model";
import { manualArticleHref } from "./studio-manual-search";

function ManualThumb({
  src,
  alt,
  width,
  height,
  className,
}: {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly className: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span aria-hidden="true" className={`${className} grid place-items-center bg-raised text-fg-3`}>
        <BookOpen size={20} strokeWidth={1.6} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`${className} bg-raised object-cover`}
    />
  );
}

const JOURNEY_CARDS = [
  {
    id: "create",
    to: manualArticleHref("getting-started"),
    badgeKo: "만들기",
    badgeEn: "Create",
    titleKo: "첫 컷 시작 문서 열기",
    titleEn: "Open the first-panel guide",
    summaryKo: "캔버스 준비부터 브러시, 말풍선, 저장까지 따라가요.",
    summaryEn: "Walk through setup, brushes, balloons, and saving.",
    src: "/brand/atelier-editorial/about-manuscript-start.webp",
    altKo: "햇빛이 드는 화실 책상에서 원고를 시작하는 일러스트",
    altEn: "Illustration of starting a manuscript at a sunlit desk",
  },
  {
    id: "explore",
    to: "/studio/manual?view=guide",
    badgeKo: "보기",
    badgeEn: "Explore",
    titleKo: "직군 안내와 4겹 컷 분해 보기",
    titleEn: "Role guides & 4-layer panel view",
    summaryKo: "5단계 공정 흐름과 레이어 구조를 그림으로 익혀요.",
    summaryEn: "Learn the 5-stage workflow and layer stack visually.",
    src: "/brand/atelier-editorial/about-manuscript-story.webp",
    altKo: "이야기 흐름과 장면을 정리하는 원고 보드 일러스트",
    altEn: "Illustration of arranging story flow and scenes",
  },
  {
    id: "together",
    to: `${manualArticleHref("shortcuts")}#shortcut-table`,
    badgeKo: "함께하기",
    badgeEn: "Together",
    titleKo: "단축키와 작업 규칙 찾기",
    titleEn: "Shortcuts and workflow tips",
    summaryKo: "자주 쓰는 키와 협업·복구 안내를 빠르게 찾아요.",
    summaryEn: "Quickly look up keys, recovery, and team guides.",
    src: "/brand/atelier-editorial/about-manuscript-together.webp",
    altKo: "여러 창작자가 함께 원고를 검토하는 화실 일러스트",
    altEn: "Illustration of creators reviewing a manuscript together",
  },
] as const;

const STEP_PREVIEWS = [
  {
    step: "01",
    articleId: "getting-started",
    labelKo: "준비 · 문서 열기",
    labelEn: "Setup & file",
    src: "/brand/atelier-editorial/start-story-planning.webp",
    width: 1280,
    height: 720,
  },
  {
    step: "02",
    articleId: "episode-flow",
    labelKo: "콘티 · 회차 흐름",
    labelEn: "Storyboard flow",
    src: "/brand/atelier-editorial/start-cut-storyboard.webp",
    width: 1280,
    height: 720,
  },
  {
    step: "03",
    articleId: "brushes",
    labelKo: "선화 · 브러시",
    labelEn: "Line & brushes",
    src: "/brand/atelier-editorial/production-ink-stage.webp",
    width: 960,
    height: 540,
  },
  {
    step: "04",
    articleId: "save-recovery",
    labelKo: "보관 · 출고 확인",
    labelEn: "Save & checks",
    src: "/brand/atelier-editorial/flow-team-06-mobile.webp",
    width: 1280,
    height: 720,
  },
] as const;

/**
 * `/studio/manual` 첫 화면 전용 3대 핵심 여정 카드(만들기·보기·함께하기)와 4단계 그림 미리보기 스트립.
 */
export function ManualJourneyHubStrip({
  currentSearch,
  onNavigate,
}: {
  readonly currentSearch: string;
  readonly onNavigate: () => void;
}) {
  const bt = useBilingual("StudioManualPage.hub");

  return (
    <section
      aria-label={bt("핵심 여정과 단계별 미리보기", "Core journeys and step previews")}
      className="manual-no-print space-y-3"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {JOURNEY_CARDS.map((card) => (
          <Link
            key={card.id}
            to={preserveManualReturnQuery(card.to, currentSearch)}
            onClick={onNavigate}
            className="flex min-h-11 flex-col overflow-hidden rounded-2xl border border-line bg-card transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ManualThumb
              src={card.src}
              alt={bt(card.altKo, card.altEn)}
              width={1280}
              height={720}
              className="aspect-video w-full"
            />
            <span className="flex flex-1 flex-col gap-1 p-4 [word-break:keep-all]">
              <span className="text-xs font-bold text-accent">{bt(card.badgeKo, card.badgeEn)}</span>
              <strong className="text-base font-bold text-fg">{bt(card.titleKo, card.titleEn)}</strong>
              <span className="text-xs leading-5 text-fg-2">{bt(card.summaryKo, card.summaryEn)}</span>
            </span>
          </Link>
        ))}
      </div>

      <ol
        aria-label={bt("단계별 그림 미리보기", "Step-by-step visual preview")}
        className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-4"
      >
        {STEP_PREVIEWS.map((item) => (
          <li key={item.step} className="min-w-0">
            <Link
              to={preserveManualReturnQuery(manualArticleHref(item.articleId), currentSearch)}
              onClick={onNavigate}
              className="flex h-full min-h-11 flex-col gap-1.5 rounded-xl bg-panel p-2 transition-colors motion-reduce:transition-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ManualThumb
                src={item.src}
                alt={bt(item.labelKo, item.labelEn)}
                width={item.width}
                height={item.height}
                className="aspect-video w-full rounded-lg"
              />
              <span className="flex items-baseline gap-1.5 px-0.5 text-xs font-bold text-fg [word-break:keep-all]">
                <span className="shrink-0 font-display tabular-nums text-accent">{item.step}</span>
                <span className="min-w-0 break-words">{bt(item.labelKo, item.labelEn)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
