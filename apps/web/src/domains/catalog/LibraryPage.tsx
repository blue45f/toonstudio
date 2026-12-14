import "./catalog-page-controls.css";
import { BookOpenText, Check, ChevronDown, Library, Link2, ListChecks } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { LibraryDiaryTab } from "@/domains/engagement/public/LibraryDiaryTab";
import { useEngagement } from "@/domains/engagement/public/engagement-store";
import { LibraryView } from "@/shared/components/library-view";
import { LibraryReadingMomentumBar } from "./discovery-ribbons/LibraryReadingMomentumBar";
import { MySpaceModuleChrome } from "@/shared/components/my-space-module-chrome";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { spectrumGradient } from "@/shared/lib/genre-color";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useApp } from "@/shared/lib/store";
import { StorageDiagram } from "@/shared/components/manuscript/structure/StorageDiagram";

const TABS = ["shelf", "rated", "diary", "alerts", "taste", "collections"] as const;

const READING_SPECTRUM_GENRES = ["로맨스", "액션", "일상", "판타지", "미스터리"] as const;

const JOURNEY_STEPS = [
  {
    domain: "character" as const,
    iconSrc: "/brand/toonstudio-premium-icons/space.webp",
    label: ["서재에 모으기", "Save to library"],
    desc: ["관심 작품 저장·평가", "Save and rate stories"],
    href: "/library",
  },
  {
    domain: "3d" as const,
    iconSrc: "/brand/toonstudio-premium-icons/ai-director.webp",
    label: ["취향 분석", "Taste analysis"],
    desc: ["내 취향 분포 보기", "See what you tend to like"],
    href: "/library?tab=taste",
  },
  {
    domain: "market" as const,
    iconSrc: "/brand/toonstudio-premium-icons/community.webp",
    label: ["맞춤 추천", "Recommendations"],
    desc: ["취향에 맞는 다음 작품", "What to read next"],
    href: "/recommend",
  },
] as const;

/** 저장 위치 도식의 칸별 몫(로그인했을 때 기준). 로그인 전에는 계정 몫도 이 브라우저에 있다. */
const LIBRARY_STORAGE_HOLDS = {
  browser: [{ ko: "감상 일기", en: "Diary" }, { ko: "기기 기록", en: "Device history" }],
  account: [{ ko: "서재", en: "Shelf" }, { ko: "평가", en: "Ratings" }, { ko: "컬렉션", en: "Collections" }],
} as const;

