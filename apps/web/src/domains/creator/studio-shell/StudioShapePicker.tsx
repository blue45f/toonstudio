import { ArrowRight, Check, ChevronDown, FileUp, LayoutTemplate, SlidersHorizontal, Undo2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { sceneMedia } from "@/shared/components/scene/scene-media";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  studioProjectFormatProfile,
  studioProjectFormatTemplate,
} from "../project/project-format-catalog";
import { resolveStudioModeCreationPlan } from "../workspace/mode-creation-plan";
import { STUDIO_START_GATEWAY_HREF } from "../workspace/start-entry";
import {
  CANVAS_WIDTH_MAX,
  readStudioCreateSize,
  studioCreateSizeErrorText,
} from "./studio-mode-project-create-helpers";
import { useStudioHistoryEntrySessionKey } from "./studio-mode-project-create-session";
import {
  launchStudioShape,
  STUDIO_EXTRA_SHAPE_FORMATS,
  STUDIO_PRIMARY_SHAPE_FORMATS,
  studioShapeCustomHref,
  type StudioShapeFormat,
} from "./studio-shape-launch";
import { STUDIO_QUICK_START_UNSAVED_HREF } from "./use-studio-quick-start-link";
import "./studio-shape-picker.css";

/** 지금의 세 단계 양식(이름·크기·장르를 미리 정하는 길). */
export const STUDIO_SHAPE_CUSTOM_HREF = "/studio/new?mode=custom";

const SHAPE_LABELS: Readonly<
  Record<
    StudioShapeFormat,
    { readonly ko: string; readonly en: string; readonly sizeKo: string; readonly sizeEn: string }
  >
> = {
  "vertical-webtoon": {
    ko: "세로 웹툰",
    en: "Vertical webtoon",
    sizeKo: "1080×8000px",
    sizeEn: "1080×8000px",
  },
  cuttoon: {
    ko: "4컷 SNS",
    en: "4-panel SNS",
    sizeKo: "1080×1080px · 4장",
    sizeEn: "1080×1080px · 4 cards",
  },
  "page-comic": {
    ko: "출판 페이지",
    en: "Print pages",
    sizeKo: "1600×2400px",
    sizeEn: "1600×2400px",
  },
  "motion-toon": {
    ko: "모션툰",
    en: "Motion toon",
    sizeKo: "1080×1920px",
    sizeEn: "1080×1920px",
  },
  illustration: {
    ko: "일러스트",
    en: "Illustration",
    sizeKo: "2048×2560px",
    sizeEn: "2048×2560px",
  },
};

type PanelArt = readonly [SceneId, string];

/** 컷 하나에 장면의 한 부분을 잘라 넣는다. 영상이 들어와도 장면 이름만 쓴다. */
function Panel({ art: [scene, focus] }: { readonly art: PanelArt }) {
  const picture = sceneMedia(scene).wide;
  return (
    <i>
      <img
        src={picture.small ?? picture.src}
        alt=""
        loading="lazy"
        decoding="async"
        style={{ objectPosition: focus }}
      />
    </i>
  );
}

const VERTICAL_PANELS: readonly PanelArt[] = [
  ["chase", "14% 55%"],
  ["chase", "46% 38%"],
  ["chase", "86% 30%"],
  ["sunset", "62% 60%"],
];
const CARD_PANELS: readonly PanelArt[] = [
  ["courier", "62% 30%"],
  ["draw", "60% 45%"],
  ["story", "55% 35%"],
  ["sunset", "60% 60%"],
];
const PAGE_PANELS: readonly (readonly PanelArt[])[] = [
  [
    ["story", "10% 20%"],
    ["story", "55% 40%"],
    ["story", "85% 80%"],
  ],
  [
    ["courier", "62% 28%"],
    ["courier", "20% 70%"],
  ],
];

