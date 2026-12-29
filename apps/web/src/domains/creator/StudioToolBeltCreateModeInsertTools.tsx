import {
  ImagePlus,
  Library,
  MessageCircle,
  Palette,
  Type as TypeIcon,
} from "lucide-react";
import { memo, Suspense, type ComponentProps } from "react";

import {
  StudioToolbarCluster,
  studioChromeIconClass,
  STUDIO_ICON_SIZE,
  STUDIO_ICON_STROKE,
  StudioToolbarDivider,
} from "./workspace/chrome-ui";
import { StudioFloatingToolPopover } from "./workspace/StudioFloatingToolPopover";
import { STUDIO_FLOATING_MENU_LAYOUTS } from "./studio-floating-menu-layouts";
import { writeStudioInsertDragPayload } from "./workspace/insert-drag-writer";
import { studioToolButtonClass } from "./studio-panel-ui";
import {
  LazyStudioBubbleToolPopoverBody,
  LazyStudioCutToolPopoverBody,
  preloadStudioAssetToolPopoverBody,
  preloadStudioBubbleToolPopoverBody,
} from "./workspace/tool-belt-lazy-ui";
import { LazyStudioColorPopover } from "./workspace/StudioLazyColorPopover";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";

import type {
  StudioToolBeltContentProps,
  StudioToolBeltHintMap,
} from "./StudioToolBeltContent";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioToolBeltCreateModeInsertToolsProps {
  hints: StudioToolBeltHintMap;
  studioCanvasImageAccept: string;
  toolBelt: StudioToolBeltContentProps;
}

export const StudioToolBeltCreateModeInsertTools = memo(
  function StudioToolBeltCreateModeInsertTools(
    props: StudioToolBeltCreateModeInsertToolsProps,
  ) {
    const { hints, studioCanvasImageAccept, toolBelt } = props;
    const { color, menu, menuRef, setMenu, recentColors } = toolBelt;
    const {
      addText,
      onPickImage,
      rememberColor: stableRememberColor,
      ensureRecentColorsLoaded: stableEnsureRecentColorsLoaded,
    } = toolBelt.stableHandlers;
    const { setColor } = toolBelt;

    const studioToolIconClass = (
      nextProps?: Parameters<typeof studioChromeIconClass>[0],
    ) => studioChromeIconClass(nextProps ?? {});
    const toolBtn = (active: boolean) =>
      studioToolButtonClass(active, { dense: true });

    return (
      <>
        <StudioToolbarDivider label="삽입" />
        <StudioToolbarCluster label="삽입·대사">
          <StudioToolBeltHintTarget hint={hints.assets}>
            <button
              type="button"
              aria-label="삽입 허브 열기"
              onClick={() => setMenu(menu === "asset" ? null : "asset")}
              onPointerEnter={preloadStudioAssetToolPopoverBody}
              onPointerDown={preloadStudioAssetToolPopoverBody}
              onFocus={preloadStudioAssetToolPopoverBody}
              aria-haspopup="menu"
              aria-expanded={menu === "asset"}
              className={toolBtn(menu === "asset")}
            >
              <Library
                size={STUDIO_ICON_SIZE.toolCompact}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioToolIconClass({ active: menu === "asset" })}
              />
              삽입
            </button>
          </StudioToolBeltHintTarget>
          <StudioToolBeltHintTarget hint={hints.text}>
            <button
              type="button"
              onClick={() => {
                addText();
                setMenu(null);
              }}
              draggable
              onDragStart={(event) => {
                writeStudioInsertDragPayload(event.dataTransfer, {
                  kind: "text",
                });
              }}
              className={toolBtn(false)}
            >
              <TypeIcon
                size={STUDIO_ICON_SIZE.toolCompact}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioToolIconClass()}
              />{" "}
              텍스트
            </button>
          </StudioToolBeltHintTarget>
          <div
            ref={menu === "bubble" ? menuRef : undefined}
            className="relative"
          >
            <StudioToolBeltHintTarget hint={hints.bubble}>
              <button
                type="button"
                onClick={() => setMenu(menu === "bubble" ? null : "bubble")}
                onPointerEnter={preloadStudioBubbleToolPopoverBody}
                onPointerDown={preloadStudioBubbleToolPopoverBody}
                onFocus={preloadStudioBubbleToolPopoverBody}
                aria-haspopup="menu"
                aria-expanded={menu === "bubble"}
                className={toolBtn(menu === "bubble")}
              >
                <MessageCircle
                  size={STUDIO_ICON_SIZE.toolCompact}
                  strokeWidth={STUDIO_ICON_STROKE}
                  aria-hidden
                  className={studioToolIconClass({
                    active: menu === "bubble",
                  })}
                />
                말풍선
              </button>
            </StudioToolBeltHintTarget>
          </div>
          <StudioToolBeltHintTarget hint={hints.image}>
            <label
              className={cn(
                toolBtn(false),
                "cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
              )}
            >
              <ImagePlus
                size={STUDIO_ICON_SIZE.toolCompact}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioToolIconClass({ tone: "default" })}
              />
              이미지
              <input
                type="file"
                accept={studioCanvasImageAccept}
                className="sr-only"
                onChange={onPickImage}
              />
            </label>
          </StudioToolBeltHintTarget>
          <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs text-fg-2 pointer-coarse:h-11">
            <Palette
              size={STUDIO_ICON_SIZE.toolCompact}
              strokeWidth={STUDIO_ICON_STROKE}
              aria-hidden
              className={studioToolIconClass({ tone: "default" })}
            />
            <span className="sr-only sm:not-sr-only sm:inline">색</span>
            <LazyStudioColorPopover
              value={color}
              onChange={(nextColor) => {
                setColor(nextColor);
              }}
              recentColors={recentColors}
              onUseColor={(nextColor) => {
                stableRememberColor(nextColor);
              }}
              onLoadRecentColors={() => {
                stableEnsureRecentColorsLoaded();
              }}
              label="브러시·도형 색상"
              purpose="brush-shape"
            />
          </span>
        </StudioToolbarCluster>
      </>
    );
  },
);

