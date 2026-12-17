import * as Dialog from "@radix-ui/react-dialog";
import { Grip, HelpCircle, Info, LayoutList, X } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { PictureGrid, PictureTile } from "../scene/PictureTile";
import type { SceneId } from "../scene/scene-media";
import { requestSiteBetaNotice } from "../site-header-beta-notice-store";
import { SITE_NAVIGATION_ITEMS } from "../site-navigation";
import { workspaceNavigationContext, workspaceNavigationHref } from "./workspace-navigation-model";

import "./workspace-all-panel.css";

interface CreationTile {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  readonly to: string;
  readonly scene: SceneId;
}

/** 예전 '제작 바로가기' 줄과 '작업실 바로가기' 줄의 목적지. 연재 관리는 레일의 '연재' 칸과 겹쳐서 뺐다. 목적지는 사이트 지도와 같다. */
const CREATION_TILES: readonly CreationTile[] = [
  { id: "canvas", ko: "작품 시작", en: "New work", to: SITE_NAVIGATION_ITEMS.make.href, scene: "draw" },
  { id: "bg3d", ko: "배경·3D", en: "3D stage", to: SITE_NAVIGATION_ITEMS.bg3d.href, scene: "harbor" },
  { id: "character", ko: "캐릭터", en: "Characters", to: SITE_NAVIGATION_ITEMS.shaper.href, scene: "adjust" },
  { id: "virtual-studio", ko: "가상 스튜디오", en: "Studio space", to: SITE_NAVIGATION_ITEMS.virtualStudio.href, scene: "crew" },
  // 예전 '작업실 바로가기' 줄의 마지막 단계. 만들기 → 배경 → 내 작업 → 연재 다음의 검수·내보내기.
  { id: "publish", ko: "검수·내보내기", en: "Review & export", to: SITE_NAVIGATION_ITEMS.publish.href, scene: "share" },
];

/**
 * 레일 아래 '전체'. 만들기 지름길은 그림 칸으로, 모든 기능 목록·도움말·베타 안내는 한 줄씩 둔다.
 * 넓은 화면에서만 레일에 보인다(폰은 아래 탭의 '더보기'가 같은 일을 한다).
 */
export function WorkspaceAllPanel({ current = false }: { readonly current?: boolean }) {
  const bt = useBilingual("WorkspaceAllPanel");
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  // 지금 작품 맥락(?project=)은 3D 배경·캐릭터로 넘어갈 때도 그대로 따라간다.
  const context = workspaceNavigationContext(pathname, search);
  const close = () => setOpen(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="workspace-support-link" data-workspace-all="true" aria-current={current ? "page" : undefined}>
          <Grip size={17} strokeWidth={1.6} aria-hidden="true" />
          <span>{bt("전체", "All")}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="workspace-all__scrim" />
        <Dialog.Content className="workspace-all" aria-describedby={undefined}>
          <div className="workspace-all__head">
            <Dialog.Title className="workspace-all__title">{bt("전체", "All")}</Dialog.Title>
            <Dialog.Close className="workspace-all__close" aria-label={bt("닫기", "Close")}>
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <PictureGrid label={bt("만들기", "Create")} min="8.5rem">
            {CREATION_TILES.map((tile) => (
              <PictureTile key={tile.id} label={bt(tile.ko, tile.en)} scene={tile.scene} to={workspaceNavigationHref(tile.to, context)} ratio="photo" onSelect={close} />
            ))}
          </PictureGrid>
          <nav className="workspace-all__links" aria-label={bt("더 보기", "More")}>
            <Link href="/sitemap" className="workspace-all__link" onClick={close}>
              <LayoutList size={18} aria-hidden="true" />
              <span>{bt("모든 기능", "Everything")}</span>
            </Link>
            <Link href="/help" className="workspace-all__link" onClick={close}>
              <HelpCircle size={18} aria-hidden="true" />
              <span>{bt("도움말", "Help")}</span>
            </Link>
            <button
              type="button"
              className="workspace-all__link"
              data-site-beta-entry="true"
              onClick={() => { close(); requestSiteBetaNotice(null); }}
            >
              <Info size={18} aria-hidden="true" />
              <span>{bt("베타 안내", "Beta notice")}</span>
            </button>
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
