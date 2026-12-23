/* eslint-disable shadcn/no-raw-colors -- 파일 전체가 필터 미리보기 SVG 일러스트 아트워크라 색이 UI가 아닌 그림 데이터다. 예외 원장: docs/SHADCN_RAW_COLORS_EXCEPTIONS.md */
import { SlidersHorizontal, Wand2 } from "lucide-react";
import { useId, useMemo, useState } from "react";

import {
  marketFilterCss,
  marketFilterOverlay,
  type FilterOverlayDescriptor,
  type FilterPreviewData,
} from "../models/market-preview";

interface MarketFilterPreviewProps {
  readonly filter: FilterPreviewData;
  className?: string;
}

function SampleArtwork({
  sample,
  skyGradId,
  charSkyId,
}: {
  readonly sample: "scene" | "character";
  readonly skyGradId: string;
  readonly charSkyId: string;
}) {
  return (
    <svg className="size-full" viewBox="0 0 800 400" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4f839c" />
          <stop offset="58%" stopColor="#cbd8dc" />
          <stop offset="100%" stopColor="#f3dec1" />
        </linearGradient>
        <linearGradient id={charSkyId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d97757" />
          <stop offset="100%" stopColor="#5b8091" />
        </linearGradient>
      </defs>
      {sample === "scene" ? (
        <>
          <rect width="800" height="400" fill={`url(#${skyGradId})`} />
          <circle cx="680" cy="90" r="45" fill="#f5c66e" opacity="0.92" />
          <path d="M0 400 L0 280 L40 280 L40 230 L90 230 L90 290 L140 290 L140 180 L200 180 L200 300 L260 300 L260 210 L310 210 L310 320 L370 320 L370 190 L430 190 L430 310 L500 310 L500 240 L570 240 L570 330 L640 330 L640 170 L710 170 L710 280 L800 280 L800 400 Z" fill="#1f3028" opacity="0.86" />
          <rect x="0" y="340" width="800" height="60" fill="#17241e" />
          <line x1="120" y1="340" x2="120" y2="220" stroke="#9aa5a0" strokeWidth="4" />
          <circle cx="120" cy="220" r="8" fill="#f6e3a1" />
          <line x1="480" y1="340" x2="480" y2="220" stroke="#9aa5a0" strokeWidth="4" />
          <circle cx="480" cy="220" r="8" fill="#f6e3a1" />
        </>
      ) : (
        <>
          <rect width="800" height="400" fill={`url(#${charSkyId})`} opacity="0.42" />
          <circle cx="400" cy="180" r="100" fill="#f4d7c4" />
          {/* Character silhouette in calm forest & slate tones */}
          <circle cx="400" cy="150" r="55" fill="#1f3028" />
          <path d="M345 150 Q400 90 455 150 Q400 180 345 150 Z" fill="#355346" />
          <path d="M330 230 Q400 210 470 230 L490 400 L310 400 Z" fill="#1f3028" />
          <rect x="360" y="240" width="80" height="120" fill="#c96442" opacity="0.88" rx="8" />
        </>
      )}
    </svg>
  );
}

function FilterOverlayLayer({
  overlay,
  patternId,
}: {
  readonly overlay: FilterOverlayDescriptor;
  readonly patternId: string;
}) {
  if (overlay.kind === "duotone") {
    return (
      <div
        aria-hidden="true"
        data-filter-overlay="duotone"
        className="pointer-events-none absolute inset-0 opacity-60 mix-blend-color"
        style={{ background: `linear-gradient(180deg, ${overlay.highlight} 0%, ${overlay.shadow} 100%)` }}
      />
    );
  }
  if (overlay.kind === "vignette") {
    const innerStop = Math.max(15, overlay.size - overlay.feather * 0.45);
    const alpha = Math.max(0.1, Math.min(0.85, overlay.darkness / 100));
    return (
      <div
        aria-hidden="true"
        data-filter-overlay="vignette"
        className="pointer-events-none absolute inset-0"
        style={{ background: `radial-gradient(ellipse at center, transparent ${innerStop}%, rgba(16, 24, 20, ${alpha.toFixed(2)}) 100%)` }}
      />
    );
  }
  if (overlay.kind === "halftone") {
    return (
      <svg
        aria-hidden="true"
        data-filter-overlay="halftone"
        className="pointer-events-none absolute inset-0 size-full"
        style={{ opacity: overlay.opacity }}
      >
        <defs>
          <pattern
            id={patternId}
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
            patternTransform={`rotate(${overlay.angleDeg})`}
          >
            <circle cx="5" cy="5" r={overlay.dotSize} fill="#1f3028" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    );
  }
  if (overlay.kind === "poster-edges") {
    const edgeOpacity = Math.max(0.12, Math.min(0.45, overlay.amount / 240));
    return (
      <div
        aria-hidden="true"
        data-filter-overlay="poster-edges"
        className="pointer-events-none absolute inset-0"
        style={{
          boxShadow: `inset 0 0 0 2px rgba(23, 36, 30, ${edgeOpacity.toFixed(2)})`,
          backgroundImage: `repeating-linear-gradient(0deg, rgba(23, 36, 30, ${(edgeOpacity * 0.25).toFixed(2)}) 0px, rgba(23, 36, 30, ${(edgeOpacity * 0.25).toFixed(2)}) 1px, transparent 1px, transparent ${Math.max(4, overlay.scale)}px)`,
        }}
      />
    );
  }
  const warm = overlay.amount > 0;
  const tintAlpha = Math.min(0.32, Math.abs(overlay.amount) / 280);
  return (
    <div
      aria-hidden="true"
      data-filter-overlay="temperature"
      className="pointer-events-none absolute inset-0 mix-blend-soft-light"
      style={{
        backgroundColor: warm
          ? `rgba(217, 134, 64, ${tintAlpha.toFixed(2)})`
          : `rgba(74, 118, 138, ${tintAlpha.toFixed(2)})`,
      }}
    />
  );
}

export function MarketFilterPreview({ filter, className }: MarketFilterPreviewProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/gu, "");
  const headingId = `market-filter-heading-${uid}`;
  const noteId = `market-filter-note-${uid}`;
  const baseSkyId = `market-filter-sky-base-${uid}`;
  const baseCharId = `market-filter-char-base-${uid}`;
  const filteredSkyId = `market-filter-sky-fx-${uid}`;
  const filteredCharId = `market-filter-char-fx-${uid}`;
  const halftoneId = `market-filter-halftone-${uid}`;

  const [sliderPosition, setSliderPosition] = useState(50);
  const [activeSample, setActiveSample] = useState<"scene" | "character">("scene");

  const filterStyle = useMemo(() => marketFilterCss(filter.values), [filter.values]);
  const overlays = useMemo(
    () => marketFilterOverlay(filter.engine, filter.values),
    [filter.engine, filter.values],
  );

  return (
    <div
      role="region"
      aria-labelledby={headingId}
      aria-describedby={noteId}
      className={`overflow-hidden rounded-xl border border-line bg-card [word-break:keep-all] ${className ?? ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel/50 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Wand2 className="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 id={headingId} className="text-xs font-semibold text-fg">필터 효과 참고 일러스트 ({filter.name})</h2>
          <span className="inline-flex min-h-6 items-center rounded bg-raised px-1.5 text-xs text-fg-3">
            엔진: {filter.engine}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSample("scene")}
            aria-pressed={activeSample === "scene"}
            className={`inline-flex min-h-11 items-center rounded px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 pointer-coarse:min-h-11 pointer-coarse:px-3 ${
              activeSample === "scene" ? "bg-accent text-on-accent" : "bg-card text-fg-2 hover:bg-raised"
            }`}
          >
            배경 씬
          </button>
          <button
            type="button"
            onClick={() => setActiveSample("character")}
            aria-pressed={activeSample === "character"}
            className={`inline-flex min-h-11 items-center rounded px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 pointer-coarse:min-h-11 pointer-coarse:px-3 ${
              activeSample === "character" ? "bg-accent text-on-accent" : "bg-card text-fg-2 hover:bg-raised"
            }`}
          >
            캐릭터 컷
          </button>
        </div>
      </div>

      {/* Interactive Split Comparison View */}
      <div
        role="group"
        aria-label="필터 적용 예시와 원본 일러스트 비교"
        className="relative aspect-[16/8] w-full select-none overflow-hidden bg-canvas"
      >
        <div className="absolute inset-0">
          <SampleArtwork sample={activeSample} skyGradId={baseSkyId} charSkyId={baseCharId} />
        </div>

        <div
          className="absolute inset-0 overflow-hidden"
          style={{
            clipPath: `polygon(0 0, ${sliderPosition}% 0, ${sliderPosition}% 100%, 0 100%)`,
          }}
        >
          <div className="relative size-full" style={{ filter: filterStyle }}>
            <SampleArtwork sample={activeSample} skyGradId={filteredSkyId} charSkyId={filteredCharId} />
          </div>
          {overlays.map((overlay) => (
            <FilterOverlayLayer key={overlay.kind} overlay={overlay} patternId={`${halftoneId}-${overlay.kind}`} />
          ))}
        </div>

        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent shadow-sm"
          style={{ left: `${sliderPosition}%` }}
        >
          <div className="absolute top-1/2 flex min-h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-canvas px-1.5 text-xs font-bold text-fg shadow-sm">
            ↔
          </div>
        </div>

        <span className="absolute left-3 top-3 inline-flex min-h-6 items-center rounded bg-canvas px-2 text-xs font-semibold text-fg shadow-sm">
          효과 예시
        </span>
        <span className="absolute right-3 top-3 inline-flex min-h-6 items-center rounded bg-canvas px-2 text-xs font-semibold text-fg shadow-sm">
          원본 일러스트
        </span>

        <input
          type="range"
          min={0}
          max={100}
          value={sliderPosition}
          onChange={(e) => setSliderPosition(Number(e.target.value))}
          aria-label="필터 전후 비교 슬라이더"
          aria-valuetext={`왼쪽 효과 예시 ${sliderPosition}%, 오른쪽 원본 ${100 - sliderPosition}%`}
          className="absolute inset-x-4 bottom-3 z-20 h-11 w-[calc(100%-2rem)] cursor-ew-resize rounded-full bg-canvas/90 px-2 accent-accent shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas pointer-coarse:h-11"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel/30 px-4 py-2.5">
        <SlidersHorizontal className="h-3.5 w-3.5 text-fg-3" aria-hidden="true" />
        <span className="text-xs text-fg-3">파라미터:</span>
        {Object.entries(filter.values).map(([key, value]) => (
          <span key={key} className="rounded bg-raised px-2 py-0.5 text-xs text-fg-2 tabular-nums">
            <span className="text-fg-3">{key}:</span> <strong className="font-semibold text-fg">{String(value)}</strong>
          </span>
        ))}
      </div>
      <p id={noteId} className="border-t border-line bg-panel/30 px-4 py-2 text-xs leading-relaxed text-fg-3">
        실제 Studio 렌더가 아닌, 브라우저에서 지원되는 일부 파라미터를 단순 적용한 참고 일러스트예요.
      </p>
    </div>
  );
}
