import { ArrowUpRight } from "lucide-react";
import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";

import Link from "@/shared/navigation/router-link";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioProjectLibraryFastStartStrip", ko, en);

type FastStartTone = "draw" | "character" | "3d" | "market";

interface FastStartItem {
  readonly id: string;
  readonly tone: FastStartTone;
  readonly href: string;
  readonly kind: WorkflowVisual;
  readonly labelKo: string;
  readonly labelEn: string;
}

const FAST_START_ITEMS = [
  {
    id: "webtoon-vertical",
    tone: "draw",
    href: "/studio/new?kind=webtoon&template=webtoon-vertical",
    kind: "create",
    labelKo: "세로 웹툰 시작",
    labelEn: "Start a webtoon",
  },
  {
    id: "four-cut-classic",
    tone: "character",
    href: "/studio/new?kind=four-cut&template=four-cut-classic",
    kind: "storyboard",
    labelKo: "4컷 만화 시작",
    labelEn: "Start a 4-panel comic",
  },
  {
    id: "bg3d-stage",
    tone: "3d",
    href: "/studio/bg3d",
    kind: "spatial",
    labelKo: "3D 장면 만들기",
    labelEn: "Build a 3D scene",
  },
  {
    id: "psd-image-import",
    tone: "market",
    href: "/studio/import",
    kind: "recovery",
    labelKo: "원고 파일 불러오기",
    labelEn: "Import a manuscript",
  },
] as const satisfies readonly FastStartItem[];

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
      {FAST_START_ITEMS.map((item) => {
        return (
          <Link
            key={item.id}
            href={item.href}
            data-studio-fast-start-item={item.id}
            data-fast-start-tone={item.tone}
            className="studio-vivid-start-tile fx-press group min-h-11 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <WorkflowIllustration kind={item.kind} decorative className="studio-library-start-art" />
            <span className="studio-vivid-start-copy">
              <span className="studio-vivid-start-label">
                {bi(item.labelKo, item.labelEn)}
              </span>
            </span>
            <ArrowUpRight size={16} aria-hidden="true" className="studio-vivid-start-arrow" />
          </Link>
        );
      })}
    </nav>
  );
}
