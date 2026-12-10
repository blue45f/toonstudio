import { ImageOff } from "lucide-react";
import { useState } from "react";

import { apiPath } from "@/platform/api";
import type { CreatorMarketplaceReviewAttachment } from "@/shared/lib/creator-marketplace-review-photo-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { marketReviewPhotoContentPath } from "../models/market-review-photo";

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
  if (attachments.length === 0) return null;
  return (
    <ul aria-label={bt("리뷰 사진", "Review photos")} className="mt-3 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
      {attachments.map((attachment, index) => {
        const path = marketReviewPhotoContentPath(resourceId, attachment);
        if (!path) return null;
        const src = apiPath(path);
        return <li key={attachment.id} className="min-w-0">
          <a href={src} target="_blank" rel="noopener noreferrer" className="block min-h-11 min-w-11 overflow-hidden rounded-lg border border-line bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" aria-label={bt(`리뷰 사진 ${index + 1} 크게 보기`, `Open review photo ${index + 1}`)}>
            <span className="block aspect-[4/3]"><MarketReviewPhotoImage key={src} src={src} label={bt(`리뷰 사진 ${index + 1}`, `Review photo ${index + 1}`)} /></span>
          </a>
        </li>;
      })}
    </ul>
  );
}