/** 핵심 형식 3종을 실제 비율 종이로 보여 준다. */
function ShapePaper({ format }: { readonly format: (typeof STUDIO_PRIMARY_SHAPE_FORMATS)[number] }) {
  if (format === "vertical-webtoon") {
    return (
      <span className="studio-shape-paper" data-paper="vertical">
        {VERTICAL_PANELS.map((art) => (
          <Panel key={art.join()} art={art} />
        ))}
      </span>
    );
  }
  if (format === "cuttoon") {
    return (
      <span className="studio-shape-cards" data-paper="cards">
        {CARD_PANELS.map((art) => (
          <span key={art.join()} className="studio-shape-paper" data-paper="card">
            <Panel art={art} />
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="studio-shape-spread" data-paper="spread">
      {PAGE_PANELS.map((page) => (
        <span key={page[0]?.join()} className="studio-shape-paper" data-paper="page">
          {page.map((art) => (
            <Panel key={art.join()} art={art} />
          ))}
        </span>
      ))}
    </span>
  );
}

/**
 * 새 원고 시작(/studio/new).
 * 첫 화면은 형식 카드 3종(세로 웹툰 · 4컷 SNS · 출판 페이지)과 주 CTA "바로 그리기" 1개에 집중하고,
 * 템플릿·크기·추가 형식·세부 옵션은 닫힌 단일 깊이 <details>("직접 고르기")에 수납한다.
 */
export function StudioShapePicker() {
  const bt = useBilingual("StudioShapePicker");
  const locale = useI18n((state) => state.lang) === "ko" ? "ko" : "en";
  const navigate = useNavigate();
  const sessionKey = useStudioHistoryEntrySessionKey();
  const errorId = useId();
  const sizeErrorId = useId();
  const templateSelectId = useId();
  const widthInputId = useId();
  const heightInputId = useId();
  const starting = useRef(false);

  const [selectedFormat, setSelectedFormat] = useState<StudioShapeFormat>("vertical-webtoon");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [sizeOverride, setSizeOverride] = useState<{ width: string; height: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!busy || typeof window === "undefined") return;
    const reset = () => {
      starting.current = false;
      setBusy(false);
    };
    window.addEventListener("pageshow", reset);
    window.addEventListener("popstate", reset);
    return () => {
      window.removeEventListener("pageshow", reset);
      window.removeEventListener("popstate", reset);
    };
  }, [busy]);

  const activeProfile = studioProjectFormatProfile(selectedFormat);
  const activeTemplate = studioProjectFormatTemplate(activeProfile, templateId);
  const modePlan = resolveStudioModeCreationPlan(activeProfile.projectKind, activeTemplate.id);
  const customSize = sizeOverride ? readStudioCreateSize(sizeOverride) : null;
  const sizeError = customSize?.error ?? null;
  const sizeReason = sizeError ? studioCreateSizeErrorText(sizeError, bt) : null;
  const sizeReady = sizeError === null;
  const documentWidth = customSize?.width ?? modePlan.document.width;
  const documentHeight = customSize?.height ?? modePlan.document.height;
  const activeLabel = SHAPE_LABELS[selectedFormat];

  function selectFormat(format: StudioShapeFormat) {
    setSelectedFormat(format);
    setTemplateId(null);
    setSizeOverride(null);
    setFailed(false);
  }

  function handleStartDrawing() {
    if (starting.current || !sizeReady) return;
    starting.current = true;
    setBusy(true);
    setFailed(false);
    try {
      navigate(
        launchStudioShape({
          format: selectedFormat,
          templateId: activeTemplate.id,
          width: documentWidth,
          height: documentHeight,
          locale,
          sessionKey,
        }),
      );
    } catch {
      starting.current = false;
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <div
      className="studio-shape-page"
      data-route-ready="studio-new"
      data-studio-shape-picker="true"
      data-first-screen-decision="studio-new"
    >
      <header className="studio-shape-head">
        <h1>{bt("무엇을 그릴까요?", "What will you draw?")}</h1>
      </header>

      <div
        className="studio-shape-stage"
        role="group"
        aria-label={bt("형식", "Format")}
        data-first-screen-cards="3"
      >
        {STUDIO_PRIMARY_SHAPE_FORMATS.map((format) => {
          const label = SHAPE_LABELS[format];
          const active = selectedFormat === format;
          return (
            <button
              key={format}
              type="button"
              className="studio-shape min-h-11"
              data-shape={format}
              aria-pressed={active}
              aria-label={`${bt(label.ko, label.en)} · ${bt(label.sizeKo, label.sizeEn)}`}
              onClick={() => selectFormat(format)}
            >
              <span className="studio-shape__stand">
                <ShapePaper format={format} />
                {active ? (
                  <span className="studio-shape__badge">
                    <Check size={12} aria-hidden="true" />
                    <span>{bt("선택됨", "Selected")}</span>
                  </span>
                ) : null}
              </span>
              <span className="studio-shape__meta">
                <span className="studio-shape__label">{bt(label.ko, label.en)}</span>
                <span className="studio-shape__size tabular-nums">{bt(label.sizeKo, label.sizeEn)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="studio-shape-launch" data-studio-shape-launch="true">
        <p className="studio-shape-launch__summary tabular-nums [word-break:keep-all]" role="status" aria-atomic="true">
          <strong className="text-fg">{bt(activeLabel.ko, activeLabel.en)}</strong>
          <span className="text-fg-2">
            {" · "}
            {`${documentWidth} × ${documentHeight}px`}
          </span>
        </p>
        <button
          type="button"
          data-primary-decision="start-draw"
          data-tone="fill"
          disabled={busy || !sizeReady}
          aria-busy={busy || undefined}
          aria-describedby={failed ? errorId : sizeReason ? sizeErrorId : undefined}
          onClick={handleStartDrawing}
          className="studio-shape-cta min-h-12"
        >
          <span>{busy ? bt("여는 중…", "Opening…") : bt("바로 그리기", "Start drawing")}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>

      {sizeReason ? (
        <p id={sizeErrorId} role="alert" className="studio-shape-error">
          {sizeReason}
        </p>
      ) : null}

      {failed ? (
        <p id={errorId} role="alert" className="studio-shape-error">
          {bt(
            "이 브라우저에 저장하지 못했어요. 저장 공간을 확인해 주세요.",
            "This browser couldn't save. Check your storage.",
          )}{" "}
          <Link href={STUDIO_QUICK_START_UNSAVED_HREF}>{bt("저장 없이 그리기", "Draw without saving")}</Link>
        </p>
      ) : null}

      <details
        data-testid="studio-new-custom-options"
        className="studio-shape-custom group [word-break:keep-all]"
      >
        <summary className="studio-shape-custom__summary min-h-12">
          <span className="inline-flex min-w-0 items-center gap-2">
            <SlidersHorizontal size={16} aria-hidden="true" className="shrink-0 text-accent" />
            <span className="font-bold text-fg">{bt("직접 고르기", "Choose manually")}</span>
            <span className="text-xs font-medium text-fg-2">
              {bt("템플릿 · 크기 · 세부 옵션", "Templates, size & options")}
            </span>
          </span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="studio-shape-custom__body">
          <div className="studio-shape-custom__row">
            <span className="studio-shape-custom__heading">{bt("다른 형식", "Other formats")}</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label={bt("추가 형식", "More formats")}>
              {STUDIO_EXTRA_SHAPE_FORMATS.map((format) => {
                const label = SHAPE_LABELS[format];
                const active = selectedFormat === format;
                return (
                  <button
                    key={format}
                    type="button"
                    data-shape={format}
                    aria-pressed={active}
                    onClick={() => selectFormat(format)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                      active
                        ? "border-accent bg-accent-soft text-fg"
                        : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                    }`}
                  >
                    <span>{bt(label.ko, label.en)}</span>
                    <span className="text-xs font-medium tabular-nums text-fg-2">
                      {bt(label.sizeKo, label.sizeEn)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="studio-shape-custom__row studio-shape-custom__fields">
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-fg-2" htmlFor={templateSelectId}>
              <span>{bt("템플릿", "Template")}</span>
              <select
                id={templateSelectId}
                value={activeTemplate.id}
                onChange={(event) => {
                  setTemplateId(event.target.value);
                  setSizeOverride(null);
                }}
                className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm font-semibold text-fg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {activeProfile.templates.map((option) => (
                  <option key={option.id} value={option.id}>
                    {bt(option.labelKo, option.labelEn)}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid min-w-0 gap-1.5">
              <span className="text-xs font-semibold text-fg-2">{bt("크기 직접 입력", "Custom size")}</span>
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={widthInputId}>
                  {bt("너비(px)", "Width (px)")}
                </label>
                <input
                  id={widthInputId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={CANVAS_WIDTH_MAX}
                  step={1}
                  aria-label={bt("너비(px)", "Width (px)")}
                  aria-invalid={sizeError?.field === "width" || undefined}
                  value={sizeOverride?.width ?? String(modePlan.document.width)}
                  onChange={(event) =>
                    setSizeOverride({
                      width: event.target.value,
                      height: sizeOverride?.height ?? String(modePlan.document.height),
                    })
                  }
                  className="min-h-11 w-28 rounded-xl border border-line bg-card px-3 text-sm font-semibold tabular-nums text-fg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <span aria-hidden="true" className="text-sm font-semibold text-fg-2">
                  ×
                </span>
                <label className="sr-only" htmlFor={heightInputId}>
                  {bt("높이(px)", "Height (px)")}
                </label>
                <input
                  id={heightInputId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  aria-label={bt("높이(px)", "Height (px)")}
                  aria-invalid={sizeError?.field === "height" || undefined}
                  value={sizeOverride?.height ?? String(modePlan.document.height)}
                  onChange={(event) =>
                    setSizeOverride({
                      width: sizeOverride?.width ?? String(modePlan.document.width),
                      height: event.target.value,
                    })
                  }
                  className="min-h-11 w-28 rounded-xl border border-line bg-card px-3 text-sm font-semibold tabular-nums text-fg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                {sizeOverride ? (
                  <button
                    type="button"
                    onClick={() => setSizeOverride(null)}
                    className="inline-flex min-h-11 items-center rounded-xl px-2.5 text-xs font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {bt("기본 크기", "Reset size")}
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <nav
            className="studio-shape-custom__row studio-shape-custom__links"
            aria-label={bt("세부 시작 옵션", "More start options")}
          >
            <Link
              href={studioShapeCustomHref({
                format: selectedFormat,
                templateId,
                width: sizeOverride && sizeReady && customSize?.width != null ? customSize.width : undefined,
                height: sizeOverride && sizeReady && customSize?.height != null ? customSize.height : undefined,
              })}
              className="studio-shape-custom__link min-h-11"
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>{bt("세부 설정 열기", "Detailed setup")}</span>
            </Link>
            <Link href="/studio/templates" className="studio-shape-custom__link min-h-11">
              <LayoutTemplate size={15} aria-hidden="true" />
              <span>{bt("템플릿", "Templates")}</span>
            </Link>
            <Link href="/studio/import" className="studio-shape-custom__link min-h-11">
              <FileUp size={15} aria-hidden="true" />
              <span>{bt("파일 열기", "Open file")}</span>
            </Link>
            <Link href={STUDIO_START_GATEWAY_HREF} className="studio-shape-custom__link min-h-11">
              <Undo2 size={15} aria-hidden="true" />
              <span>{bt("시작 방법", "Ways to start")}</span>
            </Link>
          </nav>
        </div>
      </details>
    </div>
  );
}
