/* eslint-disable shadcn/no-raw-colors -- 3D 뷰어 조명 프리셋(sky·amber·rose·indigo 등)의 색 자체가 프리셋 데이터이고 스테이지 배경도 렌더 표면이라 UI 토큰으로 바꾸면 프리셋 의미가 달라진다. 예외 원장: docs/SHADCN_RAW_COLORS_EXCEPTIONS.md */
import {
  Box,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Sunset,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { MarketWebtoonSpecBadge } from "./MarketWebtoonSpecBadge";

import type { WebtoonLicenseTier } from "../models/market-webtoon-licensing";
import type {
  AssetFormatId,
  PolycountGrade,
} from "../models/market-webtoon-spec-inspector";

import { useModalBackgroundInert } from "@/shared/lib/use-modal-background-inert";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { formatNumber } from "@toonstudio/core/format";

export type RenderShadingMode =
  | "texture-color"
  | "line-art"
  | "cel-shade"
  | "monochrome";

export type LightingAtmosphere = "day" | "sunset" | "night";

export interface MarketWebtoon3dViewerModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly assetTitle: string;
  readonly format?: AssetFormatId;
  readonly triangleCount?: number;
  readonly vertexCount?: number;
  readonly polycountGrade?: PolycountGrade;
  readonly licenseTier?: WebtoonLicenseTier;
  readonly onImportToStudio?: () => void;
  readonly studioResourceId?: string;
}

