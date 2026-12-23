import { ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Code2 } from "lucide-react";
import { useState } from "react";

import type { BilingualText } from "./competitor-benchmark-data";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface StudioNextGenInnovationsStripProps {
  readonly locale: "ko" | "en";
}

interface NextGenInnovationCardSpec {
  readonly id: "neural-memory" | "crossmedia-ip" | "rights-ledger" | "live-palette";
  readonly statusToneClass: "ts-status-good" | "ts-status-cool" | "ts-status-accent";
  readonly statusBadge: BilingualText;
  readonly title: BilingualText;
  readonly summary: BilingualText;
  readonly technicalNote: BilingualText;
  readonly modules: readonly string[];
  readonly experienceHref: string;
  readonly experienceLabel: BilingualText;
}

const INNOVATION_CARDS: readonly NextGenInnovationCardSpec[] = [
  {
    id: "neural-memory",
    statusToneClass: "ts-status-good",
    statusBadge: { ko: "구현 완료 · OPFS WAL", en: "Live · OPFS WAL" },
    title: { ko: "시각 기억 기반 무한 캔버스 히스토리", en: "Visual-Memory Infinite Canvas History" },
    summary: {
      ko: "최근 20단계는 RAM에서 즉시 되돌리고 초과 이력은 델타 압축해 OPFS WAL로 무제한 스필해요. 강제 새로고침 뒤에도 CRC-32·SHA-256 검증으로 0손실 복구해요.",
      en: "Keeps 20 hot undo steps in RAM and spills older deltas to OPFS WAL indefinitely, recovering with zero loss after forced reloads via CRC-32 and SHA-256 verification.",
    },
    technicalNote: {
      ko: "희소 델타 패치 + CompressionStream 자동 스필 + SQLite WASM WAL 체크포인트 스크러버",
      en: "Sparse delta patches + CompressionStream auto-spill + SQLite WASM WAL checkpoint scrubber",
    },
    modules: [
      "apps/web/src/domains/creator/session-endurance/history-opfs-spill-store.ts",
      "apps/web/src/domains/creator/runtime-resilience/sqlite-opfs-wal-scrubber.ts",
    ],
    experienceHref: "/studio/new",
    experienceLabel: { ko: "스튜디오 캔버스 체험", en: "Try live in Studio" },
  },
  {
    id: "crossmedia-ip",
    statusToneClass: "ts-status-cool",
    statusBadge: { ko: "구현 완료 · 파일 저장", en: "Live · File Export" },
    title: { ko: "웹툰 대본을 게임 대사 파일로", en: "Webtoon Script to Game Dialogue File" },
    summary: {
      ko: "콘티 대본을 비주얼노벨 엔진 Ren'Py의 스크립트나 CSV 표로 저장해요. 대사와 속마음, 해설을 적힌 순서대로 나누고 누가 말했는지 붙여요. 그림과 소리는 만들지 않고, 넣을 자리를 메모로 남겨요.",
      en: "Saves a storyboard script as a Ren'Py visual novel script or a CSV table. Dialogue, inner voice and narration stay in order with the speaker's name. It does not make pictures or sound; it leaves notes where they belong.",
    },
    technicalNote: {
      ko: "대본 표기 읽기 + Ren'Py 글자 규칙 변환(공식 SDK로 검사) + CSV 저장. 브라우저 안에서만 처리",
      en: "Script notation reader + Ren'Py character escaping (checked with the official SDK) + CSV export, all in the browser",
    },
    modules: [
      "apps/web/src/domains/creator/ai/assist/script-game-dialogue.ts",
      "apps/web/src/domains/creator/ai/StudioGameDialogueExport.tsx",
    ],
    experienceHref: "/studio/growth-ip",
    experienceLabel: { ko: "작가 성장·IP 확장 열기", en: "Open Creator growth & IP" },
  },
  {
    id: "rights-ledger",
    statusToneClass: "ts-status-accent",
    statusBadge: { ko: "구현 완료 · 출고 게이트", en: "Live · Export Gate" },
    title: { ko: "작화 증명 · 권리 BOM 저작권 원장", en: "Human Craft Proof & Rights BOM Ledger" },
    summary: {
      ko: "수작업 획 비중을 기록하는 인간 작화 증명서, 외주·시사 유출을 추적하는 비가시적 포렌식 워터마크, 출고 전 소재 라이선스를 검증하는 권리 BOM 원장을 통합했어요.",
      en: "Combines Human Craft Certificates for hand-drawn stroke share, Stealth Forensic Watermarks for leak tracing, and pre-export Rights BOM license verification.",
    },
    technicalNote: {
      ko: "인간 작화 등급 증명서 + 세션 해시 포렌식 워터마크 + 출고 전 Rights BOM 매니페스트 검증",
      en: "Human craft grade certificate + session-hash forensic watermark + pre-export Rights BOM audit",
    },
    modules: [
      "apps/web/src/domains/creator/global-ost-premiere/human-craft-and-ergonomic-trust.ts",
      "apps/web/src/domains/creator/assets/asset-rights-manifest.ts",
    ],
    experienceHref: "/studio/assets",
    experienceLabel: { ko: "권리 BOM · 작품 재료", en: "Open Rights BOM & project assets" },
  },
  {
    id: "live-palette",
    statusToneClass: "ts-status-good",
    statusBadge: { ko: "구현 완료 · WGSL SIMD", en: "Live · WGSL SIMD" },
    title: { ko: "실시간 7밴드 분광 안료 혼색(KM7)", en: "Real-Time 7-Band Spectral Pigment Mixing (KM7)" },
    summary: {
      ko: "420–670nm 7밴드를 vec4<f32> 2레지스터로 패킹한 100% 클린룸 Kubelka-Munk WGSL 커널이에요. 외부 독점 LUT 없이 감산 혼색과 광학 글레이징을 실시간 연산해요.",
      en: "Clean-room 420-670nm 7-band Kubelka-Munk WGSL kernel packed into two vec4<f32> SIMD registers, computing subtractive pigment mixing and glazing without proprietary LUTs.",
    },
    technicalNote: {
      ko: "CPU·WGSL 단일 진실 원본 코어 + 루프 없는 2레지스터 SIMD + 컬러 팝오버 라이브 프리뷰",
      en: "Single-source CPU/WGSL spectral core + branchless 2-register SIMD + live swatch preview",
    },
    modules: [
      "apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts",
      "apps/web/src/domains/creator/canvas-chrome/StudioSpectralBlendPreviewChip.tsx",
    ],
    experienceHref: "/studio/new",
    experienceLabel: { ko: "분광 팔레트 써보기", en: "Test KM7 in Studio" },
  },
];

