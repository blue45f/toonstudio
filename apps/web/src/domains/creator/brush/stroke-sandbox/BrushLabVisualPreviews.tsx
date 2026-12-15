import { ArrowRight, Brush, CheckCircle2, Palette, SlidersHorizontal } from "lucide-react";
import type { KeyboardEvent } from "react";

import Link from "@/shared/navigation/router-link";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

export type KernelModeId = "dual-tip-multiply" | "rebelle-wet-pigment" | "gpen-velocity-taper";
export type StylusCurveId = "scurve-soft-ink" | "linear-precision" | "heavy-chisel-tilt";
export type FlagshipRecipeId =
  | "csp-real-gpen-aa"
  | "csp-dual-chalk-ink-liner"
  | "calligraphy-barrel-twist-nib"
  | "procreate-6b-tilt-graphite"
  | "rebelle-capillary-wash"
  | "krita-impasto-fan-bristle";

export interface BrushLabKernelOption {
  readonly id: KernelModeId;
  readonly ko: string;
  readonly en: string;
  readonly domain: "draw" | "3d" | "character";
}

export interface BrushLabCurveOption {
  readonly id: StylusCurveId;
  readonly ko: string;
  readonly en: string;
  readonly domain: "draw" | "3d" | "character";
}

export interface BrushLabRecipeOption {
  readonly id: FlagshipRecipeId;
  readonly ko: string;
  readonly en: string;
  readonly spacing: number;
  readonly taper: number;
  readonly domain: "draw" | "3d" | "character" | "market" | "collab";
}

const CURVE_SVGS: Readonly<Record<StylusCurveId, { readonly path: string; readonly x: number; readonly y: number }>> = {
  "scurve-soft-ink": { path: "M 5 27 C 19 27, 23 5, 51 5", x: 28, y: 16 },
  "linear-precision": { path: "M 5 27 L 51 5", x: 28, y: 16 },
  "heavy-chisel-tilt": { path: "M 5 27 Q 39 27, 51 5", x: 35, y: 21 },
};

const WORKFLOW_STEPS = [
  { icon: Palette, number: "1", domain: "draw" as const, ko: "시작 브러시 선택", en: "Pick a Starting Brush", koDesc: "실제 결과와 손맛이 구분되는 제품 브러시나 목적별 레시피에서 시작해요.", enDesc: "Start from a studio-grade brush or purpose-built recipe with distinct stroke feel." },
  { icon: Brush, number: "2", domain: "3d" as const, ko: "실제 입력으로 시험", en: "Test with Live Input", koDesc: "현재 펜의 필압·기울기·속도로 직접 그리며 결과를 확인해요.", enDesc: "Draw directly with stylus pressure, tilt, and velocity to verify response." },
  { icon: SlidersHorizontal, number: "3", domain: "character" as const, ko: "결과부터 조절", en: "Tune Material & Edge", koDesc: "기본 편집은 재료와 질감에 집중하고 엔진·물리는 필요할 때만 열어요.", enDesc: "Focus on material, taper, and grain first; open engine physics only when needed." },
  { icon: CheckCircle2, number: "4", domain: "market" as const, ko: "저장하고 원고에 적용", en: "Save & Paint on Canvas", koDesc: "완성한 브러시를 라이브러리에 저장하고 원래 원고에서 바로 사용해요.", enDesc: "Save to your brush library and return directly to your active manuscript." },
] as const;

const TASK_ITEMS = [
  { id: "presets", ko: "브러시 고르기", en: "Choose a brush", domain: "draw" as const, icon: "/brand/luminous-atelier-20261114/icon-studio-pen-ink.webp" },
  { id: "edit", ko: "브러시 조절", en: "Adjust brush", domain: "character" as const, icon: "/brand/toonstudio-premium-icons/canvas.webp" },
  { id: "engine", ko: "입력·엔진", en: "Input and engine", domain: "3d" as const, icon: "/brand/luminous-atelier-20261114/icon-studio-layers-color.webp" },
  { id: "texture", ko: "질감·톤", en: "Texture and tone", domain: "market" as const, icon: "/brand/toonstudio-premium-icons/materials.webp" },
] as const;

