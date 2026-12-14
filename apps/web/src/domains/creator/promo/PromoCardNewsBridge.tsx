import { useId, useMemo, useState } from "react";
import { Check, Copy, Download, ExternalLink, FileText, LayoutGrid } from "lucide-react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  buildPromoCardNewsPack,
  PROMO_CARD_NEWS_COVER_HEIGHT,
  PROMO_CARD_NEWS_COVER_IMAGE,
  PROMO_CARD_NEWS_COVER_WIDTH,
  PROMO_CARD_NEWS_JSON_FILENAME,
  PROMO_CARD_NEWS_PRESETS,
  PROMO_CARD_NEWS_VERIFIED_DRAFT,
  type PromoCardNewsPresetId,
} from "./promo-card-news-bridge";
import { downloadPromoBlob } from "./promo-media";
import { PromoCardNewsExportControls } from "./PromoCardNewsExportControls";
import type { PromoProject } from "./promo-model";
import type { PromoHookArchetypeId } from "./studio-promo-csv";

export interface PromoCardNewsBridgeProps {
  readonly project: PromoProject;
  readonly hookArchetype: PromoHookArchetypeId;
  readonly disabled?: boolean;
  readonly onStatusMessage?: (message: string) => void;
}

export function PromoCardNewsBridge({
  project,
  hookArchetype,
  disabled = false,
  onStatusMessage,
}: PromoCardNewsBridgeProps) {
  const bt = useBilingual("PromoCardNewsBridge");
  const idPrefix = useId();
  const [presetId, setPresetId] = useState<PromoCardNewsPresetId>(
    () => (project.ratio === "9:16" ? "reels-shorts-9x16" : "ig-feed-4x5"),
  );
  const [coverImageFailed, setCoverImageFailed] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<"json" | "brief" | null>(null);
  const [notice, setNotice] = useState("");

  const pack = useMemo(
    () => buildPromoCardNewsPack(project, { presetId, hookArchetype }),
    [project, presetId, hookArchetype],
  );

  const handleCopyJson = async () => {
    const ok = await copyText(pack.serializedJson);
    setCopiedTarget(ok ? "json" : null);
    const nextMessage = ok
      ? bt(
          "Canva 4장 런칭 카드뉴스 전달 JSON을 복사했어요. 사용 전 Canva에서 무료·구독 포함 여부와 비용을 확인하세요.",
          "Copied the 4-card launch JSON. Before use, check costs and whether the resources are free or included in your Canva plan.",
        )
      : bt(
          "클립보드에 복사하지 못했어요. 아래 JSON 파일 저장을 이용해 주세요.",
          "Could not copy JSON. Please use the JSON download button below.",
        );
    setNotice(nextMessage);
    onStatusMessage?.(nextMessage);
  };

  const handleCopyBrief = async () => {
    const ok = await copyText(pack.slidesAndDocsBriefText);
    setCopiedTarget(ok ? "brief" : null);
    const nextMessage = ok
      ? bt(
          "Google Slides·Docs용 4장 카드뉴스 카피 브리프를 복사했어요.",
          "Copied Google Slides and Docs copy brief.",
        )
      : bt(
          "카피 브리프를 클립보드에 복사하지 못했어요. 아래 미리보기에서 직접 선택해 복사해 주세요.",
          "Could not copy brief. Copy manually from the preview below.",
        );
    setNotice(nextMessage);
    onStatusMessage?.(nextMessage);
  };

  const handleDownloadJson = () => {
    downloadPromoBlob(
      new Blob([pack.serializedJson], { type: "application/json;charset=utf-8" }),
      PROMO_CARD_NEWS_JSON_FILENAME,
    );
    const nextMessage = bt(
      "4장 런칭 카드뉴스 JSON을 저장했어요.",
      "Saved 4-card launch JSON file.",
    );
    setNotice(nextMessage);
    onStatusMessage?.(nextMessage);
  };

  const headingId = `${idPrefix}-title`;

  return (
    <section
      className="promo-card"
      data-testid="promo-card-news-bridge"
      aria-labelledby={headingId}
    >
      <div className="promo-section-head">
        <div className="min-w-0">
          <h2 id={headingId} className="flex items-center gap-2 [word-break:keep-all]">
            <LayoutGrid size={16} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bt("Canva 4컷 SNS 런칭 카드뉴스 브리지", "Canva 4-Card SNS Launch Bridge")}</span>
          </h2>
          <p className="promo-muted mt-1 [word-break:keep-all]">
            {bt(
              "현재 컷·대사·오프닝 훅을 표지 훅 → 갈등·전환 → 인물 매력 → 연재 CTA 4장 카드뉴스와 Google Slides·Docs 카피로 바로 조립해요.",
              "Assemble your cuts, lines, and opening hook into 4 SNS launch cards and a Google Slides/Docs copy brief.",
            )}
          </p>
        </div>
      </div>

      <ul
        className="promo-chip-row tabular-nums"
        aria-label={bt("카드뉴스 규격 및 사용 요청 정책", "Card news specification and requested usage policy")}
      >
        <li className="promo-chip" data-testid="card-news-slide-count">
          {bt("4장 구성", "4 cards")}
        </li>
        <li className="promo-chip" data-testid="card-news-dimensions">
          {pack.preset.width}×{pack.preset.height} ({pack.preset.ratio})
        </li>
        <li
          className="promo-chip gap-1 [word-break:keep-all]"
          data-testid="card-news-usage-policy"
        >
          <FileText size={12} className="shrink-0" aria-hidden="true" />
          <span>{bt("무료·구독 포함만 요청", "Request free or included only")}</span>
        </li>
      </ul>
      <p className="promo-muted mt-1 [word-break:keep-all]">
        {bt("외부 계정을 확인하거나 결제를 차단하지 않아요. 사용 전 Canva·Google에서 비용을 확인하세요.",
          "External accounts are not verified and billing is not blocked. Check costs in Canva or Google before use.")}
      </p>

      <div
        className="mt-3 flex flex-wrap gap-2"
        role="group"
        aria-label={bt("SNS 카드뉴스 비율 프리셋 선택", "Select SNS card news ratio preset")}
      >
        {(Object.values(PROMO_CARD_NEWS_PRESETS)).map((preset) => {
          const active = preset.id === presetId;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              data-testid={`card-news-preset-${preset.id}`}
              onClick={() => setPresetId(preset.id)}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {preset.shortLabelKo}
            </button>
          );
        })}
      </div>

      <div
        className="atelier-surface-card ink-frame mt-3 flex flex-col gap-3 rounded-xl border border-line bg-card p-3 sm:flex-row sm:items-center"
        data-testid="card-news-verified-draft"
      >
        {!coverImageFailed ? (
          <img
            src={PROMO_CARD_NEWS_COVER_IMAGE}
            width={PROMO_CARD_NEWS_COVER_WIDTH}
            height={PROMO_CARD_NEWS_COVER_HEIGHT}
            loading="lazy"
            decoding="async"
            alt={bt(
              "아틀리에 오크 책상 위 4컷 웹툰 카드와 세필 펜 표지 일러스트",
              "Sunlit ToonStudio oak desk with 4-panel webtoon cards and ink pens cover art",
            )}
            onError={() => setCoverImageFailed(true)}
            className="aspect-video w-full shrink-0 rounded-lg border border-line object-cover sm:w-40"
          />
        ) : (
          <div className="flex aspect-video w-full shrink-0 items-center justify-center rounded-lg border border-line bg-panel px-2 text-center text-xs font-semibold text-fg-2 sm:w-40">
            {bt("아틀리에 표지 배경", "Atelier cover art")}
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1.5 text-xs leading-relaxed">
          <strong className="block font-semibold text-fg [word-break:keep-all]">
            {PROMO_CARD_NEWS_VERIFIED_DRAFT.title}
          </strong>
          <p className="m-0 text-fg-2 tabular-nums [word-break:keep-all]">
            {bt(
              `Canva 기존 초안(${PROMO_CARD_NEWS_VERIFIED_DRAFT.designId}) · ${pack.preset.platformHintKo}`,
              `Existing Canva draft (${PROMO_CARD_NEWS_VERIFIED_DRAFT.designId})`,
            )}
          </p>
          <div className="flex flex-wrap gap-2 pt-0.5">
            <a
              href={PROMO_CARD_NEWS_VERIFIED_DRAFT.editUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="promo-link-button inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span>{bt("Canva 초안 열기", "Open Canva draft")}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <a
              href={PROMO_CARD_NEWS_VERIFIED_DRAFT.viewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="promo-link-button inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span>{bt("초안 미리보기", "View draft")}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      <ol
        className="mt-3 grid list-none grid-cols-1 gap-2.5 p-0 sm:grid-cols-2"
        data-testid="card-news-preview-strip"
        aria-label={bt("4장 SNS 런칭 카드뉴스 미리보기 스트립", "4-card SNS launch preview strip")}
      >
        {pack.slides.map((slide) => (
          <li
            key={slide.slideNumber}
            data-testid={`card-news-slide-${slide.slideNumber}`}
            className="atelier-surface-card ink-frame flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-line bg-card p-3 text-xs leading-relaxed"
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-accent [word-break:keep-all]">
                  {slide.roleLabelKo}
                </span>
                <span className="text-[11px] font-semibold text-fg-2">
                  {pack.preset.ratio}
                </span>
              </div>
              <p className="m-0 text-[11px] font-semibold text-fg-2 [word-break:keep-all]">
                {slide.kicker}
              </p>
              <strong className="block text-sm font-bold text-fg [word-break:keep-all]">
                {slide.headline}
              </strong>
              <p className="m-0 text-fg-2 [word-break:keep-all]">{slide.body}</p>
            </div>
            <p className="m-0 border-t border-line pt-1.5 text-[11px] font-medium text-fg [word-break:keep-all]">
              {slide.captionLine}
            </p>
          </li>
        ))}
      </ol>

      <div
        className="promo-button-row"
        role="group"
        aria-label={bt("카드뉴스 JSON 및 카피 내보내기", "Card news JSON and copy export actions")}
      >
        <button
          type="button"
          className="promo-primary inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          disabled={disabled}
          onClick={() => void handleCopyJson()}
        >
          {copiedTarget === "json" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{copiedTarget === "json" ? bt("카드뉴스 JSON 복사됨", "Copied card JSON") : bt("카드뉴스 JSON 복사", "Copy card JSON")}</span>
        </button>

        <button
          type="button"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          disabled={disabled}
          onClick={handleDownloadJson}
        >
          <Download size={14} aria-hidden="true" />
          <span>{bt("카드뉴스 JSON 저장", "Save card JSON")}</span>
        </button>

        <button
          type="button"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          disabled={disabled}
          onClick={() => void handleCopyBrief()}
        >
          {copiedTarget === "brief" ? <Check size={14} aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />}
          <span>{copiedTarget === "brief" ? bt("Slides·Docs 카피 복사됨", "Copied Slides/Docs brief") : bt("Slides·Docs 카피 복사", "Copy Slides/Docs brief")}</span>
        </button>
      </div>

      <PromoCardNewsExportControls pack={pack} disabled={disabled} />

      <details className="promo-shot-direction" data-testid="card-news-brief-disclosure">
        <summary className="min-h-11 py-2.5 leading-6 font-semibold [word-break:keep-all]">
          {bt("Google Slides·Docs 4장 카피 브리프 미리보기", "Preview Google Slides & Docs 4-card brief")}
        </summary>
        <div className="atelier-surface-card ink-frame mt-3 rounded-xl border border-line bg-card p-3">
          <p className="mt-0 mb-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            {bt(pack.usagePolicyKo, pack.usagePolicyEn)}
          </p>
          <pre className="m-0 overflow-x-auto rounded-lg border border-line bg-canvas p-2.5 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
            <code>{pack.slidesAndDocsBriefText}</code>
          </pre>
        </div>
      </details>

      {notice ? (
        <p className="promo-notice mb-0 [word-break:keep-all]" data-tone="good" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
