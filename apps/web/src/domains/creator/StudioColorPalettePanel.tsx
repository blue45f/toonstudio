import { panelStatusText } from "./studio-panel-primary-status-i18n";
import { Check, Copy, Loader2, Palette, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { getFriendlyColorName } from "./studio-color-harmony-engine";
import { extractPalette } from "./color/color-palette";
import { createPalette, type StudioNamedPalette } from "./color/palette-library";
import { getProductStudioPaletteSqliteRepository } from "./color/palette-sqlite-repository";
import { causeText } from "./workspace/cause-text";
import { useStudioCopyFeedback } from "./workspace/use-studio-copy-feedback";
import { StudioWorkPinnedSwatches } from "./studio-shell/StudioWorkPinnedSwatches";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

// 주요 색상 팔레트 패널 — 선택된 이미지에서 주요 색을 스마트하게 추출하고
// 색 선택, 클립보드 복사, 원클릭 내 팔레트 라이브러리 저장을 지원한다.
export function StudioColorPalettePanel({
  src,
  onPickColor,
  workId,
}: {
  src: string;
  onPickColor: (hex: string) => void;
  workId?: string;
}) {
  const bt = useBilingual("studio.imagePalette");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [colors, setColors] = useState<string[]>([]);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [sampleCount, setSampleCount] = useState<number>(8);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const copyFeedback = useStudioCopyFeedback(1800);
  const saveMountedRef = useRef(true);
  const saveRequestRef = useRef(0);
  const saveInFlightRef = useRef(false);

  useEffect(() => {
    saveMountedRef.current = true;
    return () => {
      saveMountedRef.current = false;
      saveRequestRef.current += 1;
      saveInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    saveRequestRef.current += 1;
    saveInFlightRef.current = false;
    setSaveStatus("idle");
    setSelectedColor(null);
    setBusy(true);
    setError(null);
    extractPalette(src, sampleCount)
      .then((result) => {
        if (cancelled) return;
        setColors(result);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(causeText(e, panelStatusText("studio.panelStatus.colorPalette.extractFailed", "색상 추출에 실패했어요.")));
      })
      .finally(() => {
        if (cancelled) return;
        setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [src, sampleCount]);

  const handlePick = (hex: string) => {
    setSelectedColor(hex);
    onPickColor(hex);
    copyFeedback.copy(`swatch:${hex}`, hex);
  };

  const handleCopyAll = () => {
    if (colors.length === 0) return;
    copyFeedback.copy("palette-all", colors.join(", "));
  };

  const handleSaveToLibrary = async () => {
    if (colors.length === 0 || saveInFlightRef.current) return;
    const request = saveRequestRef.current + 1;
    saveRequestRef.current = request;
    saveInFlightRef.current = true;
    setSaveStatus("saving");

    try {
      const repo = getProductStudioPaletteSqliteRepository();
      const palette: StudioNamedPalette = createPalette(bt("이미지 추출 팔레트", "Colors from an image"), colors);
      await repo.save(palette);
      if (!saveMountedRef.current || saveRequestRef.current !== request) return;
      setSaveStatus("saved");
    } catch {
      if (!saveMountedRef.current || saveRequestRef.current !== request) return;
      setSaveStatus("failed");
    } finally {
      if (saveRequestRef.current === request) {
        saveInFlightRef.current = false;
      }
    }
  };

  const copyAllStatus = copyFeedback.statusFor("palette-all");
  const saveLabel =
    saveStatus === "saving"
      ? panelStatusText("studio.panelStatus.colorPalette.saving", "팔레트 저장 중…")
      : saveStatus === "saved"
        ? bt("내 팔레트에 저장됨", "Saved to my palettes")
        : saveStatus === "failed"
          ? panelStatusText("studio.panelStatus.colorPalette.saveFailed", "저장 실패 · 다시 시도")
          : bt("내 팔레트에 저장", "Save to my palettes");

  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-line bg-panel p-3.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-fg [word-break:keep-all]">
          {busy ? <Loader2 size={15} className="animate-spin text-accent" aria-hidden="true" /> : <Palette size={15} className="text-accent" aria-hidden="true" />}
          <span>{bt("이미지 주요 색상", "Main colors")}</span>
          {colors.length > 0 && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums">
              {say("{count}색", "{count}", { count: colors.length })}
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label={bt("추출 색상 수", "Extracted color count")}
          className="flex items-center gap-1 rounded-xl bg-raised p-0.5 text-xs"
        >
          {[6, 8, 12].map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => setSampleCount(cnt)}
              aria-pressed={sampleCount === cnt}
              className={`min-h-11 min-w-11 rounded-lg px-2 font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                sampleCount === cnt
                  ? "bg-accent font-semibold text-on-accent"
                  : "text-fg-2 hover:text-fg"
              }`}
            >
              {say("{count}색", "{count}", { count: cnt })}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-bad">{error}</p>
      ) : busy ? (
        <p role="status" className="text-xs leading-relaxed text-fg-3">{panelStatusText("studio.panelStatus.colorPalette.analyzing", "이미지의 고유 배색을 분석하는 중…")}</p>
      ) : colors.length === 0 ? (
        <p className="text-xs leading-relaxed text-fg-3">{panelStatusText("studio.panelStatus.colorPalette.noColors", "추출할 색이 없어요(투명 이미지).")}</p>
      ) : (
        <>
          <div
            className="h-2.5 w-full rounded-full opacity-90"
            style={{
              background: `linear-gradient(to right, ${colors.join(", ")})`,
            }}
          />

          <div className="flex flex-wrap gap-2 pt-1">
            {colors.map((hex) => {
              const [koreanName, englishName = ""] = getFriendlyColorName(hex).split(" (");
              const friendly = bt(koreanName ?? "", englishName.replace(")", ""));
              const copyStatus = copyFeedback.statusFor(`swatch:${hex}`);
              const isCopied = copyStatus === "copied";
              const copyFailed = copyStatus === "failed";
              const statusCopy = isCopied ? bt("복사 완료", "copied") : copyFailed ? panelStatusText("studio.panelStatus.colorPalette.copyFailed", "적용됨 · 복사 실패") : bt("선택 및 복사", "use and copy");
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => handlePick(hex)}
                  aria-label={`${hex} — ${friendly} ${statusCopy}`}
                  className="group flex min-h-11 min-w-11 flex-col items-center gap-1 rounded-xl p-0.5 transition-transform duration-150 motion-reduce:transition-none active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span
                    className="flex size-11 items-center justify-center rounded-xl outline outline-1 -outline-offset-1 outline-on-scrim/20"
                    style={{ backgroundColor: hex }}
                  >
                    {isCopied ? (
                      <Check size={15} aria-hidden="true" className="text-on-scrim [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.9))]" />
                    ) : copyFailed ? (
                      <TriangleAlert size={15} aria-hidden="true" className="text-on-scrim [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.9))]" />
                    ) : null}
                  </span>
                  <span className="font-mono text-xs tracking-tight text-fg-3 tabular-nums group-hover:text-fg">
                    {isCopied ? bt("복사됨", "Copied") : copyFailed ? panelStatusText("studio.panelStatus.colorPalette.copyFailed", "적용됨 · 복사 실패") : hex}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-1 flex items-center gap-1.5 border-t border-line pt-2">
            <button
              type="button"
              onClick={handleSaveToLibrary}
              disabled={saveStatus === "saving"}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors duration-150 motion-reduce:transition-none hover:bg-accent/20 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-70"
            >
              {saveStatus === "saving" ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : saveStatus === "saved" ? (
                <Check size={13} aria-hidden="true" />
              ) : saveStatus === "failed" ? (
                <TriangleAlert size={13} aria-hidden="true" />
              ) : (
                <Palette size={13} aria-hidden="true" />
              )}
              <span aria-live="polite">{saveLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-raised px-3 text-xs font-medium text-fg-2 transition-colors duration-150 motion-reduce:transition-none hover:text-fg active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {copyAllStatus === "copied" ? (
                <Check size={13} className="text-good" aria-hidden="true" />
              ) : copyAllStatus === "failed" ? (
                <TriangleAlert size={13} className="text-bad" aria-hidden="true" />
              ) : (
                <Copy size={13} aria-hidden="true" />
              )}
              <span aria-live="polite">
                {copyAllStatus === "copied"
                  ? bt("전체 복사됨", "All copied")
                  : copyAllStatus === "failed"
                    ? panelStatusText("studio.panelStatus.colorPalette.copyAllFailed", "전체 복사 실패")
                    : bt("전체 복사", "Copy all")}
              </span>
            </button>
          </div>
        </>
      )}

      <StudioWorkPinnedSwatches
        workId={workId}
        activeColor={selectedColor ?? colors[0] ?? null}
        onPickColor={handlePick}
        divider="top"
      />

      {!error && (
        <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {bt("스와치를 누르면 주 색으로 적용하고 색 코드도 복사해요.", "Press a swatch to use it as the main color and copy its code.")}
        </p>
      )}
    </div>
  );
}