export function BrushLabWorkflowStepsDiagram({ isKo }: { readonly isKo: boolean }) {
  return (
    <ol className="atelier-visual-strip mt-4 grid gap-2.5 md:grid-cols-2 xl:grid-cols-4" aria-label={isKo ? "브러시 전체 편집 단계" : "Brush Studio workflow steps"}>
      {WORKFLOW_STEPS.map(({ icon: Icon, number, domain, ko, en, koDesc, enDesc }, index) => (
        <li key={number} data-spectrum-domain={domain} className="atelier-chromatic-card flex flex-col p-3.5">
          <div className="flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl" style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
              <Icon size={15} aria-hidden="true" />
            </span>
            <span className="font-mono text-xs font-bold tabular-nums" style={{ color: "var(--spectrum-domain-pigment)" }}>STEP 0{number}</span>
            {index < WORKFLOW_STEPS.length - 1 ? <ArrowRight size={13} aria-hidden="true" className="ml-auto hidden text-fg-3 xl:block" /> : null}
          </div>
          <strong className="mt-2.5 block text-sm text-fg [word-break:keep-all]">{isKo ? ko : en}</strong>
          <span className="mt-1 block text-xs leading-5 text-fg-2 [word-break:keep-all]">{isKo ? koDesc : enDesc}</span>
        </li>
      ))}
    </ol>
  );
}