const STRIP_COPY = {
  ko: {
    heading: "저장소 구현 4대 핵심 아키텍처",
    subtitle: "저장소에 실제 구현·연결된 4대 핵심 엔진이에요. 카드별 상세 보기로 실제 모듈 경로와 구현 구조를 바로 확인할 수 있어요.",
    toggleOpen: "구현 모듈·구조 보기",
    toggleClose: "구현 상세 접기",
    modulesLabel: "실제 저장소 모듈",
    architectureLabel: "핵심 구현 구조",
  },
  en: {
    heading: "4 Core Implemented Studio Engines",
    subtitle: "Four core engines implemented and wired in this repository. Toggle any card to inspect real repository module paths, architecture notes and live links.",
    toggleOpen: "Inspect modules & architecture",
    toggleClose: "Hide technical details",
    modulesLabel: "Verified repository modules",
    architectureLabel: "Core architecture",
  },
} as const;

export function StudioNextGenInnovationsStrip({ locale }: StudioNextGenInnovationsStripProps) {
  const copy = STRIP_COPY[locale];
  const [expandedIds, setExpandedIds] = useState<Readonly<Record<string, boolean>>>({});
  const toggleDetail = (id: NextGenInnovationCardSpec["id"]) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <section
      data-testid="benchmark-nextgen-innovations"
      aria-labelledby="benchmark-nextgen-innovations-heading"
      className="ts-showcase-reveal space-y-4"
    >
      <h2 id="benchmark-nextgen-innovations-heading" className="text-xl font-bold text-fg sm:text-2xl">
        {copy.heading}
      </h2>
      <p className="max-w-3xl text-sm leading-6 text-fg-2">{copy.subtitle}</p>

      <div className="grid gap-4 md:grid-cols-2">
        {INNOVATION_CARDS.map((card) => {
          const isOpen = Boolean(expandedIds[card.id]);
          const panelId = `nextgen-innov-detail-${card.id}`;

          return (
            <article
              key={card.id}
              data-testid={`nextgen-innov-card-${card.id}`}
              className="ts-showcase-sprite-card flex flex-col justify-between rounded-xl p-5"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-fg">{card.title[locale]}</h3>
                  <span className={cn("ts-status-pill", card.statusToneClass)}>
                    <CheckCircle2 size={12} aria-hidden="true" />
                    {card.statusBadge[locale]}
                  </span>
                </div>
                <p className="mt-3 text-xs leading-5 text-fg-2 sm:text-sm sm:leading-6">{card.summary[locale]}</p>
              </div>

              <div className="mt-4 space-y-3 border-t border-line/70 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid={`nextgen-innov-toggle-${card.id}`}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleDetail(card.id)}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  >
                    <Code2 size={14} aria-hidden="true" />
                    <span>{isOpen ? copy.toggleClose : copy.toggleOpen}</span>
                    {isOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                  </button>
                  <Link href={card.experienceHref} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 text-accent" })}>
                    <span>{card.experienceLabel[locale]}</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>

                {isOpen ? (
                  <div id={panelId} data-testid={`nextgen-innov-panel-${card.id}`} className="space-y-2 rounded-2xl border border-line bg-panel p-3.5 text-xs">
                    <p className="font-semibold text-fg">{copy.architectureLabel}</p>
                    <p className="leading-5 text-fg-2">{card.technicalNote[locale]}</p>
                    <p className="pt-1 font-semibold text-fg">{copy.modulesLabel}</p>
                    <ul className="space-y-1">
                      {card.modules.map((mod) => (
                        <li key={mod} className="break-all font-mono text-xs text-cool">{mod}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
