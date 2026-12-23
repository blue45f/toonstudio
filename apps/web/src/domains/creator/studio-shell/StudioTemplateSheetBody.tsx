import { ArrowRight, CheckCircle2, ChevronDown, Heart } from "lucide-react";
import { useMemo } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  createStudioTemplateHandoff,
  defaultStudioTemplateValues,
  studioTemplateStartHref,
  writeStudioTemplateHandoff,
  type StudioTemplateCatalogItem,
} from "../project/template-catalog";
import { planStudioTemplateApplication } from "../project/template-system";
import { StudioTemplateVisualPreview } from "./StudioTemplateVisualPreview";
import { TEMPLATE_CATEGORY_LABELS } from "./studio-template-labels";

/** 고른 템플릿 하나: 큰 미리보기, 시작 단추 하나, 접힌 구성표. */
export function StudioTemplateSheetBody({
  locale,
  template,
  favorite,
  onToggleFavorite,
}: {
  readonly locale: string;
  readonly template: StudioTemplateCatalogItem;
  readonly favorite: boolean;
  readonly onToggleFavorite: () => void;
}) {
  const bt = useBilingual("StudioTemplatesPage.preview");
  const plan = useMemo(
    () => planStudioTemplateApplication(template.definition, defaultStudioTemplateValues(template)),
    [template],
  );
  const title = bt(template.titleKo, template.titleEn);
  const composition = template.definition.composition;
  const pageCount = composition?.pages.length ?? 0;
  const panelCount = composition?.pages.reduce((total, page) => total + page.panelCount, 0) ?? 0;
  const statusReady = plan.status === "ready";

  const prepareHandoff = () => {
    if (typeof window === "undefined") return;
    writeStudioTemplateHandoff(window.localStorage, createStudioTemplateHandoff(template.id));
  };

  return (
    <aside aria-label={bt("선택한 템플릿 구성", "Selected template structure")} className="grid gap-4">
      <StudioTemplateVisualPreview template={template} locale={locale} showNavigation />
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 text-xl font-bold text-fg [word-break:keep-all]">{title}</h2>
          <span className="text-sm text-fg-2">{bt(TEMPLATE_CATEGORY_LABELS[template.category].ko, TEMPLATE_CATEGORY_LABELS[template.category].en)}</span>
        </div>
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-pressed={favorite}
          aria-label={bt("즐겨찾기 전환", "Toggle favorite")}
          style={{ minHeight: "44px", minWidth: "44px" }}
          className={cn(
            "grid size-11 min-h-11 min-w-11 place-items-center rounded-xl border transition-colors",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70",
            favorite
              ? "border-accent/40 bg-accent-soft text-accent"
              : "border-line bg-panel text-fg-3 hover:text-fg",
          )}
        >
          <Heart size={18} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      </div>
      <Link
        href={studioTemplateStartHref(template.id)}
        onClick={prepareHandoff}
        className={cn(
          "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-base font-bold text-on-accent",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2",
        )}
      >
        {bt("이 템플릿으로 시작", "Start with this template")}
        <ArrowRight size={17} aria-hidden="true" />
      </Link>
      <details className="group rounded-2xl border border-line bg-panel/70 px-3.5 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("구성·레이어·권리 상세 보기", "View structure, layers & rights")}</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/60 pb-3 pt-2.5">
          <p className="m-0 mb-2.5 text-xs font-semibold text-fg-2">
            {bt("콘티 + 선화 + 밑색 + 말풍선 레이어 기본 포함", "Includes storyboard + line + flat color + balloon layers")}
          </p>
          <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt(template.descriptionKo, template.descriptionEn)}</p>

          <dl className="mt-3 grid grid-cols-4 divide-x divide-line/60 border-y border-line/60 py-2.5 text-center">
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("페이지", "Pages")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{pageCount}</dd>
            </div>
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("컷", "Panels")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{panelCount}</dd>
            </div>
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("슬롯", "Slots")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{template.definition.slots.length}</dd>
            </div>
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("레이어", "Layers")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{composition?.layerLabels.length ?? 0}</dd>
            </div>
          </dl>

          {composition ? (
            <div className="mt-3 border-b border-line/60 pb-3">
              <span className="block text-xs font-semibold text-fg">{bt(composition.canvasLabelKo, composition.canvasLabelEn)}</span>
              {locale.startsWith("ko") ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {composition.layerLabels.slice(0, 6).map((label) => (
                    <span key={label} className="rounded-md bg-card px-2 py-0.5 text-xs font-medium text-fg-2">
                      {label}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {locale.startsWith("ko") ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {template.tags.map((tag) => (
                <span key={tag} className="rounded-full bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
          <p className="mt-3 flex items-center gap-2 text-xs font-semibold text-fg-2">
            <CheckCircle2 size={15} className={statusReady ? "shrink-0 text-success" : "shrink-0 text-warning"} aria-hidden="true" />
            <span>
              {statusReady
                ? bt("안전한 기본값으로 바로 시작할 수 있어요", "Ready with safe defaults")
                : bt("이미지 사용 조건을 시작 전에 확인해요", "Review image rights before starting")}
            </span>
          </p>
        </div>
      </details>

    </aside>
  );
}
