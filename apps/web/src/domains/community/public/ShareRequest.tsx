import { Suspense } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { SharePayload } from "@/shared/lib/share";

const ShareDialog = lazyRetry(async () => {
  const module = await import("@/shared/components/share-dialog");
  return { default: module.ShareDialog };
}, "ShareRequestDialog");

export interface ShareRequestProps {
  /** 누를 때마다 하나씩 커진다. 0이면 아직 아무것도 받지 않는다. */
  readonly request: number;
  readonly payload: SharePayload;
}

/** 더보기의 공유하기가 여는 공유 창. 닫으면 초점은 더보기 단추로 돌아간다. */
export function ShareRequest({ request, payload }: ShareRequestProps) {
  if (request === 0) return null;
  return (
    <Suspense fallback={null}>
      <ShareDialog
        key={request}
        defaultOpen
        payload={payload}
        trigger={
          <button
            type="button"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onFocus={() => document.querySelector<HTMLElement>(".scene-head__more")?.focus()}
          />
        }
      />
    </Suspense>
  );
}
