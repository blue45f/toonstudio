import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  StudioVirtualDynamicSpriteWorkspace,
  type DynamicSpriteLiveStudioSyncPayload,
} from "./StudioVirtualDynamicSpriteWorkspace";

export interface StudioVirtualDynamicSpriteStudioDisclosureProps {
  readonly onApplyToLiveStudio: (payload: DynamicSpriteLiveStudioSyncPayload) => void;
}

/**
 * 가상 스튜디오 '꾸미기' 사이드 패널 안에서 처음 펼칠 때만 마운트되는
 * 8프레임 다이내믹 스프라이트 · VFX 스튜디오 지연 로딩 경계 컴포넌트.
 */
export function StudioVirtualDynamicSpriteStudioDisclosure({
  onApplyToLiveStudio,
}: StudioVirtualDynamicSpriteStudioDisclosureProps) {
  const bt = useBilingual("VirtualSpaceSidePanelContent");
  const [open, setOpen] = useState(false);

  return (
    <details
      className="space-panel-section rounded-xl border border-line bg-panel/85 p-3 [word-break:keep-all]"
      data-testid="space-build-dynamic-sprite-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpen(true);
      }}
    >
      <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 text-xs font-bold text-fg">
        <span>{bt("8프레임 다이내믹 스프라이트 · VFX 스튜디오", "8-Frame Dynamic Sprite & VFX Studio")}</span>
        <span className="rounded-full border border-accent bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
          {bt("실시간 동기화", "Live Sync")}
        </span>
      </summary>
      {open ? (
        <div className="mt-3">
          <StudioVirtualDynamicSpriteWorkspace onApplyToLiveStudio={onApplyToLiveStudio} />
        </div>
      ) : null}
    </details>
  );
}
