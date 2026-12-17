import "./catalog-page-controls.css";
import "./library-page.css";
import { BookOpenText, Compass, HardDrive, Link2, ListChecks, MoreHorizontal, PieChart } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { LibraryDiaryTab } from "@/domains/engagement/public/LibraryDiaryTab";
import { useEngagement } from "@/domains/engagement/public/engagement-store";
import { LibraryView } from "@/shared/components/library-view";
import { LibraryReadingMomentumBar } from "./discovery-ribbons/LibraryReadingMomentumBar";
import { MySpaceModuleChrome } from "@/shared/components/my-space-module-chrome";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { StorageDiagram } from "@/shared/components/manuscript/structure/StorageDiagram";

const TABS = ["shelf", "rated", "diary", "alerts", "taste", "collections"] as const;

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
  const [copiedLink, setCopiedLink] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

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

  const diaryLabel = bt("감상 일기", "Reading diary");
  const moreItems: MoreItem[] = [
    { label: bt("내 컬렉션", "My collections"), icon: ListChecks, to: "/library?tab=collections", active: tab === "collections" },
    { label: diaryEntries.length > 0 ? `${diaryLabel} ${diaryEntries.length}` : diaryLabel, icon: BookOpenText, to: "/library?tab=diary", active: tab === "diary" },
    { label: bt("취향 분석", "Taste analysis"), icon: PieChart, to: "/library?tab=taste", active: tab === "taste" },
    { label: bt("맞춤 추천", "Recommendations"), icon: Compass, to: "/recommend" },
    { label: bt("저장 위치", "Where it's saved"), icon: HardDrive, active: storageOpen, onSelect: () => setStorageOpen((open) => !open) },
    { label: copiedLink ? bt("서재 주소 복사됨", "Library link copied") : bt("서재 주소 복사", "Copy library link"), icon: Link2, onSelect: () => void copyCurrentTabLink() },
  ];
  const deviceOnlyWarning = bt("비로그인 상태에서는 서재와 감상 기록이 이 브라우저에 저장돼요.", "Signed out, your shelf and notes are saved in this browser.");

  return (
    <Container size="wide" className="library-page-layout py-4 sm:py-8">
      <header className="library-head">
        <h1 className="library-head__title">{bt("내 서재", "My library")}</h1>
        {loggedIn ? null : (
          <button
            type="button"
            data-testid="library-device-mark"
            className="library-head__mark"
            aria-expanded={storageOpen}
            aria-controls="library-storage"
            aria-label={deviceOnlyWarning}
            title={deviceOnlyWarning}
            onClick={() => setStorageOpen((open) => !open)}
          >
            <HardDrive size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>{bt("이 기기", "This device")}</span>
          </button>
        )}
        <MoreMenu label={bt("더보기", "More")} items={moreItems} icon={MoreHorizontal} />
        {storageOpen ? (
          <div id="library-storage" className="library-head__storage">
            <StorageDiagram signedIn={loggedIn} holds={LIBRARY_STORAGE_HOLDS} />
            <p className="text-sm text-fg-2 [word-break:keep-all]">
              {loggedIn
                ? bt("감상 일기와 이 기기 관찰 이력은 현재 브라우저에 저장돼요.", "Reading diary and on-device history stay in this browser.")
                : deviceOnlyWarning}
            </p>
          </div>
        ) : null}
      </header>

      <LibraryReadingMomentumBar />

      <LibraryView
        initialTab={tab}
        diaryEntries={diaryEntries}
        renderDiaryTab={(titlesById) => <LibraryDiaryTab titlesById={titlesById} />}
      />

      <div className="mt-8 space-y-4" data-testid="library-wayfinding">
        <MySpaceModuleChrome />
        <SiteContextualSubNav pathnameOverride="/library" />
      </div>
    </Container>
  );
}
