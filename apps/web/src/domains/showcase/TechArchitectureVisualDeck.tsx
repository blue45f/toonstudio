import { useState } from "react";

import type { NextGenWebApiProbeReport } from "./modern-tech-showcase-data";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { cn } from "@/shared/lib/utils";

export type TechSpectrumDomain = "draw" | "3d" | "character" | "market" | "collab";

interface ArchitectureLayerItem {
  readonly id: "l1" | "l2" | "l3" | "l4";
  /** 처음 보는 사람도 아는 이름. */
  readonly nameKo: string;
  readonly nameEn: string;
  readonly badge: string;
  readonly code: string;
  readonly domain: TechSpectrumDomain;
  readonly pigmentVar: string;
  readonly ko: string;
  readonly en: string;
  readonly flowKo: string;
  readonly flowEn: string;
}

const ARCHITECTURE_LAYERS: readonly ArchitectureLayerItem[] = [
  {
    id: "l1", nameKo: "그리기", nameEn: "Drawing", badge: "L1", code: "GPU / WASM", domain: "draw", pigmentVar: "var(--spectrum-pigment-draw)",
    ko: "WebGPU KM7 브러시 · Vello/Hokusai WASM · Web Audio Foley",
    en: "WebGPU KM7 brush · Vello/Hokusai WASM · Web Audio Foley",
    flowKo: "입력 필압과 7-band 분광 연산을 탭 안에서 처리해 L2 로컬 저장소로 커밋합니다.",
    flowEn: "Processes stylus pressure and 7-band spectral strokes locally before L2 commit.",
  },
  {
    id: "l2", nameKo: "저장·함께", nameEn: "Saving & sharing", badge: "L2", code: "LOCAL DB & CRDT", domain: "3d", pigmentVar: "var(--spectrum-pigment-3d)",
    ko: "SQLite WASM + OPFS 로컬 정본 · Yjs CRDT + WebRTC P2P",
    en: "SQLite WASM + OPFS local authority · Yjs CRDT + WebRTC P2P",
    flowKo: "OPFS SQLite 정본과 Yjs 상태 벡터로 오프라인 복구와 팀 동시 편집을 유지합니다.",
    flowEn: "Keeps crash-safe OPFS SQLite authority and lock-free Yjs CRDT merges in sync.",
  },
  {
    id: "l3", nameKo: "영상·권리", nameEn: "Video & rights", badge: "L3", code: "VIDEO & RIGHTS", domain: "character", pigmentVar: "var(--spectrum-pigment-character)",
    ko: "Remotion React 컴포지션 · Rights BOM 라이선스 검증 · 출고 팩",
    en: "Remotion React compositions · Rights BOM validator · Export pack",
    flowKo: "확정된 원고 컷을 Remotion 코드 영상과 Rights BOM 검수 팩으로 변환합니다.",
    flowEn: "Turns finalized comic cuts into deterministic Remotion videos and Rights BOM packs.",
  },
  {
    id: "l4", nameKo: "서버", nameEn: "Servers", badge: "L4", code: "EDGE HYBRID", domain: "market", pigmentVar: "var(--spectrum-pigment-market)",
    ko: "Cloudflare 정적/실시간 엣지 + 서울 onpod API 하이브리드",
    en: "Cloudflare static/realtime edge + Seoul onpod API hybrid",
    flowKo: "정적 자산은 Cloudflare 엣지에서, 인증·메타데이터는 서울 onpod API에서 처리합니다.",
    flowEn: "Serves static assets on Cloudflare edge while Seoul onpod API handles auth and data.",
  },
];

const GAUGE_RADIUS = 42;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * GAUGE_RADIUS;

