import {
  Boxes,
  Droplets,
  Grid2x2,
  Image as ImageIcon,
  PersonStanding,
  Search,
  UsersRound,
  X,
} from "lucide-react";
import { Suspense } from "react";

import { studioPageCanvasWidth } from "./canvas/studio-page-canvas-size";
import { StudioMenuPopoverHeader, StudioMenuSubtabs } from "./workspace/chrome-tool-buttons";
import {
  Studio2dSceneBrowser,
  StudioBackgroundPanel,
  StudioCanvasResizer,
  StudioTonePanel,
} from "./studio-page-lazy-ui";
import { STUDIO_FOCUS_RING } from "./studio-panel-ui";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";

import type { StudioPhotoLtBackgroundPlacement } from "./lt-convert/StudioPhotoLtBackgroundPanel";
import type { SeparatedAutoBgCrowdResult } from "./auto-bg-crowd/auto-bg-crowd-separated-layers";
import type { SeparatedAutoBgCrowdPlacement } from "./auto-bg-crowd/StudioAutoBgCrowdDrawerPanel";
import type { StudioMenu } from "./workspace/editor-tool-model";
import type { StudioToolBeltContentProps } from "./StudioToolBeltContent";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";

export interface StudioSceneToolPopoverBodyProps {
  readonly toolBelt: StudioToolBeltContentProps;
}

const QUICK_CARD = cn(
  "min-h-16 rounded-xl border border-line bg-card p-2 text-left transition-colors",
  "hover:border-accent/45 hover:bg-raised",
  STUDIO_FOCUS_RING,
);