export function BrushLabTaskNav({
  activeTask, taskHref, isKo,
}: {
  readonly activeTask: string; readonly taskHref: (next: string) => string; readonly isKo: boolean;
}) {
  return (
    <nav aria-label={isKo ? "브러시 작업 선택" : "Choose a brush task"} className="my-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {TASK_ITEMS.map((item) => {
        const active = activeTask === item.id;
        return (
          <Link
            key={item.id}
            href={taskHref(item.id)}
            data-spectrum-domain={item.domain}
            aria-current={active ? "page" : undefined}
            className={`atelier-chromatic-card flex min-h-12 items-center justify-center gap-2.5 px-3 py-2.5 text-sm font-bold [word-break:keep-all] ${active ? "ring-1 ring-accent/50 text-fg" : "text-fg-2 hover:text-fg"} ${STUDIO_FOCUS_RING}`}
            style={active ? { borderColor: "var(--spectrum-domain-pigment)", backgroundColor: "var(--spectrum-domain-pigment-soft)" } : undefined}
          >
            <img src={item.icon} alt="" aria-hidden="true" width={24} height={24} loading="lazy" decoding="async" className="size-6 shrink-0 object-contain" />
            <span>{isKo ? item.ko : item.en}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function MiniRecipeStrokeSvg({ id }: { readonly id: FlagshipRecipeId }) {
  return (
    <svg viewBox="0 0 76 22" width="76" height="22" aria-hidden="true" className="h-5 w-16 shrink-0 overflow-visible">
      {id === "csp-real-gpen-aa" ? (
        <path d="M4 16 C18 4, 34 4, 46 12 C56 18, 66 11, 72 6 C66 14, 55 20, 44 14 C33 8, 19 8, 4 16 Z" fill="var(--spectrum-pigment-draw)" />
      ) : id === "csp-dual-chalk-ink-liner" ? (
        <>
          <path d="M5 15 C22 6, 44 17, 71 7" fill="none" stroke="var(--spectrum-pigment-character)" strokeWidth="4.2" strokeLinecap="round" strokeDasharray="7 2.2 3 1.8" />
          <path d="M7 16 C25 8, 46 18, 69 9" fill="none" stroke="var(--spectrum-pigment-character)" strokeWidth="1.6" strokeOpacity="0.55" strokeDasharray="2 3" />
        </>
      ) : id === "calligraphy-barrel-twist-nib" ? (
        <path d="M6 17 L18 5 L27 7 L15 19 Z M25 14 C38 5, 52 17, 70 6 L72 9 C53 20, 39 9, 27 17 Z" fill="var(--spectrum-pigment-collab)" />
      ) : id === "procreate-6b-tilt-graphite" ? (
        <>
          <path d="M5 14 C22 7, 48 16, 71 8" fill="none" stroke="var(--color-fg-2)" strokeWidth="5.5" strokeOpacity="0.28" strokeLinecap="round" />
          <path d="M5 14 C22 7, 48 16, 71 8" fill="none" stroke="var(--color-fg)" strokeWidth="1.8" strokeDasharray="3 1.5" strokeLinecap="round" />
          <path d="M12 16 L18 9 M26 14 L32 8 M42 16 L48 10 M58 14 L64 8" stroke="var(--color-fg-2)" strokeWidth="1" strokeOpacity="0.5" />
        </>
      ) : id === "rebelle-capillary-wash" ? (
        <>
          <path d="M6 13 C22 5, 44 18, 70 9" fill="none" stroke="var(--spectrum-pigment-3d)" strokeWidth="9" strokeOpacity="0.26" strokeLinecap="round" />
          <path d="M10 13 C26 7, 46 16, 66 9" fill="none" stroke="var(--spectrum-pigment-3d)" strokeWidth="4.2" strokeOpacity="0.62" strokeLinecap="round" />
          <circle cx="24" cy="10" r="4.2" fill="var(--spectrum-pigment-3d)" fillOpacity="0.22" />
          <circle cx="52" cy="13" r="4.8" fill="var(--spectrum-pigment-3d)" fillOpacity="0.2" />
        </>
      ) : (
        <>
          <path d="M5 9 C24 3, 48 14, 71 6" fill="none" stroke="var(--spectrum-pigment-market)" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M5 13 C24 7, 48 18, 71 10" fill="none" stroke="var(--spectrum-pigment-market)" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M6 17 C25 11, 48 21, 70 14" fill="none" stroke="var(--spectrum-pigment-market)" strokeWidth="1.7" strokeOpacity="0.72" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function BrushLabFlagshipRecipeToolbar({
  recipes, selectedId, isKo, onSelect, onNavigateKey,
}: {
  readonly recipes: readonly BrushLabRecipeOption[];
  readonly selectedId: FlagshipRecipeId;
  readonly isKo: boolean;
  readonly onSelect: (id: FlagshipRecipeId) => void;
  readonly onNavigateKey: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
}) {
  return (
    <div role="toolbar" aria-label={isKo ? "대표 6종 레시피 선택 (방향키·숫자 1~6)" : "Select 6 Flagship Recipes (Arrow Keys or 1-6)"} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {recipes.map((recipe, idx) => {
        const active = selectedId === recipe.id;
        return (
          <button
            key={recipe.id}
            type="button"
            data-spectrum-domain={recipe.domain}
            tabIndex={active ? 0 : -1}
            aria-keyshortcuts={String(idx + 1)}
            data-testid={`brush-lab-wave37-recipe-${recipe.id}`}
            aria-pressed={active}
            onClick={() => onSelect(recipe.id)}
            onKeyDown={(event) => onNavigateKey(event, idx)}
            className={`atelier-chromatic-card inline-flex min-h-11 items-center justify-between gap-2.5 px-3 py-2 text-left text-xs font-semibold [word-break:keep-all] ${active ? "text-fg ring-1 ring-accent/45" : "text-fg-2 hover:text-fg"} ${STUDIO_FOCUS_RING}`}
            style={active ? { borderColor: "var(--spectrum-domain-pigment)", backgroundColor: "var(--spectrum-domain-pigment-soft)" } : undefined}
          >
            <span className="min-w-0 truncate">{isKo ? `${idx + 1}. ${recipe.ko}` : `${idx + 1}. ${recipe.en}`}</span>
            <MiniRecipeStrokeSvg id={recipe.id} />
          </button>
        );
      })}
    </div>
  );
}

export function BrushLabStylusCurveToolbar({
  curves, selectedId, isKo, onSelect, onNavigateKey,
}: {
  readonly curves: readonly BrushLabCurveOption[];
  readonly selectedId: StylusCurveId;
  readonly isKo: boolean;
  readonly onSelect: (id: StylusCurveId) => void;
  readonly onNavigateKey: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
}) {
  return (
    <div role="toolbar" aria-label={isKo ? "스타일러스 곡선 선택" : "Select Stylus Curve"} className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
      {curves.map((item, idx) => {
        const active = selectedId === item.id;
        const svg = CURVE_SVGS[item.id];
        return (
          <button
            key={item.id}
            type="button"
            data-spectrum-domain={item.domain}
            tabIndex={active ? 0 : -1}
            data-testid={`brush-lab-rea-curve-${item.id}`}
            aria-pressed={active}
            onClick={() => onSelect(item.id)}
            onKeyDown={(event) => onNavigateKey(event, idx)}
            className={`atelier-chromatic-card inline-flex min-h-11 items-center gap-3 px-3 py-2 text-left text-xs font-semibold [word-break:keep-all] ${active ? "text-fg ring-1 ring-accent/45" : "text-fg-2 hover:text-fg"} ${STUDIO_FOCUS_RING}`}
            style={active ? { borderColor: "var(--spectrum-domain-pigment)", backgroundColor: "var(--spectrum-domain-pigment-soft)" } : undefined}
          >
            <svg viewBox="0 0 56 32" width="56" height="32" aria-hidden="true" className="h-8 w-14 shrink-0 rounded-md border border-line bg-canvas p-0.5">
              <line x1="5" y1="27" x2="51" y2="5" stroke="var(--color-line-strong)" strokeWidth="1" strokeDasharray="2 2" />
              <path d={svg.path} fill="none" stroke="var(--spectrum-domain-pigment)" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx={svg.x} cy={svg.y} r="2.6" fill="var(--spectrum-domain-pigment)" />
            </svg>
            <span className="min-w-0 flex-1">{isKo ? item.ko : item.en}</span>
          </button>
        );
      })}
    </div>
  );
}
