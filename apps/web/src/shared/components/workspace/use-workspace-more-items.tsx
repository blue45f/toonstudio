import { ArrowLeft, Compass, Eye, EyeOff, Focus, HelpCircle, Info, LayoutGrid, Map as MapIcon, Music2, PackageSearch, Search } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { requestSiteOstPanelOpen } from "@/shared/lib/site-background-music";
import type { CampusMode } from "@/shared/lib/spatial-campus/campus-model";
import { useUi } from "@/shared/lib/ui-store";

import { requestSiteBetaNotice } from "../site-header-beta-notice-store";
import { siteTabInputIsKeyboard } from "../site-header-mobile-tabs";
import { useCampus } from "../spatial-campus/campus-context";
import { focusWorkspaceMoreEntry, workspaceMoreEntry } from "./workspace-more-entry-point";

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
 * 작업공간의 더 많은 일. 넓은 화면은 머리의 ⋯(WorkspaceMoreMenu), 폰은 아래 탭의 전체 메뉴(WorkspacePhoneMenu)가 쓴다.
 * 여는 창과 ⌘⇧K도 여기 있으므로 한 화면에서는 한 곳만 부른다.
 */
export function useWorkspaceMoreItems({ withSearch = false, withMusic = false, withHelp = false }: {
  readonly withSearch?: boolean;
  readonly withMusic?: boolean;
  readonly withHelp?: boolean;
}): { readonly items: readonly MoreItem[]; readonly panels: ReactNode } {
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
    // 지도가 늦게 내려오는 동안 초점이 본문으로 옮겨가도, 닫으면 연 단추로 돌아온다.
    mapReturnFocus.current = workspaceMoreEntry();
    setMapOpen(true);
  } });
  if (campus?.binding.surface === "room") {
    // 집중 보기를 오가면 여는 단추가 머리(⋯)와 아래 탭(더보기) 사이에서 바뀐다.
    const view = (mode: CampusMode) => () => {
      campus.setMode(mode);
      focusWorkspaceMoreEntry();
    };
    items.push(
      { label: bt("공간 보기", "Space view"), icon: MapIcon, active: campus.mode === "scene", onSelect: view("scene") },
      { label: bt("업무 보기", "Task view"), icon: LayoutGrid, active: campus.mode === "task", onSelect: view("task") },
      { label: bt("집중 보기", "Focus view"), icon: Focus, active: campus.mode === "focus", onSelect: view("focus") },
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
  items.push({
    id: "beta-notice", label: bt("베타 안내", "Beta notice"), icon: Info, opensPanel: true,
    onSelect: () => requestSiteBetaNotice(workspaceMoreEntry(), { instant: siteTabInputIsKeyboard() }),
  });
  if (withHelp) items.push({ label: bt("도움말", "Help"), icon: HelpCircle, to: "/help" });

  const panels = (
    <>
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
  return { items, panels };
}