export function StudioSceneToolPopoverBody({
  toolBelt,
}: StudioSceneToolPopoverBodyProps) {
  const t = useT();
  const {
    bg,
    bgGrad,
    bgSceneGenreFilter,
    bgSceneSearchQuery,
    canvasH,
    magicResizeStrategy,
    masterEditMode,
    menu,
    setBg3dInitialDataUrl,
    setBg3dInitialElementId,
    setBg3dInitialScene,
    setBg3dOpen,
    setBgSceneGenreFilter,
    setBgSceneSearchQuery,
    setCharacterShaperOpen,
    setMagicResizeStrategy,
    setMannequinPoserOpen,
    setMenu,
    setToneSearchQuery,
    studioBgSceneAssetsError,
    studioBgSceneAssetsLoaded,
    studioBgSceneAssetsLoading,
    studioOptionalAssets,
    toneSearchQuery,
  } = toolBelt;
  const {
    addBgScene,
    addRenderedImage,
    addTone,
    applyMagicResizePreset,
    applyStudioBackgroundFill,
    setCanvasH,
  } = toolBelt.stableHandlers;

  const isBackgroundEditLocked =
    masterEditMode || toolBelt.activeSurfaceReviewLocked || Boolean(toolBelt.collaborationDocumentLocked);

  const handlePlacePhotoLtBackground = (placement: StudioPhotoLtBackgroundPlacement): void => {
    if (isBackgroundEditLocked || typeof addRenderedImage !== "function") return;
    for (const layer of placement.layers) {
      const added = addRenderedImage(
        layer.src,
        layer.sourceWidth,
        layer.sourceHeight,
        undefined,
        false,
        {
          name: layer.name,
          x: layer.x,
          y: layer.y,
          width: layer.width,
          height: layer.height,
          rotation: 0,
          locked: true,
          noClip: true,
          layerRole: layer.kind === "lt-convert-tone" ? "tone" : "lineart",
        },
      );
      if (!added) return;
    }
  };

  const handleInsertSeparatedLayers = (
    result: SeparatedAutoBgCrowdResult,
    placement: SeparatedAutoBgCrowdPlacement,
  ): boolean => {
    if (isBackgroundEditLocked || typeof addRenderedImage !== "function") return false;
    let insertedCount = 0;
    for (const layer of result.layers) {
      const added = addRenderedImage(
        layer.dataUrl,
        layer.width,
        layer.height,
        undefined,
        false,
        {
          name: layer.name,
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          rotation: 0,
          locked: layer.key === "backdrop",
          noClip: !placement.frameClipId,
          ...(placement.frameClipId ? { frameClipId: placement.frameClipId } : {}),
          layerRole: layer.layerRole,
        },
      );
      if (!added) break;
      insertedCount += 1;
    }
    return insertedCount === result.layers.length;
  };

  const closeAnd = (open: () => void) => {
    setMenu(null);
    open();
  };
  const openSharedStage = () => {
    setBg3dInitialScene(undefined);
    setBg3dInitialDataUrl(undefined);
    setBg3dInitialElementId(undefined);
    setBg3dOpen(true);
    setMenu(null);
  };

  return (
    <>
      <StudioMenuPopoverHeader
        icon={Boxes}
        title="3D 장면"
        description="도구를 고르는 대신 장면에서 시작하세요. 캐릭터, 배경, 소품, 포즈, 카메라, 조명을 한 흐름으로 완성해요."
      />

      <section aria-label="3D 장면 시작" className="mb-3 rounded-2xl border border-accent/25 bg-accent-soft/10 p-2.5">
        <button
          type="button"
          onClick={openSharedStage}
          className={cn(
            "min-h-20 w-full rounded-xl border border-accent/35 bg-card px-3 py-3 text-left transition-colors",
            "hover:border-accent hover:bg-accent-soft/20",
            STUDIO_FOCUS_RING,
          )}
        >
          <span className="flex items-center gap-2 text-xs font-bold text-fg">
            <Boxes size={17} aria-hidden className="text-accent" />
            3D 장면 만들기
          </span>
          <span className="mt-1.5 block text-xs leading-relaxed text-fg-3">
            배경과 캐릭터를 같은 카메라, 조명, 바닥에 놓고 포즈와 소품을 조정한 뒤 고해상도로 현재 컷에 넣어요.
          </span>
        </button>

        <p className="mb-1.5 mt-3 px-0.5 text-xs font-semibold text-fg-3">빠른 전문 편집</p>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className={QUICK_CARD} onClick={() => closeAnd(() => setCharacterShaperOpen(true))}>
            <UsersRound size={14} aria-hidden className="text-accent" />
            <span className="mt-1.5 block text-xs font-bold text-fg">{t("studio.settings.tool.vrm3d", "3D 캐릭터 작업실")}</span>
            <span className="mt-0.5 block text-xs leading-snug text-fg-3">얼굴·헤어·체형·의상·포즈·손</span>
          </button>
          <button type="button" className={QUICK_CARD} onClick={() => closeAnd(() => setMannequinPoserOpen(true))}>
            <PersonStanding size={14} aria-hidden className="text-accent" />
            <span className="mt-1.5 block text-xs font-bold text-fg">인체 참고</span>
            <span className="mt-0.5 block text-xs leading-snug text-fg-3">빠른 데생 포즈</span>
          </button>
        </div>
      </section>

      <div className="mb-2 border-t border-line pt-2">
        <p className="mb-1.5 px-0.5 text-xs font-semibold text-fg-3">2D 배경 도구</p>
        <StudioMenuSubtabs
          aria-label="배경 메뉴 구역"
          activeId={menu === "bgScene" || menu === "tone" || menu === "bgFill" ? menu : "bgFill"}
          onSelect={(id) => setMenu(id as StudioMenu)}
          items={[
            { id: "bgFill", label: "편집", icon: Droplets, title: "채우기·크기·비율 리사이저" },
            { id: "bgScene", label: "2D 씬", icon: ImageIcon, title: "2D 배경 씬" },
            { id: "tone", label: "톤", icon: Grid2x2, title: "만화 스크린톤" },
          ]}
        />
      </div>

      {menu === "bgFill" && (
        <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.backgroundEditor", "배경 편집기를 여는 중...")} />}>
          <StudioBackgroundPanel
            canvasW={studioPageCanvasWidth(toolBelt.activePage)}
            canvasH={canvasH}
            currentBg={bg}
            currentBgGrad={bgGrad}
            canvasElements={toolBelt.activePage.elements}
            selectedElementId={toolBelt.selected?.id ?? null}
            marqueeIds={toolBelt.marqueeIds}
            onApply={(payload) => {
              void applyStudioBackgroundFill(payload);
            }}
            onInsertSeparatedLayers={handleInsertSeparatedLayers}
            onPlacePhotoLtBackground={isBackgroundEditLocked ? undefined : handlePlacePhotoLtBackground}
            sizeSlot={
              <StudioCanvasResizer
                pageId={toolBelt.activePage.id}
                canvasW={studioPageCanvasWidth(toolBelt.activePage)}
                canvasH={canvasH}
                strategy={magicResizeStrategy}
                onStrategyChange={setMagicResizeStrategy}
                disabled={masterEditMode || toolBelt.activeSurfaceReviewLocked}
                {...(toolBelt.stableHandlers.applyStudioArtboardSize ? { onApplySize: toolBelt.stableHandlers.applyStudioArtboardSize } : {})}
                elements={toolBelt.activePage.elements}
                groups={toolBelt.activePage.groups}
                selectedIds={toolBelt.marqueeIds.length > 0 ? toolBelt.marqueeIds : toolBelt.selected ? [toolBelt.selected.id] : undefined}
                comments={toolBelt.studioComments.threads}
                onSetHeight={(height) => {
                  if (masterEditMode) return;
                  setCanvasH(height);
                }}
                onMagicResizePreset={(preset) => {
                  applyMagicResizePreset(preset);
                }}
              />
            }
          />
        </Suspense>
      )}
      {menu === "bgScene" && (
        <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.sceneLibrary2d", "2D 장면 라이브러리를 여는 중...")} />}>
          <Studio2dSceneBrowser
            groups={studioOptionalAssets.bgSceneGenreGroups}
            query={bgSceneSearchQuery}
            onQueryChange={setBgSceneSearchQuery}
            genre={bgSceneGenreFilter}
            onGenreChange={setBgSceneGenreFilter}
            loading={studioBgSceneAssetsLoading && !studioBgSceneAssetsLoaded}
            error={studioBgSceneAssetsError}
            disabled={masterEditMode || Boolean(toolBelt.builtinRasterBusyId)}
            onPick={addBgScene}
          />
        </Suspense>
      )}
      {menu === "tone" && (
        <>
          <p className="mb-1.5 text-xs font-medium text-fg-3">만화 스크린톤</p>
          <p className="mb-2 rounded-lg border border-line bg-card px-2 py-1.5 text-xs leading-snug text-fg-3">
            톤을 누르면 캔버스에 깔려요. 패널을 먼저 선택하면 그 칸을 덮고, 망점 크기는 칸에 맞춰 일정하게 유지돼요.
          </p>
          <div className="relative mb-2">
            <Search className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-fg-3" />
            <input
              type="search"
              aria-label="톤 검색"
              enterKeyHint="search"
              placeholder="톤 검색 (망점·선·교차선...)"
              value={toneSearchQuery}
              onChange={(event) => setToneSearchQuery(event.target.value)}
              className="w-full rounded-lg border border-line bg-card py-1 pl-6 pr-5 text-xs placeholder:text-fg-3 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
            {toneSearchQuery && (
              <button
                type="button"
                onClick={() => setToneSearchQuery("")}
                aria-label="검색어 지우기"
                className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-fg-3 transition-colors hover:text-fg-2"
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto pr-1">
            <Suspense fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.tonePanel", "톤 패널을 여는 중...")} />}>
              <StudioTonePanel onPick={(svg) => void addTone(svg)} query={toneSearchQuery} />
            </Suspense>
          </div>
        </>
      )}
    </>
  );
}
