import { ImageOff } from "lucide-react";
import { useMemo, useState } from "react";

import { apiPath } from "@/platform/api";
import type { CreatorMarketplaceReviewAttachment } from "@/shared/lib/creator-marketplace-review-photo-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { marketReviewPhotoContentPath } from "../models/market-review-photo";
import {
  MarketReviewPhotoLightboxDialog,
  type MarketReviewLightboxItem,
} from "./MarketReviewPhotoLightboxDialog";

export function MarketReviewPhotoImage({ src, label }: { readonly src: string | null; readonly label: string }) {
  const [failed, setFailed] = useState(false);
  return src && !failed
    ? <img src={src} alt={label} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-contain" />
    : <span className="flex h-full min-h-20 items-center justify-center gap-2 px-3 text-center text-xs text-fg-2 [word-break:keep-all]"><ImageOff className="size-4 shrink-0" aria-hidden="true" />{label}</span>;
}

export function MarketReviewPhotos({ resourceId, attachments }: {
  readonly resourceId: string;
  readonly attachments: readonly CreatorMarketplaceReviewAttachment[];
}) {
  const bt = useBilingual("MarketReviewPhotos");
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const items = useMemo<readonly MarketReviewLightboxItem[]>(() => {
    const valid: MarketReviewLightboxItem[] = [];
    for (const attachment of attachments) {
      const path = marketReviewPhotoContentPath(resourceId, attachment);
      if (!path) continue;
      const index = valid.length + 1;
      valid.push({
        id: attachment.id,
        src: apiPath(path),
        label: bt(`리뷰 사진 ${index}`, `Review photo ${index}`),
      });
    }
    return valid;
  }, [attachments, bt, resourceId]);

  if (items.length === 0) return null;

  return (
    <>
      <ul aria-label={bt("리뷰 사진", "Review photos")} className="mt-3 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((item, index) => (
          <li key={item.id} className="min-w-0">
            <button
              type="button"
              onClick={() => setActiveIndex(index)}
              aria-label={bt(`리뷰 사진 ${index + 1} 크게 보기`, `Open review photo ${index + 1}`)}
              className="block min-h-11 min-w-11 w-full cursor-pointer overflow-hidden rounded-lg border border-line bg-card p-0 text-left transition-colors duration-150 hover:border-accent/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <span className="block aspect-[4/3]">
                <MarketReviewPhotoImage key={item.src} src={item.src} label={item.label} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <MarketReviewPhotoLightboxDialog
        items={items}
        activeIndex={activeIndex}
        onChangeIndex={setActiveIndex}
        onClose={() => setActiveIndex(null)}
      />
    </>
  );
}
