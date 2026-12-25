import { Check, Copy, Download, Paintbrush, Palette } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import Link from "@/shared/navigation/router-link";

interface MarketPalettePreviewProps {
  readonly colors: readonly string[];
  readonly paletteName?: string;
  readonly buildStudioColorHref?: (hex: string) => string;
  className?: string;
}

export function MarketPalettePreview({
  colors,
  paletteName = "팔레트",
  buildStudioColorHref,
  className,
}: MarketPalettePreviewProps) {
  const inRouter = useInRouterContext();
  const headingId = `market-palette-heading-${useId().replace(/[^a-zA-Z0-9_-]/gu, "")}`;
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [copiedColor, setCopiedColor] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const revokeTimersRef = useRef<Set<number>>(new Set());
  const activeColor = selectedColor && colors.includes(selectedColor)
    ? selectedColor
    : (colors[0] ?? null);
  const studioColorHref = buildStudioColorHref && activeColor
    ? buildStudioColorHref(activeColor)
    : null;

  useEffect(() => {
    const revokeTimers = revokeTimersRef.current;
    return () => {
      window.clearTimeout(copyTimerRef.current);
      for (const timer of revokeTimers) {
        window.clearTimeout(timer);
      }
      revokeTimers.clear();
    };
  }, []);

  const handleCopyColor = async (color: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
      await navigator.clipboard.writeText(color);
      setCopyError(null);
      setCopiedColor(color);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedColor(null), 1800);
    } catch {
      window.clearTimeout(copyTimerRef.current);
      setCopiedColor(null);
      setCopyError(color);
    }
  };

  const handleDownloadPaletteJson = () => {
    const normalizedColors = colors.map((color) => color.toLowerCase());
    const data = {
      format: "toonstudio-palette",
      schemaVersion: 1,
      name: paletteName,
      colors: normalizedColors.map((hex, index) => ({
        name: `Color ${index + 1}`,
        hex,
      })),
      hexes: normalizedColors,
      exportedAt: new Date().toISOString(),
      generator: "ToonStudio Material Market",
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = paletteName.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/gu, "") || "palette";
    link.href = url;
    link.download = `${safeName}-palette.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      revokeTimersRef.current.delete(timer);
    }, 1000);
    revokeTimersRef.current.add(timer);
  };

  const barBackground =
    colors.length === 0
      ? "var(--color-raised)"
      : colors.length === 1
        ? colors[0]
        : `linear-gradient(to right, ${colors.join(", ")})`;

  return (
    <div
      role="region"
      aria-labelledby={headingId}
      className={`overflow-hidden rounded-xl border border-line bg-card [word-break:keep-all] ${className ?? ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel/50 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 id={headingId} className="text-xs font-semibold text-fg tabular-nums">색상 구성 ({colors.length}색)</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadPaletteJson}
            className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 px-2.5 text-xs pointer-coarse:min-h-11" })}
            title="JSON 파일로 다운로드"
          >
            <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            JSON 저장
          </button>
        </div>
      </div>

      {/* Harmonized Color Bar (solid for single color, linear gradient for multiple) */}
      <div
        className="h-6 w-full"
        style={{ background: barBackground }}
        aria-hidden="true"
      />

      {/* Swatches Grid */}
      <div className="p-4">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {colors.map((color, index) => {
            const isCopied = copiedColor === color;
            const isActive = activeColor === color;

            return (
              <li key={`${color}-${index}`}>
                <button
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setSelectedColor(color);
                    void handleCopyColor(color);
                  }}
                  aria-label={`${color} 색상 복사`}
                  className={`group relative flex min-h-11 w-full flex-col overflow-hidden rounded-lg border text-left transition-transform duration-150 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transform-none motion-reduce:transition-none ${
                    isActive ? "border-accent ring-2 ring-accent/35" : "border-line"
                  }`}
                >
                  <div
                    className="relative flex aspect-[4/3] w-full items-center justify-center p-2 transition-opacity group-hover:opacity-95 motion-reduce:transition-none"
                    style={{ backgroundColor: color }}
                  >
                    <span className="inline-flex min-h-6 items-center gap-1 rounded-md bg-canvas px-1.5 text-xs font-bold text-fg opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none">
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3 text-good" aria-hidden="true" />
                          복사됨
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          복사
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-line bg-card px-2 py-1.5">
                    <span className="numeral tnum tabular-nums text-xs font-semibold text-fg">{color}</span>
                    <span className="tabular-nums text-xs text-fg-3">#{index + 1}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex min-h-8 flex-wrap items-center justify-between gap-3 border-t border-line bg-panel/30 px-4 py-2 text-xs text-fg-3">
        <div className="flex flex-wrap items-center gap-2">
          <span>색상 타일을 선택하면 HEX 코드를 클립보드에 복사해요.</span>
          {copiedColor ? (
            <span className="inline-flex items-center gap-1 font-semibold text-good" aria-live="polite">
              <Check className="h-3 w-3" aria-hidden="true" /> {copiedColor} 복사 완료
            </span>
          ) : copyError ? (
            <span className="inline-flex items-center gap-1 font-semibold text-bad" role="alert">
              {copyError} 복사 실패 · 브라우저 권한을 확인해 주세요
            </span>
          ) : null}
        </div>
        {studioColorHref && activeColor ? (
          inRouter ? (
            <Link
              href={studioColorHref}
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "min-h-11 shrink-0 gap-1.5 px-3 text-xs [word-break:keep-all]",
              })}
            >
              <span
                className="size-3 shrink-0 rounded-full border border-line"
                style={{ backgroundColor: activeColor }}
                aria-hidden="true"
              />
              <Paintbrush className="size-3.5 shrink-0" aria-hidden="true" />
              <span>이 색으로 Studio에서 그리기</span>
            </Link>
          ) : (
            <a
              href={studioColorHref}
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "min-h-11 shrink-0 gap-1.5 px-3 text-xs [word-break:keep-all]",
              })}
            >
              <span
                className="size-3 shrink-0 rounded-full border border-line"
                style={{ backgroundColor: activeColor }}
                aria-hidden="true"
              />
              <Paintbrush className="size-3.5 shrink-0" aria-hidden="true" />
              <span>이 색으로 Studio에서 그리기</span>
            </a>
          )
        ) : null}
      </div>
    </div>
  );
}
