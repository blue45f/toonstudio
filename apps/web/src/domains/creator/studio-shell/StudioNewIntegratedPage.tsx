import { ArrowLeft, CheckCircle2, ChevronDown, LayoutTemplate, X } from "lucide-react";
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

import {
  createStudioTemplateHandoff,
  studioTemplateById,
  writeStudioTemplateHandoff,
  type StudioTemplateWorkspace,
} from "../project/template-catalog";
import { StudioNewIntegratedPage as StudioProjectCreatePage } from "./StudioProjectCreatePage";
import { StudioProjectCustomHeroStrip } from "./StudioProjectCustomHeroStrip";
import { STUDIO_SHAPE_CUSTOM_HREF, StudioShapePicker } from "./StudioShapePicker";
import { STUDIO_START_FORM_BACK_HREF } from "../workspace/start-entry";

const TEMPLATE_WORKSPACE_LABELS: Readonly<Record<StudioTemplateWorkspace, { readonly ko: string; readonly en: string }>> = {
  comic: { ko: "웹툰 캔버스", en: "Webtoon canvas" },
  draw: { ko: "드로잉 캔버스", en: "Drawing canvas" },
  storyboard: { ko: "스토리보드 작업실", en: "Storyboard workspace" },
  design: { ko: "표지·홍보 디자인", en: "Cover & promo design" },
  slides: { ko: "발표 자료 작업실", en: "Presentation workspace" },
};

/** 다른 화면이 형식·템플릿·이름 등을 넘겨 들어오면 그 값을 쓰는 양식을 그대로 연다. */
function wantsCustomForm(searchParams: URLSearchParams): boolean {
  return searchParams.get("mode") === "custom" || [...searchParams.keys()].some((key) => key !== "mode");
}

/**
 * 새 작품. 아무 값 없이 오면 모양으로 고르고 곧바로 편집기를 연다.
 * ⋯ '직접 정하기'(?mode=custom)나 다른 화면이 값을 넘긴 진입은 세 단계 양식을 쓴다.
 */
export function StudioNewIntegratedPage() {
  const [searchParams] = useSearchParams();
  return wantsCustomForm(searchParams) ? <StudioNewCustomForm /> : <StudioShapePicker />;
}

/** Preserve template intent while the existing new-project flow creates the document identity. */
function StudioNewCustomForm() {
  useBilingualI18nRevision();
  const [searchParams] = useSearchParams();
  useI18n((state) => state.lang);
  const bt = useBilingual("StudioNewIntegratedPage");
  const template = studioTemplateById(searchParams.get("template"));
  const workspaceLabel = template ? TEMPLATE_WORKSPACE_LABELS[template.recommendedWorkspace] : null;

  useEffect(() => {
    if (!template || typeof window === "undefined") return;
    writeStudioTemplateHandoff(
      window.localStorage,
      createStudioTemplateHandoff(template.id),
    );
  }, [template]);

  return (
    <>
      {/* 복귀 맥락 (A5): 양식으로 직행해 들어와도 시작 방법을 다시 고를 수 있게,
          관문(/create)으로 돌아가는 길을 위에 둔다. 강조색은 화면의 채움 단추 하나에만 쓰므로 글자 링크는 차분하게 둔다.
          머리줄의 ←가 이 길을 맡게 되면(작업 화면 머리줄 설정) 이 줄은 지운다.
          세로 정렬선은 아래 양식 칸(max-w-6xl)과 같게 맞춘다. */}
      <Container size="wide" className="py-0">
        <div className="mx-auto max-w-6xl">
          <Link
            href={STUDIO_START_FORM_BACK_HREF}
            data-studio-new-back-to-start=""
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-fg-2 underline-offset-4 hover:text-fg hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ArrowLeft size={15} aria-hidden />
            {bt("시작 방법 다시 고르기", "Choose another way to start")}
          </Link>
        </div>
      </Container>
      {template && workspaceLabel ? (
        <div className="min-w-0 border-b border-accent/25 bg-accent-soft/35">
          <Container size="wide" className="min-w-0 py-3">
            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-accent shadow-sm">
                  <LayoutTemplate size={18} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-semibold text-accent">
                    <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
                    <span className="break-words">{bt("템플릿 선택됨", "Template selected")}</span>
                  </span>
                  <strong className="mt-1 block break-words text-sm font-semibold text-fg [word-break:keep-all]">
                    {bt(template.titleKo, template.titleEn)}
                  </strong>
                  <details className="group mt-1">
                    <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      <span>{bt("선택한 템플릿 적용 안내", "Template defaults")}</span>
                      <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <p className="mt-0.5 break-words text-xs leading-5 text-fg-2 [word-break:keep-all]">
                      {bt(
                        `권장 작업실: ${workspaceLabel.ko} · 새 문서가 열리면 기본 구조를 적용해요.`,
                        `Recommended workspace: ${workspaceLabel.en} · Defaults apply when the new document opens.`,
                      )}
                    </p>
                  </details>
                </div>
              </div>
              <Link
                href={STUDIO_SHAPE_CUSTOM_HREF}
                className="inline-flex min-h-12 w-full min-w-0 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:text-fg sm:w-auto sm:shrink-0"
              >
                <X size={14} className="shrink-0" aria-hidden="true" />
                <span className="break-words">{bt("템플릿 없이 시작", "Start without template")}</span>
              </Link>
            </div>
          </Container>
        </div>
      ) : null}
      <StudioProjectCustomHeroStrip templateName={template ? bt(template.titleKo, template.titleEn) : null} />
      <StudioProjectCreatePage />
    </>
  );
}
