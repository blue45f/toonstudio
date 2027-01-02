import "./catalog-page-controls.css";
import "./library-page.css";
import { BookOpenText, ChevronDown, ChevronUp, Compass, Film, HardDrive, Headphones, Link2, ListChecks, PieChart, Search, Shuffle } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { LibraryDiaryTab } from "@/domains/engagement/public/LibraryDiaryTab";
import { useEngagement } from "@/domains/engagement/public/engagement-store";
import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LibraryView } from "@/shared/components/library-view";
import { LibraryReadingMomentumBar } from "./discovery-ribbons/LibraryReadingMomentumBar";
import { MySpaceModuleChrome } from "@/shared/components/my-space-module-chrome";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { toast } from "@/shared/lib/toast-store";
import { StorageDiagram } from "@/shared/components/manuscript/structure/StorageDiagram";

const TABS = ["shelf", "rated", "diary", "alerts", "taste", "collections"] as const;
const LIBRARY_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["library-shelf"];
const LIBRARY_BGM = FLOW_ATELIER_BGM_6[0];
const LIBRARY_REEL = FLOW_ATELIER_VIDEO_CLIPS_10[8];
const CAPTION_TRACK_SRC = "data:text/vtt;charset=utf-8,WEBVTT";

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
  const [storageOpen, setStorageOpen] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const [heroVideoOpen, setHeroVideoOpen] = useState(false);

  const copyCurrentTabLink = async () => {
    const suffix = tab === "shelf" ? "" : `?tab=${tab}`;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/library${suffix}`);
      toast(bt("서재 주소를 복사했어요", "Library link copied"), { tone: "success" });
    } catch {
      toast(bt("주소창에서 직접 복사해 주세요", "Copy the link from the address bar"), { tone: "error" });
    }
  };

  const diaryLabel = bt("감상 일기", "Reading diary");
  const moreItems: MoreItem[] = [
    { label: bt("작품 찾기", "Find stories"), icon: Search, to: "/discover" },
    { label: bt("내 컬렉션", "My collections"), icon: ListChecks, to: "/library?tab=collections", active: tab === "collections" },
    { label: diaryEntries.length > 0 ? `${diaryLabel} ${diaryEntries.length}` : diaryLabel, icon: BookOpenText, to: "/library?tab=diary", active: tab === "diary" },
    { label: bt("취향 분석", "Taste analysis"), icon: PieChart, to: "/library?tab=taste", active: tab === "taste" },
    { label: bt("아무 작품", "Random pick"), icon: Shuffle, to: "/random" },
    { label: bt("맞춤 추천", "Recommendations"), icon: Compass, to: "/recommend" },
    { label: bt("저장 위치", "Where it's saved"), icon: HardDrive, active: storageOpen, onSelect: () => setStorageOpen((open) => !open) },
    { label: bt("서재 주소 복사", "Copy library link"), icon: Link2, onSelect: () => void copyCurrentTabLink() },
  ];
  const deviceOnlyWarning = bt("비로그인 상태에서는 서재와 감상 기록이 이 브라우저에 저장돼요.", "Signed out, your shelf and notes are saved in this browser.");

  return (
    <Container size="wide" className="library-page-layout py-4 sm:py-8">
      <SceneHead
        scene="shelf"
        size="strip"
        title={bt("내 서재", "My library")}
        titleId="library-title"
        corner={<SiteContextualSubNav pathnameOverride="/library" />}
        moreLabel={bt("더보기", "More")}
        more={moreItems}
      >
        {loggedIn ? null : (
          <button
            type="button"
            data-testid="library-device-mark"
            className="library-head__mark min-h-11 min-w-11"
            aria-expanded={storageOpen}
            aria-controls={storageOpen ? "library-storage" : undefined}
            title={deviceOnlyWarning}
            onClick={() => setStorageOpen((open) => !open)}
          >
            <HardDrive size={18} strokeWidth={1.8} aria-hidden="true" />
            <span>{bt("이 브라우저에만 저장", "Saved in this browser only")}</span>
            {storageOpen ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
          </button>
        )}
      </SceneHead>
      {storageOpen ? (
        <div id="library-storage" className="library-head__storage border-t border-line pt-3">
          <StorageDiagram signedIn={loggedIn} holds={LIBRARY_STORAGE_HOLDS} />
          <p className="text-sm text-fg-2 [word-break:keep-all]">
            {loggedIn
              ? bt("감상 일기와 이 기기 관찰 이력은 현재 브라우저에 저장돼요.", "Reading diary and on-device history stay in this browser.")
              : deviceOnlyWarning}
          </p>
        </div>
      ) : null}

      <div className="mb-4">
        <AtelierPageVisualHero
          testId="library-atelier-visual-hero"
          imageSrc={LIBRARY_HERO.src}
          imageAlt={bt(LIBRARY_HERO.altKo, LIBRARY_HERO.altEn)}
          eyebrow={bt(LIBRARY_HERO.eyebrowKo, LIBRARY_HERO.eyebrowEn)}
          title={bt(LIBRARY_HERO.titleKo, LIBRARY_HERO.titleEn)}
          subtitle={bt(LIBRARY_HERO.subtitleKo, LIBRARY_HERO.subtitleEn)}
          chips={LIBRARY_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt("서재 사운드 · 모션 릴 미리보기", "Shelf BGM & motion reel preview")}
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">
            {bt(
              "서재·평가·감상 일기는 로컬 우선으로 보관되며, 상단 더보기 메뉴에서 탭 링크 복사와 저장 위치를 확인할 수 있어요.",
              "Your shelf, ratings, and reading diary stay local-first; use the top More menu to copy tab links or inspect storage.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {LIBRARY_BGM ? (
              <button
                type="button"
                aria-pressed={heroAudioOpen}
                onClick={() => setHeroAudioOpen((open) => !open)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-[border-color,background-color,color,transform] duration-150 ease-out hover:border-accent hover:bg-raised hover:text-accent active:scale-[0.98] [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none"
              >
                <Headphones size={14} aria-hidden="true" />
                <span>
                  {heroAudioOpen
                    ? bt("서재 BGM 닫기", "Close shelf BGM")
                    : bt(LIBRARY_BGM.titleKo, LIBRARY_BGM.titleEn)}
                </span>
              </button>
            ) : null}
            {LIBRARY_REEL ? (
              <button
                type="button"
                aria-pressed={heroVideoOpen}
                onClick={() => setHeroVideoOpen((open) => !open)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-[border-color,background-color,color,transform] duration-150 ease-out hover:border-accent hover:bg-raised hover:text-accent active:scale-[0.98] [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none"
              >
                <Film size={14} aria-hidden="true" />
                <span>
                  {heroVideoOpen
                    ? bt("서재 모션 릴 닫기", "Close shelf motion reel")
                    : bt(LIBRARY_REEL.titleKo, LIBRARY_REEL.titleEn)}
                </span>
              </button>
            ) : null}
          </div>
          {heroAudioOpen && LIBRARY_BGM ? (
            <audio
              controls
              preload="none"
              src={LIBRARY_BGM.src}
              aria-label={bt(LIBRARY_BGM.titleKo, LIBRARY_BGM.titleEn)}
              className="w-full"
            >
              <track kind="captions" src={CAPTION_TRACK_SRC} srcLang="ko" label={bt("자막", "Captions")} />
            </audio>
          ) : null}
          {heroVideoOpen && LIBRARY_REEL ? (
            <video
              controls
              playsInline
              muted={LIBRARY_REEL.mutedDefault}
              preload="none"
              poster={LIBRARY_REEL.posterSrc}
              src={LIBRARY_REEL.videoSrc}
              aria-label={bt(LIBRARY_REEL.titleKo, LIBRARY_REEL.titleEn)}
              className="aspect-video w-full max-w-md rounded-xl bg-card outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]"
            >
              <track kind="captions" src={CAPTION_TRACK_SRC} srcLang="ko" label={bt("자막", "Captions")} />
            </video>
          ) : null}
        </AtelierPageVisualHero>
      </div>

      <LibraryReadingMomentumBar />

      <LibraryView
        initialTab={tab}
        diaryEntries={diaryEntries}
        renderDiaryTab={(titlesById) => <LibraryDiaryTab titlesById={titlesById} />}
      />

      <div className="mt-8" data-testid="library-wayfinding">
        <MySpaceModuleChrome />
      </div>
    </Container>
  );
}
