import { Suspense, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyStudioManualSpectaclePanel = lazyRetry(
  () =>
    import("../interactive-manual-spectacle/StudioManualSpectaclePanel").then((module) => ({
      default: module.StudioManualSpectaclePanel,
    })),
  "StudioManualSpectaclePanel",
);

/**
 * 사용 설명 패널로 가는 하나뿐인 진입점. 썸네일 단추 밖, 꾸미기 패널에 한 번만 둔다.
 * 닫혀 있는 동안은 패널 코드를 불러오지 않는다.
 */
export function StudioVirtualSpaceManualDisclosure() {
  const bt = useBilingual("StudioVirtualSpaceManualDisclosure");
  const [open, setOpen] = useState(false);
  return (
    <details
      data-testid="studio-manual-spectacle-disclosure"
      className="space-panel-section rounded-xl border border-line bg-panel p-3 text-left"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg [word-break:keep-all]">
        {bt("사용 설명 보기", "How it works")}
      </summary>
      {open ? (
        <div className="mt-3 border-t border-line pt-3">
          <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("불러오는 중…", "Loading…")}</p>}>
            <LazyStudioManualSpectaclePanel />
          </Suspense>
        </div>
      ) : null}
    </details>
  );
}
