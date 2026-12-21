import { Box, Check, Copy, Download, SunMedium } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  ATELIER_REFERENCE_CATEGORIES,
  ATELIER_REFERENCE_PACK_24,
  type AtelierReferenceCategoryId,
  type AtelierReferenceScene,
} from "./atelier-reference-pack-data";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const COPY_FEEDBACK_MS = 2400;

export function AtelierReferenceMoodboardGallery() {
  const t = useBilingual("AtelierReferenceMoodboardGallery");
  const [selectedCategory, setSelectedCategory] = useState<AtelierReferenceCategoryId>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, []);

  const categoryCounts = useMemo<Record<AtelierReferenceCategoryId, number>>(() => {
    const counts: Record<AtelierReferenceCategoryId, number> = {
      all: ATELIER_REFERENCE_PACK_24.length,
      hanok: 0,
      cafe: 0,
      bridge: 0,
      "greenhouse-coast": 0,
    };
    for (const item of ATELIER_REFERENCE_PACK_24) {
      counts[item.category] += 1;
    }
    return counts;
  }, []);

  const visibleItems = useMemo(
    () => (
      selectedCategory === "all"
        ? ATELIER_REFERENCE_PACK_24
        : ATELIER_REFERENCE_PACK_24.filter((item) => item.category === selectedCategory)
    ),
    [selectedCategory],
  );

  const handleCopyPrompt = async (item: AtelierReferenceScene) => {
    const copied = await copyText(item.prompt);
    const title = t(item.titleKo, item.titleEn);

    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    if (copied) {
      setCopiedId(item.id);
      setStatusMessage(`${title}: ${t("프롬프트를 복사했어요.", "Prompt copied.")}`);
      resetTimerRef.current = window.setTimeout(() => {
        setCopiedId((current) => (current === item.id ? null : current));
        resetTimerRef.current = null;
      }, COPY_FEEDBACK_MS);
    } else {
      setCopiedId(null);
      setStatusMessage(t("프롬프트를 복사하지 못했어요.", "Could not copy prompt."));
    }
  };

  return (
    <section
      aria-labelledby="atelier-reference-moodboard-title"
      data-testid="atelier-reference-moodboard"
      className="space-y-4 border-b border-line pb-8"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <h2
          id="atelier-reference-moodboard-title"
          className="text-lg font-semibold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all] sm:text-xl"
        >
          {t("웹툰 배경·조명 레퍼런스 24선", "24 Webtoon Background & Lighting Studies")}
        </h2>

        <div
          role="group"
          aria-label={t("배경 카테고리 필터", "Filter background categories")}
          className="flex flex-wrap gap-2"
        >
          {ATELIER_REFERENCE_CATEGORIES.map((category) => {
            const active = selectedCategory === category.id;
            const label = t(category.labelKo, category.labelEn);
            const count = categoryCounts[category.id];
            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={active}
                data-reference-category={category.id}
                onClick={() => setSelectedCategory(category.id)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs [word-break:keep-all] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none sm:text-sm ${
                  active
                    ? "border-accent bg-accent font-semibold text-on-accent"
                    : "border-line bg-panel font-medium text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                <span>{label}</span>{" "}
                <span className={`tabular-nums text-xs ${active ? "text-on-accent/90" : "text-fg-3"}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {statusMessage}
      </p>

      <div
        data-testid="atelier-reference-grid"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        {visibleItems.map((item) => {
          const title = t(item.titleKo, item.titleEn);
          const lighting = t(item.lightingKo, item.lightingEn);
          const isCopied = copiedId === item.id;

          return (
            <article
              key={item.id}
              data-reference-id={item.id}
              className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel transition-colors duration-150 hover:border-line-strong motion-reduce:transition-none"
            >
              <div className="aspect-[16/10] w-full overflow-hidden border-b border-line/60 bg-raised">
                <img
                  src={item.src}
                  alt={title}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                />
              </div>

              <div className="flex flex-1 flex-col gap-2.5 p-3.5">
                <h3
                  className="truncate text-sm font-semibold leading-snug text-fg [word-break:keep-all]"
                  title={title}
                >
                  {title}
                </h3>

                <div className="flex items-center">
                  <span
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent [word-break:keep-all]"
                    title={lighting}
                  >
                    <SunMedium size={12} aria-hidden="true" className="shrink-0" />
                    <span className="truncate">{lighting}</span>
                  </span>
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2.5">
                  <a
                    href={item.src}
                    download={`${item.id}.webp`}
                    aria-label={`${title} ${t("WebP 저장", "Download WebP")}`}
                    title={t("WebP 저장", "Download WebP")}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg-2 no-underline transition-colors duration-150 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>WebP</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt(item)}
                    aria-label={`${title} ${isCopied ? t("프롬프트 복사됨", "Prompt copied") : t("프롬프트 복사", "Copy prompt")}`}
                    title={t("프롬프트 복사", "Copy prompt")}
                    className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium [word-break:keep-all] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${
                      isCopied
                        ? "border-accent bg-accent-soft font-semibold text-accent"
                        : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                    }`}
                  >
                    {isCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    <span>{isCopied ? t("복사됨", "Copied") : t("프롬프트", "Prompt")}</span>
                  </button>

                  <Link
                    to="/studio/bg3d"
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-2.5 text-xs font-semibold text-accent no-underline [word-break:keep-all] transition-colors duration-150 hover:border-accent hover:bg-accent hover:text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
                  >
                    <Box size={14} aria-hidden="true" className="shrink-0" />
                    <span className="whitespace-nowrap">{t("3D 무대 열기", "Open 3D Stage")}</span>
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
