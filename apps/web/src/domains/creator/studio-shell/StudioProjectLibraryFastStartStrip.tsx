import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { StudioFormatVisualCardsGrid } from "./StudioFormatVisualCards";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioProjectLibraryFastStartStrip", ko, en);

export function StudioProjectLibraryFastStartStrip({
  className,
  columns = 2,
}: {
  readonly className?: string;
  readonly columns?: 2 | 4;
} = {}) {
  useBilingualI18nRevision();

  return (
    <nav
      aria-label={bi("작업 시작 방식", "Ways to start creating")}
      data-studio-fast-start-strip="true"
      className={cn(
        "studio-vivid-start-grid grid h-full auto-rows-fr grid-cols-2 gap-3",
        columns === 4 && "xl:grid-cols-4!",
        className,
      )}
    >
      <StudioFormatVisualCardsGrid />
    </nav>
  );
}
