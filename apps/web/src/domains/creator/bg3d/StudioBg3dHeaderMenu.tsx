import { CirclePlay, LayoutTemplate, MoreHorizontal } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { studioBg3dClassNames, STUDIO_BG3D_ICON_BUTTON } from "./studio-bg3d-editor-ui";

const ITEM = "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-semibold text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:text-fg-3 inert:text-fg-3";

interface Props {
  readonly modelerPath: string;
  /** 라우터 안에서는 앱 안 이동, 밖에서는 일반 링크로 연다. */
  readonly routed: boolean;
  readonly locked: boolean;
  readonly guideOpen: boolean;
  readonly onGuideOpenChange: (open: boolean) => void;
  readonly onOpenTemplates?: () => void;
}

/**
 * 자주 안 쓰는 길을 모은 ⋯. 편집기 창의 초점 순환과 Esc가 창 안 요소만 다루므로
 * 바깥으로 띄우지 않고 머리줄 안에서 펼친다.
 */
export function StudioBg3dHeaderMenu({ modelerPath, routed, locked, guideOpen, onGuideOpenChange, onOpenTemplates }: Props) {
  const bt = useBilingual("StudioBg3dHeaderMenu");
  const root = useRef<HTMLDetailsElement>(null);
  const close = () => { if (root.current) root.current.open = false; };

  useEffect(() => {
    const menu = root.current;
    if (!menu) return undefined;
    const closeOutside = (event: Event) => {
      if (menu.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!menu.open) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        menu.open = false;
        menu.querySelector("summary")?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = [...menu.querySelectorAll<HTMLElement>("[data-bg3d-more-item]:not(:disabled, [inert])")];
      if (!items.length) return;
      event.preventDefault();
      const at = items.findIndex((item) => item === document.activeElement);
      const next = event.key === "ArrowDown" ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1;
      items[next]?.focus({ preventScroll: true });
    };
    menu.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      menu.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);

  const modeler = {
    "data-testid": "bg3d-open-hybrid-dcc-link",
    "data-bg3d-more-item": true,
    inert: locked || undefined,
    className: ITEM,
    onClick: close,
  } as const;
  const modelerBody = <>
    <StudioToolArtwork tool="model" className="[--studio-tool-art-size:20px]" />
    {STUDIO_3D_ACTION_LABELS.precisionModeler}
  </>;

  return (
    <details ref={root} data-testid="bg3d-header-more" className="group/more relative shrink-0"
      onToggle={(event) => {
        // 열려 있는 동안의 Esc는 편집기가 아니라 이 목록이 받는다.
        if (event.currentTarget.open) event.currentTarget.dataset.studioEscapeScope = "true";
        else delete event.currentTarget.dataset.studioEscapeScope;
      }}>
      <summary aria-label={bt("편집기 메뉴", "Editor menu")} title={bt("편집기 메뉴", "Editor menu")}
        className={studioBg3dClassNames(STUDIO_BG3D_ICON_BUTTON, "cursor-pointer list-none group-open/more:bg-raised group-open/more:text-fg [&::-webkit-details-marker]:hidden")}>
        <MoreHorizontal size={19} aria-hidden />
      </summary>
      <div className="absolute right-0 top-full z-50 mt-1.5 grid w-56 rounded-xl border border-line bg-panel p-1.5 shadow-lg">
        {onOpenTemplates ? (
          <button type="button" data-bg3d-more-item disabled={locked} className={ITEM}
            onClick={() => { close(); onOpenTemplates(); }}>
            <LayoutTemplate size={19} aria-hidden />{bt("장면 템플릿", "Scene templates")}
          </button>
        ) : null}
        {routed ? <Link to={modelerPath} {...modeler}>{modelerBody}</Link> : <a href={modelerPath} {...modeler}>{modelerBody}</a>}
        <button type="button" data-testid="bg3d-motion-guide-toggle" data-bg3d-more-item className={ITEM}
          aria-expanded={guideOpen} aria-controls="bg3d-motion-guide-region"
          onClick={() => {
            // 닫힌 목록 안에는 초점을 둘 수 없다. 여는 단추로 돌려준다.
            root.current?.querySelector("summary")?.focus({ preventScroll: true });
            close();
            onGuideOpenChange(!guideOpen);
          }}>
          <CirclePlay size={19} aria-hidden />
          {guideOpen ? bt("4초 가이드 닫기", "Close 4-second guide") : bt("4초 가이드", "4-second guide")}
        </button>
      </div>
    </details>
  );
}
