import { ChevronDown, PackagePlus } from "lucide-react";
import { useId, type ReactNode } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface WorkspaceToolbarProps {
  readonly shelfOpen: boolean;
  readonly suggestAsset: boolean;
  readonly onToggleShelf: () => void;
  readonly toolsOpen: boolean;
  readonly onToggleTools: () => void;
  readonly sceneControls: ReactNode;
  readonly captureAction: ReactNode;
  readonly notice?: ReactNode;
  readonly children: ReactNode;
}

const toggleStyle = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent aria-expanded:border-accent aria-expanded:bg-accent-soft aria-expanded:text-accent motion-reduce:transition-none sm:px-3";

/** 좁은 화면에서도 현재 컷을 보면서 적용할 수 있도록 장면 옵션만 접는다. */
export function StudioBg3dWorkspaceToolbar({
  shelfOpen, suggestAsset, onToggleShelf, toolsOpen, onToggleTools, sceneControls, captureAction, notice, children,
}: WorkspaceToolbarProps) {
  const compact = useMediaQuery("(max-width: 1023px)");
  const copy = useBilingual("StudioBg3dWorkspaceToolbar");
  const toolsId = useId();
  return (
    <>
      <div
        data-bg3d-stage-header="true"
        className="flex min-h-11 min-w-0 shrink-0 flex-wrap items-center gap-1 border-b border-line bg-panel px-2 py-1 [word-break:keep-all] sm:gap-1.5 sm:px-2.5"
        role="toolbar"
        aria-label={copy("3D 전문가 작업공간", "3D professional workspace")}
      >
        <button
          type="button"
          aria-pressed={shelfOpen}
          data-bg3d-shelf-toggle="true"
          className={suggestAsset && !shelfOpen
            ? "inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-accent px-2 text-xs font-bold text-on-accent hover:bg-accent/90 sm:px-3"
            : toggleStyle}
          onClick={onToggleShelf}
        >
          {suggestAsset && <PackagePlus aria-hidden size={16} />}
          {copy("소재함", "Assets")}
        </button>
        <button
          type="button"
          aria-expanded={toolsOpen}
          aria-controls={toolsId}
          data-testid="studio-bg3d-mobile-more-tools-btn"
          className={toggleStyle}
          onClick={onToggleTools}
        >
          {compact ? copy("도구", "Tools") : copy("단계·배치", "Stage & layout")}
          <ChevronDown aria-hidden size={14} className={toolsOpen ? "rotate-180" : undefined} />
        </button>
        {!compact && sceneControls}
        {captureAction}
      </div>
      {notice}
      <div
        id={toolsId}
        data-testid="studio-bg3d-tools-drawer"
        className={toolsOpen ? "flex max-h-[38dvh] min-w-0 shrink-0 flex-col overflow-y-auto overscroll-contain border-b border-line bg-panel [word-break:keep-all] [&>*]:shrink-0" : "hidden"}
      >
        {compact && (
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1">
            {sceneControls}
          </div>
        )}
        {children}
      </div>
    </>
  );
}
