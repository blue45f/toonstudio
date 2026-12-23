import { ArrowLeft, Compass, Eye, EyeOff, Focus, HelpCircle, Info, LayoutGrid, Map as MapIcon, Music2, PackageSearch, Search } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { requestSiteOstPanelOpen } from "@/shared/lib/site-background-music";
import { useUi } from "@/shared/lib/ui-store";

import { requestSiteBetaNotice } from "../site-header-beta-notice-store";
import { useCampus } from "../spatial-campus/campus-context";

const GlobalAssetSearchPalette = lazyRetry(
  () => import("./GlobalAssetSearchPalette").then((module) => ({ default: module.GlobalAssetSearchPalette })),
  "GlobalAssetSearchPalette",
);

const WorkspaceSpaceMap = lazyRetry(
  () => import("./WorkspaceSpaceMap").then((module) => ({ default: module.WorkspaceSpaceMap })),
  "WorkspaceSpaceMap",
);

/** 소재 검색은 ⌘⇧K로 어디서나 연다. 일반 검색(⌘K)이 열리면 닫힌다. */
function useAssetSearchShortcut(setOpen: (update: (open: boolean) => boolean) => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.repeat || event.defaultPrevented) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "k") return;
      if (!event.shiftKey) {
        setOpen(() => false);
        return;
      }
      event.preventDefault();
      setOpen((open) => {
        if (!open && useUi.getState().commandPaletteOpen) useUi.getState().setCommandPaletteOpen(false);
        return !open;
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);
}

/**
 * 작업공간 머리의 ⋯. 예전 둘째 줄(작업실 바로가기·공간 지도·공개 화면·보기)과 레일의 베타 안내·도움말이 여기 모였다.
 * 폰에서는 검색과 배경 음악도 여기서 연다.
 */
export function WorkspaceMoreMenu({ withSearch, withMusic = false, defaultOpen }: {
  readonly withSearch: boolean;
  readonly withMusic?: boolean;
  readonly defaultOpen?: boolean;
}) {
  const bt = useBilingual("WorkspaceMoreMenu");
  const campus = useCampus();
  const openSearch = useUi((state) => state.openCommandPalette);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const mapReturnFocus = useRef<HTMLElement | null>(null);
  const toggleAssets = useCallback((update: (open: boolean) => boolean) => setAssetsOpen(update), []);
  useAssetSearchShortcut(toggleAssets);

  const items: MoreItem[] = [];
  if (withSearch) items.push({ label: bt("검색", "Search"), icon: Search, onSelect: openSearch });
  items.push({
    label: bt("소재 검색", "Find assets"),
    icon: PackageSearch,
    onSelect: () => {
      if (useUi.getState().commandPaletteOpen) useUi.getState().setCommandPaletteOpen(false);
      setAssetsOpen(true);
    },
  });
  if (campus) items.push({ label: bt("공간 지도", "Space map"), icon: Compass, onSelect: () => {
    // 지도가 늦게 내려오는 동안 초점이 본문으로 옮겨가도, 닫으면 ⋯로 돌아온다.
    mapReturnFocus.current = document.querySelector<HTMLElement>(".workspace-more-trigger");
    setMapOpen(true);
  } });
  if (campus?.binding.surface === "room") {
    items.push(
      { label: bt("공간 보기", "Space view"), icon: MapIcon, active: campus.mode === "scene", onSelect: () => campus.setMode("scene") },
      { label: bt("업무 보기", "Task view"), icon: LayoutGrid, active: campus.mode === "task", onSelect: () => campus.setMode("task") },
      { label: bt("집중 보기", "Focus view"), icon: Focus, active: campus.mode === "focus", onSelect: () => campus.setMode("focus") },
    );
    if (campus.privacySensitive) {
      items.push({
        label: campus.privacyMode ? bt("가림 해제", "Reveal") : bt("공개 화면", "Privacy"),
        icon: campus.privacyMode ? Eye : EyeOff,
        active: campus.privacyMode,
        onSelect: () => campus.setPrivacyMode(!campus.privacyMode),
      });
    }
  }
  if (withMusic) items.push({ label: bt("배경 음악", "Music"), icon: Music2, opensPanel: true, onSelect: () => requestSiteOstPanelOpen() });
  if (campus?.returnHref) items.push({ label: bt("원고로", "Back to page"), icon: ArrowLeft, to: campus.returnHref });
  items.push(
    { label: bt("베타 안내", "Beta notice"), icon: Info, opensPanel: true, onSelect: () => requestSiteBetaNotice(document.querySelector<HTMLElement>(".workspace-more-trigger")) },
    { label: bt("도움말", "Help"), icon: HelpCircle, to: "/help" },
  );

  return (
    <>
      <MoreMenu label={bt("더보기", "More")} items={items} defaultOpen={defaultOpen} className="workspace-more-trigger" />
      {mapOpen ? (
        <Suspense fallback={null}>
          <WorkspaceSpaceMap open returnFocusRef={mapReturnFocus} onClose={() => setMapOpen(false)} />
        </Suspense>
      ) : null}
      {assetsOpen ? (
        <Suspense fallback={null}>
          <GlobalAssetSearchPalette open onClose={() => setAssetsOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
