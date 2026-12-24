import { panelStatusText } from "./studio-panel-primary-status-i18n";
import { Check, Copy, Loader2, Palette, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { getFriendlyColorName } from "./studio-color-harmony-engine";
import { extractPalette } from "./color/color-palette";
import { createPalette, type StudioNamedPalette } from "./color/palette-library";
import { getProductStudioPaletteSqliteRepository } from "./color/palette-sqlite-repository";
import { causeText } from "./workspace/cause-text";
import { useStudioCopyFeedback } from "./workspace/use-studio-copy-feedback";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

// 주요 색상 팔레트 패널 — 선택된 이미지에서 주요 색을 스마트하게 추출하고
// 색 선택, 클립보드 복사, 원클릭 내 팔레트 라이브러리 저장을 지원한다.
export function StudioColorPalettePanel({
  src,
  onPickColor,
}: {
  src: string;
  onPickColor: (hex: string) => void;
}) {
  const bt = useBilingual("studio.imagePalette");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [colors, setColors] = useState<string[]>([]);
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
      {/* Header with Title and Count Selector */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-fg">
          {busy ? <Loader2 size={15} className="animate-spin text-accent" /> : <Palette size={15} className="text-accent" />}
          <span>{bt("이미지 주요 색상", "Main colors")}</span>
          {colors.length > 0 && (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-bold text-accent">
              {say("{count}색", "{count}", { count: colors.length })}
            </span>
          )}
        </div>

        {/* Extraction Count pills */}
        <div className="flex items-center gap-1 rounded-lg border border-line/60 bg-card p-0.5 text-xs">
          {[6, 8, 12].map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => setSampleCount(cnt)}
              aria-pressed={sampleCount === cnt}
              className={`rounded-md px-2 py-0.5 font-medium pointer-coarse:min-h-11 pointer-coarse:min-w-11 transition-[background-color,border-color,color,transform,box-shadow] duration-150 motion-reduce:transition-none ${
                sampleCount === cnt
                  ? "bg-accent text-on-accent font-semibold shadow-sm"
                  : "text-fg-3 hover:text-fg"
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
          {/* Gradient Banner Preview */}
          <div
            className="h-2.5 w-full rounded-full shadow-inner opacity-90 transition-opacity hover:opacity-100 border border-on-scrim/10"
            style={{
              background: `linear-gradient(to right, ${colors.join(", ")})`,
            }}
          />

          {/* Swatches Grid */}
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
                  title={`${hex} — ${friendly}`}
                  aria-label={`${hex} — ${friendly} ${statusCopy}`}
                  className="group flex flex-col items-center gap-1 transition-transform active:scale-95"
                >
                  <span
                    className="relative flex size-9 items-center justify-center rounded-xl border border-on-scrim/20 shadow-sm transition-[background-color,border-color,color,transform,box-shadow] duration-150 motion-reduce:transition-none duration-150 group-hover:scale-110 group-hover:shadow-md"
                    style={{ backgroundColor: hex }}
                  >
                    {/* Glossy sheen */}
                    <span
                      className="pointer-events-none absolute inset-x-0 top-0 h-1/2 rounded-t-xl opacity-25"
                      style={{
                        background: "linear-gradient(180deg, rgba(255,255,255,0.7) 0%, transparent 100%)",
                      }}
                    />
                    {isCopied ? (
                      <Check size={14} className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] text-on-scrim" />
                    ) : copyFailed ? (
                      <TriangleAlert
                        size={14}
                        className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] text-on-scrim"
                      />
                    ) : null}
                  </span>
                  <span className="font-mono text-xs text-fg-3 group-hover:text-fg tracking-tight">
                    {isCopied ? bt("복사됨", "Copied") : copyFailed ? panelStatusText("studio.panelStatus.colorPalette.copyFailed", "적용됨 · 복사 실패") : hex}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Action Bar: Save to Library & Copy All */}
          <div className="mt-1 flex items-center gap-1.5 pt-1.5 border-t border-line/50">
            <button
              type="button"
              onClick={handleSaveToLibrary}
              disabled={saveStatus === "saving"}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-[background-color,border-color,color,transform,box-shadow] duration-150 motion-reduce:transition-none hover:bg-accent/20 hover:border-accent/60 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 shadow-sm"
            >
              {saveStatus === "saving" ? (
                <Loader2 size={13} className="animate-spin" aria-hidden />
              ) : saveStatus === "saved" ? (
                <Check size={13} aria-hidden />
              ) : saveStatus === "failed" ? (
                <TriangleAlert size={13} aria-hidden />
              ) : (
                <Palette size={13} aria-hidden />
              )}
              <span aria-live="polite">{saveLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-card/80 px-2.5 py-1.5 text-xs font-medium text-fg-2 transition-[background-color,border-color,color,transform,box-shadow] duration-150 motion-reduce:transition-none hover:bg-raised active:scale-[0.98] shadow-sm"
            >
              {copyAllStatus === "copied" ? (
                <Check size={13} className="text-good" />
              ) : copyAllStatus === "failed" ? (
                <TriangleAlert size={13} className="text-bad" />
              ) : (
                <Copy size={13} />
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

      {!error && (
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("스와치를 누르면 주 색으로 적용하고 색 코드도 복사해요.", "Press a swatch to use it as the main color and copy its code.")}
        </p>
      )}
    </div>
  );
}