/**
 * 말풍선·컷 창. 여는 단추는 이 묶음 말고도 도구 줄·메뉴·검색·휴대전화에 있다. 작업 모드가 묶음을 접어도
 * 창은 떠야 하므로 묶음과 따로, 언제나 붙여 둔다.
 */
export function StudioToolBeltInsertWindows({ toolBelt }: { readonly toolBelt: StudioToolBeltContentProps }) {
  const t = useT();
  const bt = useBilingual("studio.cutTool");
  const { menu, setMenu } = toolBelt;
  return (
    <>
      <StudioFloatingToolPopover
        open={menu === "bubble"}
        id="bubble-menu"
        className="fixed inset-x-2 top-2 z-[80] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] w-auto overflow-y-auto overscroll-contain rounded-2xl border border-line/70 bg-panel p-0 shadow-xl lg:inset-x-auto lg:left-3 lg:top-[4.5rem] lg:max-h-[min(42rem,calc(100dvh-7rem))] lg:w-[22rem] lg:max-w-[calc(100vw-1.5rem)]"
        desktopWindow={{
          label: bt("말풍선", "Speech bubbles"),
          surfaceId: "toolbar-bubble",
          defaultLayout: STUDIO_FLOATING_MENU_LAYOUTS.bubble,
          onClose: () => setMenu(null),
          minWidth: 380,
          minHeight: 320,
          maxWidth: 760,
          maxHeight: 900,
          contentClassName: "overflow-y-auto",
        }}
      >
        <Suspense
          fallback={
            <StudioPanelLoading label={t("studio.canvas.panelLoading.bubbleMenu", "말풍선 메뉴를 여는 중...")} />
          }
        >
          <LazyStudioBubbleToolPopoverBody toolBelt={toolBelt} />
        </Suspense>
      </StudioFloatingToolPopover>
      <StudioFloatingToolPopover
        open={menu === "cut"}
        id="cut-menu"
        className="fixed inset-x-2 top-2 z-[80] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] w-auto overflow-y-auto overscroll-contain rounded-2xl border border-line/70 bg-panel p-0 shadow-xl"
        desktopWindow={{
          label: bt("컷", "Cuts"),
          surfaceId: "toolbar-cut",
          defaultLayout: STUDIO_FLOATING_MENU_LAYOUTS.cut,
          onClose: () => setMenu(null),
          minWidth: 340,
          minHeight: 320,
          maxWidth: 760,
          maxHeight: 900,
          contentClassName: "overflow-y-auto",
        }}
      >
        <Suspense fallback={<StudioPanelLoading label={bt("컷 창을 여는 중…", "Opening cuts…")} />}>
          <LazyStudioCutToolPopoverBody toolBelt={toolBelt} />
        </Suspense>
      </StudioFloatingToolPopover>
    </>
  );
}

function StudioToolBeltHintTarget(
  props: Omit<ComponentProps<typeof StudioToolHintTarget>, "preferredSide">,
) {
  return <StudioToolHintTarget preferredSide="bottom" {...props} />;
}