export function LibraryPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("LibraryPage");
  const [searchParams] = useSearchParams();
  const tab = TABS.find((entry) => entry === searchParams.get("tab")) ?? "shelf";
  const loggedIn = useApp((s) => Boolean(s.userId));
  const diaryEntries = useEngagement((state) => state.diaryEntries);
  const currentStep = tab === "taste" ? 1 : 0;
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const emblemTilt = usePointerTilt<HTMLDivElement>({ maxTilt: 6, perspectivePx: 720, enableSpecularRim: true });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyCurrentTabLink = async () => {
    const suffix = tab === "shelf" ? "" : `?tab=${tab}`;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/library${suffix}`);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  return (
    <Container size="wide" className="library-page-layout py-6 sm:py-10">
      <header className="mb-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              ref={emblemTilt.ref}
              {...emblemTilt.handlers}
              aria-hidden="true"
              data-spectrum-domain="character"
              className="atelier-emblem-stage size-12 p-1.5 sm:size-14"
            >
              <img
                src="/assets/studio/vibrant-sprites/emblem-library.webp"
                alt=""
                width={48}
                height={48}
                loading="eager"
                decoding="async"
                className="size-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-fg [word-break:keep-all] sm:text-3xl">
                {bt("내 서재", "My library")}
              </h1>
              <div
                aria-hidden="true"
                data-testid="library-reading-spectrum-bar"
                className="mt-1.5 h-1.5 w-32 rounded-full sm:w-44"
                style={{ background: spectrumGradient(READING_SPECTRUM_GENRES) }}
              />
            </div>
          </div>
          <div data-testid="library-quick-actions" className="flex flex-wrap items-center gap-2">
            <Link
              href="/library?tab=collections"
              data-testid="library-collections-link"
              data-spectrum-domain="3d"
              className="atelier-kinetic-pill min-h-11 text-xs"
            >
              <ListChecks size={14} strokeWidth={1.6} aria-hidden="true" />
              {bt("내 컬렉션", "My collections")}
            </Link>
            <Link
              href="/library?tab=diary"
              data-testid="library-quick-diary-link"
              data-spectrum-domain="character"
              className="atelier-kinetic-pill min-h-11 text-xs"
            >
              <BookOpenText size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>{bt("감상 일기", "Reading diary")}</span>
              {diaryEntries.length > 0 ? (
                <span className="rounded-full bg-accent-soft px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent">
                  {diaryEntries.length}
                </span>
              ) : null}
            </Link>
            <button
              type="button"
              data-testid="library-copy-tab-link"
              data-spectrum-domain="market"
              onClick={() => void copyCurrentTabLink()}
              className="atelier-kinetic-pill min-h-11 text-xs"
            >
              {copiedLink ? <Check size={14} strokeWidth={1.7} aria-hidden="true" className="text-good" /> : <Link2 size={14} strokeWidth={1.6} aria-hidden="true" />}
              {copiedLink ? bt("서재 주소 복사됨", "Library link copied") : bt("서재 주소 복사", "Copy library link")}
            </button>
          </div>
        </div>
        <div className="flex max-w-3xl flex-col gap-2">
          <StorageDiagram signedIn={loggedIn} holds={LIBRARY_STORAGE_HOLDS} />
          <p className="text-sm leading-relaxed text-fg-3 [word-break:keep-all]">
            {loggedIn
              ? bt("감상 일기와 이 기기 관찰 이력은 현재 브라우저에 저장돼요.", "Reading diary and on-device history stay in this browser.")
              : bt("비로그인 상태에서는 서재와 감상 기록이 이 브라우저에 저장돼요.", "Signed out, your shelf and notes are saved in this browser.")}
          </p>
        </div>
      </header>

      <LibraryReadingMomentumBar />

      <LibraryView
        initialTab={tab}
        diaryEntries={diaryEntries}
        renderDiaryTab={(titlesById) => <LibraryDiaryTab titlesById={titlesById} />}
      />

      <details className="group mt-6 rounded-2xl border border-line bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] [&::-webkit-details-marker]:hidden">
          <Library size={17} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden="true" />
          {bt("서재 사용법", "Library guide")}
          <ChevronDown size={17} strokeWidth={1.5} aria-hidden="true" className="ml-auto shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-5 border-t border-line p-4 sm:p-5">
          <MySpaceModuleChrome />
          <SiteContextualSubNav pathnameOverride="/library" />
          <p className="max-w-3xl text-sm leading-relaxed text-fg-3 [word-break:keep-all]">
            {bt(
              "관심 작품과 평가가 쌓이면 취향 분석과 맞춤 추천에 쓰여요.",
              "Saved stories and ratings feed your taste analysis and recommendations.",
            )}
          </p>
          <div className="space-y-2.5">
            <div
              aria-hidden="true"
              className="h-1 w-full max-w-2xl rounded-full"
              style={{ background: spectrumGradient(READING_SPECTRUM_GENRES) }}
            />
            <ol
              aria-label={bt("서재에서 추천까지 3단계", "From library to recommendations in 3 steps")}
              className="flex max-w-2xl flex-col gap-2 sm:flex-row sm:items-stretch sm:gap-0"
            >
              {JOURNEY_STEPS.map((step, index) => (
                <li key={step.href} className="flex min-w-0 flex-1 items-stretch">
                  <Link
                    href={step.href}
                    data-spectrum-domain={step.domain}
                    aria-current={index === currentStep ? "step" : undefined}
                    className="atelier-chromatic-card group flex min-h-14 min-w-0 flex-1 items-center gap-3 p-3 [word-break:keep-all] sm:p-3.5"
                  >
                    <span aria-hidden="true" className="atelier-emblem-stage size-10 p-1.5">
                      <img src={step.iconSrc} alt="" width={28} height={28} loading="lazy" decoding="async" className="size-full object-contain" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="atelier-visual-strip__index" aria-hidden="true">0{index + 1}</span>
                        <span className="truncate text-xs font-semibold text-fg sm:text-sm">{bt(step.label[0], step.label[1])}</span>
                      </span>
                      <span className="mt-1 block text-xs leading-snug text-fg-2">
                        {bt(step.desc[0], step.desc[1])}
                      </span>
                    </span>
                  </Link>
                  {index < JOURNEY_STEPS.length - 1 && (
                    <span aria-hidden="true" className="hidden w-8 shrink-0 place-items-center sm:grid">
                      <svg viewBox="0 0 28 16" className="h-4 w-7">
                        <line x1="2" y1="8" x2="22" y2="8" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.8" strokeLinecap="round" />
                        <path d="M18 4l5 4-5 4" fill="none" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </details>
    </Container>
  );
}
