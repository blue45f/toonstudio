import { useState } from "react";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 개요의 주인공인 표지와 한 줄 소개. 표지가 없으면 아무것도 그리지 않는다(머리의 첫 글자 표지가 대신한다). */
export function ProductionOverviewCoverStage({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const bt = useBilingual("ProductionOverviewCoverStage");
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const coverImageUrl = aggregate.coverImageUrl ?? null;
  if (!coverImageUrl || failedCoverUrl === coverImageUrl) return null;
  const brief = [...aggregate.projectBriefs].sort((a, b) => b.revision - a.revision)[0] ?? null;
  const logline = brief?.logline.trim() ? brief.logline : null;
  return (
    <figure aria-label={bt("작품 표지와 소개", "Work cover and introduction")} className="min-w-0">
      <img
        src={coverImageUrl}
        alt={formatI18nTemplate(bt("{v0} 표지", "{v0} cover"), { v0: aggregate.title })}
        width={768}
        height={1024}
        fetchPriority="high"
        onError={() => setFailedCoverUrl(coverImageUrl)}
        className="h-[42svh] w-full rounded-xl object-cover object-[50%_30%] lg:h-auto lg:max-h-[68svh]"
      />
      {logline ? <figcaption className="mt-3 line-clamp-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">{logline}</figcaption> : null}
    </figure>
  );
}