export function TechHeroEmblemGauge({ locale, probe }: { readonly locale: "ko" | "en"; readonly probe: NextGenWebApiProbeReport }) {
  const emblemTilt = usePointerTilt<HTMLDivElement>({ maxTilt: 5, perspectivePx: 900, enableSpecularRim: true });
  const ratio = probe.totalCount > 0 ? probe.supportedCount / probe.totalCount : 0;
  const pct = Math.round(ratio * 100);
  const dashOffset = GAUGE_CIRCUMFERENCE * (1 - ratio);
  const tierText =
    probe.readinessTier === "nextgen-ready"
      ? (locale === "ko" ? "최신 웹 API 준비" : "Modern API ready")
      : probe.readinessTier === "progressive"
        ? (locale === "ko" ? "점진 가속 활성" : "Progressive boost")
        : (locale === "ko" ? "안전 폴백 모드" : "Safe fallback mode");

  return (
    <div data-testid="tech-hero-visual-deck" data-spectrum-domain="3d" className="atelier-chromatic-card flex flex-col justify-between gap-4 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center md:flex-col md:items-stretch xl:flex-row xl:items-center">
        <div className="flex shrink-0 items-center justify-center gap-3.5 sm:justify-start sm:gap-4 md:justify-center xl:justify-start">
          <div ref={emblemTilt.ref} {...emblemTilt.handlers} data-spectrum-domain="3d" className="atelier-emblem-stage size-24 shrink-0 p-2.5 sm:size-28">
            <img
              src="/assets/studio/vibrant-sprites/emblem-tech-lab.webp"
              alt={locale === "ko" ? "WebGPU 크리스탈과 황동 기어 기술 엠블럼" : "WebGPU crystal and brass gear engineering emblem"}
              width={256}
              height={256}
              decoding="async"
              className="size-full object-contain"
            />
          </div>
          <div className="relative size-24 shrink-0" data-testid="tech-hero-readiness-gauge">
            <svg viewBox="0 0 104 104" className="size-full -rotate-90" aria-hidden="true">
              <circle cx="52" cy="52" r={GAUGE_RADIUS} fill="none" stroke="var(--color-line-strong)" strokeWidth="8" />
              <circle
                cx="52" cy="52" r={GAUGE_RADIUS} fill="none" strokeWidth="8" strokeLinecap="round"
                stroke={ratio >= 0.5 ? "var(--color-good)" : "var(--spectrum-domain-pigment, var(--color-accent))"}
                strokeDasharray={GAUGE_CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-display text-lg font-bold leading-none tabular-nums text-fg">
                {probe.supportedCount}/{probe.totalCount}
              </span>
              <span className="mt-1 font-display text-[0.6875rem] font-semibold tabular-nums text-fg-3">{pct}%</span>
            </div>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-1.5 text-center sm:text-left md:text-center xl:text-left">
          <p className="text-xs font-bold text-fg-2 [word-break:keep-all]">
            {locale === "ko" ? "브라우저 API 준비도" : "Browser API readiness"}
          </p>
          <p
            data-testid="tech-hero-readiness-badge"
            className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--spectrum-domain-pigment-border,var(--color-line))] bg-[var(--spectrum-domain-pigment-soft,var(--color-raised))] px-2.5 py-1 text-xs font-bold text-fg [word-break:keep-all]"
          >
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))]" />
            {tierText}
          </p>
          <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">
            {locale === "ko" ? "미지원 항목은 자동 폴백으로 동작해요." : "Unsupported APIs fall back automatically."}
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2 border-t border-line/60 pt-3 text-center">
        <div>
          <dt className="text-[0.6875rem] font-semibold text-fg-3">{locale === "ko" ? "계층" : "Layers"}</dt>
          <dd className="font-display text-sm font-bold tabular-nums text-fg">L1–L4</dd>
        </div>
        <div>
          <dt className="text-[0.6875rem] font-semibold text-fg-3">{locale === "ko" ? "모듈" : "Modules"}</dt>
          <dd className="font-display text-sm font-bold tabular-nums text-fg">8</dd>
        </div>
        <div>
          <dt className="text-[0.6875rem] font-semibold text-fg-3">{locale === "ko" ? "코어" : "Cores"}</dt>
          <dd className="font-display text-sm font-bold tabular-nums text-fg">{probe.hardware.cores ?? "N/A"}</dd>
        </div>
      </dl>
    </div>
  );
}

/** 비스듬히 놓인 판 하나. 위에서 아래로 쌓여 도구가 서로 기대는 모습을 보여 준다. */
function LayerPlate({ layer, index, selected }: { readonly layer: ArchitectureLayerItem; readonly index: number; readonly selected: boolean }) {
  const y = 14 + index * 42;
  return (
    <g>
      <polygon points={`20,${y + 40} 160,${y + 80} 300,${y + 40} 300,${y + 52} 160,${y + 92} 20,${y + 52}`} fill={layer.pigmentVar} />
      <polygon
        points={`160,${y} 300,${y + 40} 160,${y + 80} 20,${y + 40}`}
        fill={selected ? layer.pigmentVar : "var(--color-card)"}
        stroke={layer.pigmentVar}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
    </g>
  );
}