export function MarketWebtoon3dViewerModal({
  open,
  onClose,
  assetTitle,
  format,
  triangleCount,
  vertexCount,
  polycountGrade,
  licenseTier,
  onImportToStudio,
  studioResourceId,
}: MarketWebtoon3dViewerModalProps) {
  const [renderMode, setRenderMode] = useState<RenderShadingMode>("texture-color");
  const [lighting, setLighting] = useState<LightingAtmosphere>("day");
  const [orbitAngle, setOrbitAngle] = useState(45);
  const [showWireframe, setShowWireframe] = useState(false);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useModalBackgroundInert(overlayRef, open, { lockScroll: true });

  useEffect(() => {
    if (!open) return undefined;
    const prevActive =
      document.activeElement instanceof HTMLElement &&
      !overlayRef.current?.contains(document.activeElement)
        ? document.activeElement
        : null;
    returnFocusRef.current = prevActive;
    closeButtonRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && overlayRef.current) {
        const focusables = Array.from(
          overlayRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target && target.isConnected && !target.hasAttribute("disabled")) {
        target.focus({ preventScroll: true });
      }
    };
  }, [open]);

  const validTriangleCount = triangleCount !== undefined && Number.isSafeInteger(triangleCount) && triangleCount >= 0 ? triangleCount : undefined;
  const validVertexCount = vertexCount !== undefined && Number.isSafeInteger(vertexCount) && vertexCount >= 0 ? vertexCount : undefined;

  if (!open) return null;

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="market-3d-viewer-title"
      data-testid="market-webtoon-3d-viewer-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label="3D 뷰어 배경 닫기"
        tabIndex={-1}
        data-testid="market-webtoon-3d-viewer-backdrop"
        onClick={onClose}
        className="absolute inset-0 min-h-11 min-w-11 bg-black/75 backdrop-blur-md [-webkit-backdrop-filter:blur(12px)]"
      />
      <div className="relative z-10 flex max-h-[88dvh] w-full max-w-5xl flex-col overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card shadow-2xl sm:h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line bg-raised px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Box className="size-5 shrink-0 text-accent" aria-hidden="true" />
            <div>
              <h2 id="market-3d-viewer-title" className="text-sm font-bold text-fg [word-break:keep-all]">
                {assetTitle} · 3D 렌더 모드 예시
              </h2>
              <p className="text-[0.68rem] text-fg-3 [word-break:keep-all]">
                아래 도형은 렌더 모드를 설명하는 예시이며 이 소재의 실제 메시가 아니에요. 실제 모델과 지원 기능은 Studio에서 확인하세요.
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="3D 뷰어 닫기"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-fg-3 transition-[background-color,color,transform] duration-150 hover:bg-card hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Illustrative controls, explicitly not an asset renderer. */}
        <div className="relative flex min-h-[260px] flex-1 items-center justify-center overflow-hidden bg-gradient-to-b from-neutral-900 to-neutral-950">
          {/* Render-mode illustration; never presented as the publisher mesh. */}
          <div
            className="relative flex flex-col items-center justify-center p-8 transition-transform duration-200 motion-reduce:transition-none"
            style={{ transform: `rotateY(${orbitAngle}deg)` }}
          >
            {/* Mesh Box Representation */}
            <div
              className={cn(
                "relative flex h-56 w-56 items-center justify-center rounded-2xl border-2 shadow-2xl transition-[background-color,border-color,color,box-shadow] duration-300 motion-reduce:transition-none",
                renderMode === "line-art" && "border-white bg-black/90 text-white font-mono",
                renderMode === "cel-shade" && "border-sky-400 bg-sky-950/70 text-sky-200",
                renderMode === "monochrome" && "border-neutral-500 bg-neutral-800 text-neutral-300",
                renderMode === "texture-color" && lighting === "day" && "border-amber-400/80 bg-amber-950/40 text-amber-200",
                renderMode === "texture-color" && lighting === "sunset" && "border-rose-500/80 bg-rose-950/60 text-rose-200",
                renderMode === "texture-color" && lighting === "night" && "border-indigo-400/80 bg-indigo-950/70 text-indigo-200",
              )}
            >
              {showWireframe && (
                <div className="absolute inset-0 grid grid-cols-6 grid-rows-6 border border-white/20 pointer-events-none opacity-40">
                  {Array.from({ length: 36 }).map((_, i) => (
                    <div key={i} className="border border-white/10" />
                  ))}
                </div>
              )}

              <div className="flex flex-col items-center text-center p-4">
                <Box className="size-16 mb-2 opacity-80" />
                <span className="font-bold text-xs">
                  {renderMode === "line-art" && "은선 추출 (Line-Art)"}
                  {renderMode === "cel-shade" && "셀 툰 셰이딩 (Cel Shading)"}
                  {renderMode === "monochrome" && "모노크롬 명암 (Monochrome)"}
                  {renderMode === "texture-color" && "풀컬러 텍스처 (Full Texture)"}
                </span>
                <span className="text-[0.62rem] opacity-70 mt-0.5">
                  조명: {lighting === "day" ? "주간 자연광" : lighting === "sunset" ? "노을 골든아워" : "야경 달빛"}
                </span>
              </div>
            </div>
          </div>

          {/* Floating Top Badge */}
          <div className="absolute top-4 left-4">
            <MarketWebtoonSpecBadge
              format={format}
              polycountGrade={polycountGrade}
              licenseTier={licenseTier}
            />
          </div>

          {/* Floating HUD Bottom Info */}
          <div className="absolute bottom-4 left-4 rounded-xl border border-white/10 bg-black/70 px-3.5 py-2 text-[0.68rem] text-white/80 backdrop-blur-md [-webkit-backdrop-filter:blur(12px)]">
            <div className="flex flex-wrap items-center gap-3 tabular-nums [word-break:keep-all]">
              {validTriangleCount !== undefined ? (
                <span>삼각형 {formatNumber(validTriangleCount)}개</span>
              ) : null}
              {validVertexCount !== undefined ? (
                <span>정점 {formatNumber(validVertexCount)}개</span>
              ) : null}
              {validTriangleCount === undefined && validVertexCount === undefined ? (
                <span>메시 통계 미제공</span>
              ) : null}
              <span>회전각: {orbitAngle}°</span>
            </div>
          </div>
        </div>

        {/* Bottom Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line bg-card p-4 text-xs">
          {/* Render Mode Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[0.68rem] font-bold text-fg-3 [word-break:keep-all]">렌더 모드:</span>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: "texture-color", label: "컬러 텍스처" },
                  { id: "line-art", label: "웹툰 은선" },
                  { id: "cel-shade", label: "셀 셰이딩" },
                  { id: "monochrome", label: "흑백 명암" },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={renderMode === mode.id}
                  onClick={() => setRenderMode(mode.id)}
                  className={cn(
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 py-1.5 text-[0.68rem] font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    renderMode === mode.id
                      ? "border-accent bg-accent text-on-accent shadow-sm"
                      : "border-line bg-panel text-fg hover:bg-raised",
                  )}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          {/* Lighting Atmosphere */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[0.68rem] font-bold text-fg-3 [word-break:keep-all]">조명 환경:</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                aria-pressed={lighting === "day"}
                onClick={() => setLighting("day")}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-3 py-1.5 text-[0.68rem] font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  lighting === "day" ? "border-amber-400 bg-amber-400/20 text-amber-500" : "border-line bg-panel text-fg",
                )}
              >
                <Sun className="size-3" aria-hidden="true" />
                <span>주간</span>
              </button>
              <button
                type="button"
                aria-pressed={lighting === "sunset"}
                onClick={() => setLighting("sunset")}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-3 py-1.5 text-[0.68rem] font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  lighting === "sunset" ? "border-rose-400 bg-rose-400/20 text-rose-500" : "border-line bg-panel text-fg",
                )}
              >
                <Sunset className="size-3" aria-hidden="true" />
                <span>노을</span>
              </button>
              <button
                type="button"
                aria-pressed={lighting === "night"}
                onClick={() => setLighting("night")}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border px-3 py-1.5 text-[0.68rem] font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  lighting === "night" ? "border-indigo-400 bg-indigo-400/20 text-indigo-400" : "border-line bg-panel text-fg",
                )}
              >
                <Moon className="size-3" aria-hidden="true" />
                <span>야경</span>
              </button>
            </div>
          </div>

          {/* Turntable Slider & Wireframe */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex min-h-11 items-center gap-1.5">
              <RotateCcw className="size-3.5 text-fg-3" aria-hidden="true" />
              <input
                type="range"
                aria-label="렌더 모드 예시 회전각"
                min={0}
                max={360}
                value={orbitAngle}
                onChange={(e) => setOrbitAngle(Number(e.target.value))}
                className="min-h-11 w-24 accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>

            <label className="flex min-h-11 cursor-pointer items-center gap-1.5 text-[0.68rem] font-semibold [word-break:keep-all]">
              <input
                type="checkbox"
                checked={showWireframe}
                onChange={(e) => setShowWireframe(e.target.checked)}
                className="accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <span>와이어프레임</span>
            </label>

            {studioResourceId ? (
              <Link
                href={`/studio?installMarketResource=${encodeURIComponent(studioResourceId)}&assetMarket=community`}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 font-bold text-on-accent [word-break:keep-all] transition-[background-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Studio에서 실제 소재 확인
              </Link>
            ) : null}
            {!studioResourceId && onImportToStudio && (
              <button
                type="button"
                onClick={onImportToStudio}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 font-bold text-on-accent shadow-sm [word-break:keep-all] transition-[background-color,color,transform] duration-150 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>Studio에서 확인하기</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