export function TechLayerArchitectureDiagram({ locale }: { readonly locale: "ko" | "en" }) {
  const [selectedLayerId, setSelectedLayerId] = useState<ArchitectureLayerItem["id"]>("l1");
  const activeLayer = ARCHITECTURE_LAYERS.find((item) => item.id === selectedLayerId) ?? ARCHITECTURE_LAYERS[0]!;
  const ko = locale === "ko";

  return (
    <div data-testid="tech-layer-architecture-diagram" className="grid items-center gap-5 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:gap-10">
      <svg
        viewBox="0 0 320 240"
        className="mx-auto h-auto w-full max-w-72 md:max-w-none"
        role="img"
        aria-label={
          ko
            ? "L1 GPU/WASM에서 L2 로컬 DB, L3 영상·권리, L4 엣지 하이브리드로 이어지는 4계층 스택 도식"
            : "4-layer architecture flow diagram from L1 GPU/WASM through L2 local DB, L3 video and rights, to L4 edge hybrid"
        }
      >
        {[...ARCHITECTURE_LAYERS].reverse().map((layer) => (
          <LayerPlate key={layer.id} layer={layer} index={ARCHITECTURE_LAYERS.indexOf(layer)} selected={layer.id === selectedLayerId} />
        ))}
      </svg>

      <div className="min-w-0">
        <div role="group" aria-label={ko ? "4계층 아키텍처 스택 선택" : "Select architecture stack layer"} className="grid grid-cols-2 gap-2">
          {ARCHITECTURE_LAYERS.map((layer) => {
            const isSelected = layer.id === selectedLayerId;
            return (
              <button
                key={layer.id}
                type="button"
                data-testid={`tech-layer-step-${layer.id}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedLayerId(layer.id)}
                className={cn(
                  "flex min-h-14 items-center gap-3 rounded-xl border-2 bg-card px-4 text-left text-base font-bold text-fg transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  isSelected ? "border-fg" : "border-line",
                )}
              >
                <span aria-hidden="true" className="size-4 shrink-0 rounded-sm" style={{ background: layer.pigmentVar }} />
                {ko ? layer.nameKo : layer.nameEn}
              </button>
            );
          })}
        </div>
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-fg-2 focus-visible:outline-2 focus-visible:outline-accent">{ko ? "어떻게 움직이나" : "How it works"}</summary>
          <div data-testid="tech-layer-flow-detail" className="space-y-1 text-sm leading-6 text-fg-2">
            <p className="m-0 font-bold text-fg">{activeLayer.badge} · {activeLayer.code}</p>
            <p className="m-0">{ko ? activeLayer.ko : activeLayer.en}</p>
            <p className="m-0">{ko ? activeLayer.flowKo : activeLayer.flowEn}</p>
          </div>
        </details>
      </div>
    </div>
  );
}

export function TechChromeApiReadinessBar({ locale, probe }: { readonly locale: "ko" | "en"; readonly probe: NextGenWebApiProbeReport }) {
  const pct = probe.totalCount > 0 ? Math.round((probe.supportedCount / probe.totalCount) * 100) : 0;
  return (
    <div data-testid="tech-chrome-api-spectrum-bar" className="mt-4 space-y-2 border-t border-line/60 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-fg [word-break:keep-all]">
          {locale === "ko" ? "실시간 브라우저 API 지원률 스펙트럼" : "Live browser API support spectrum"}
        </span>
        <span className="font-display font-bold tabular-nums text-fg-2">
          {probe.supportedCount} / {probe.totalCount} ({pct}%)
        </span>
      </div>
      <div
        role="img"
        aria-label={
          locale === "ko"
            ? `${probe.totalCount}개 중 ${probe.supportedCount}개 웹 API 지원 (${pct}%)`
            : `${probe.supportedCount} of ${probe.totalCount} web APIs supported (${pct}%)`
        }
        className="grid grid-cols-8 gap-1.5"
      >
        {probe.items.map((item) => (
          <span
            key={item.id}
            title={`${item.name}: ${item.supported ? "OK" : "Fallback"}`}
            className={cn("h-2.5 rounded-full transition-colors duration-200 motion-reduce:transition-none", item.supported ? "bg-good" : "bg-warn/55")}
          />
        ))}
      </div>
    </div>
  );
}
