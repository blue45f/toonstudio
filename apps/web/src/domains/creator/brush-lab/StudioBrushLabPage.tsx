import "../../../shared/styles/studio-route.css";

import {
  ArrowLeft,
  Brush,
  CheckCircle2,
  Gauge,
  GitFork,
  Library,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";

import { registerStudioBrushGrainSourcesV1 } from "../brush/studio-brush-grain-source-catalog-v1";
import {
  STUDIO_COMPETITOR_FAVORITE_SLOT_SPECS,
  pinStudioCompetitorFavoritesToProductRepository,
  type StudioFavoriteSlotPinResult,
} from "../brush/studio-competitor-favorite-slots";
import { refineStudioCompetitorFreehandStroke } from "../brush/studio-competitor-stroke-refinement";
import {
  STUDIO_BRUSH_LABELS,
  STUDIO_BRUSH_LIBRARY_ROUTE,
  resolveStudioBrushEditorContext,
  type StudioBrushEditorContext,
} from "../brush/studio-brush-product-model";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { StudioBrushIntegratedWorkbench } from "./StudioBrushIntegratedWorkbench";
import { StudioBrushLabLiveStrokePad } from "./StudioBrushLabLiveStrokePad";
import { StudioBrushProductCataloguePanel } from "./StudioBrushProductCataloguePanel";
import { isStudioBrushWorkOrRemixScope, resolveBrushStudioRecipeSelection } from "./brush-studio-version-integration";

const LazyStudioTextureToneLab = lazyRetry(
  () => import("../drawing/StudioTextureToneLab").then((mod) => ({ default: mod.StudioTextureToneLab })),
  "StudioTextureToneLab",
);

const STEPS = [
  {
    icon: Sparkles, number: "1",
    title: "시작 브러시 선택", enTitle: "Pick a Starting Brush",
    description: "실제 결과와 손맛이 구분되는 제품 브러시나 목적별 레시피에서 시작해요.",
    enDescription: "Start from a studio-grade brush or purpose-built recipe with distinct stroke feel.",
  },
  {
    icon: Brush, number: "2",
    title: "실제 입력으로 시험", enTitle: "Test with Live Input",
    description: "현재 펜의 필압·기울기·속도로 직접 그리며 결과를 확인해요.",
    enDescription: "Draw directly with stylus pressure, tilt, and velocity to verify response.",
  },
  {
    icon: SlidersHorizontal, number: "3",
    title: "결과부터 조절", enTitle: "Tune Material & Edge",
    description: "기본 편집은 재료와 질감에 집중하고 엔진·물리는 필요할 때만 열어요.",
    enDescription: "Focus on material, taper, and grain first; open engine physics only when needed.",
  },
  {
    icon: CheckCircle2, number: "4",
    title: "저장하고 원고에 적용", enTitle: "Save & Paint on Canvas",
    description: "완성한 브러시를 라이브러리에 저장하고 원래 원고에서 바로 사용해요.",
    enDescription: "Save to your brush library and return directly to your active manuscript.",
  },
] as const;

function resolveContextEn(ctx: StudioBrushEditorContext): { title: string; badge: string; ret: string } {
  if (ctx.kind === "remix") return { title: "Create Remix Brush", badge: "Remix Workspace", ret: "Back to Remix" };
  if (ctx.kind === "work") return { title: "Create Manuscript Brush", badge: "Active Manuscript", ret: "Back to Manuscript" };
  if (ctx.kind === "document") return { title: "Create Episode Brush", badge: "Episode Document", ret: "Back to Document" };
  if (ctx.mode === "edit") return { title: "Edit Saved Brush", badge: "Saved Brush Editor", ret: "Back to Library" };
  return { title: "Create Studio Brush", badge: "Brush Studio Library", ret: "Back to Studio" };
}

const KERNEL_MODES = [
  { id: "dual-tip-multiply", ko: "듀얼 팁 Multiply 합성", en: "Dual-Tip Multiply Kernel" },
  { id: "rebelle-wet-pigment", ko: "모세관 습식 안료 확산", en: "Capillary Wet-Pigment Diffusion" },
  { id: "gpen-velocity-taper", ko: "G펜 속도 감응 칼끝 테이퍼", en: "G-Pen Velocity Taper" },
] as const;

const STYLUS_CURVES = [
  { id: "scurve-soft-ink", ko: "S-커브 소프트 잉크 필압", en: "S-Curve Soft Ink Pressure" },
  { id: "linear-precision", ko: "선형 정밀 드로잉 응답", en: "Linear Precision Response" },
  { id: "heavy-chisel-tilt", ko: "고필압 치즐 기울기 보정", en: "Heavy Chisel Tilt Curve" },
] as const;

const FLAGSHIP_RECIPES = [
  {
    id: "csp-real-gpen-aa",
    ko: "리얼 G펜 · 서브픽셀 칼선",
    en: "Real G-Pen · Subpixel AA",
    spacing: 0.08,
    taper: 0.85,
  },
  {
    id: "csp-dual-chalk-ink-liner",
    ko: "듀얼 초크 건식 펜선",
    en: "Dual-Chalk Dry Ink Liner",
    spacing: 0.08,
    taper: 0.78,
  },
  {
    id: "calligraphy-barrel-twist-nib",
    ko: "배럴 트위스트 납작 닙",
    en: "Barrel-Twist Chisel Nib",
    spacing: 0.08,
    taper: 0.68,
  },
  {
    id: "procreate-6b-tilt-graphite",
    ko: "6B 틸트 그래파이트",
    en: "6B Tilt Graphite",
    spacing: 0.1,
    taper: 0.62,
  },
  {
    id: "rebelle-capillary-wash",
    ko: "모세관 꽃양배추 수채 워시",
    en: "Capillary Cauliflower Wash",
    spacing: 0.11,
    taper: 0.45,
  },
  {
    id: "krita-impasto-fan-bristle",
    ko: "원심 강모 임파스토 믹서",
    en: "Centrifugal Impasto Bristle",
    spacing: 0.09,
    taper: 0.54,
  },
] as const;

function resolveToolbarNextIndex(
  event: KeyboardEvent<HTMLButtonElement>,
  currentIndex: number,
  total: number,
  allowDigits = false,
): { readonly nextIndex: number; readonly digitShortcut: boolean } | null {
  if (total <= 0) return null;
  if (
    allowDigits
    && !event.altKey
    && !event.ctrlKey
    && !event.metaKey
    && !event.shiftKey
    && /^[1-9]$/u.test(event.key)
  ) {
    const slot = Number(event.key) - 1;
    if (slot >= 0 && slot < total) {
      return { nextIndex: slot, digitShortcut: true };
    }
  }
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    return { nextIndex: (currentIndex + 1) % total, digitShortcut: false };
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    return { nextIndex: (currentIndex - 1 + total) % total, digitShortcut: false };
  }
  if (event.key === "Home") {
    return { nextIndex: 0, digitShortcut: false };
  }
  if (event.key === "End") {
    return { nextIndex: total - 1, digitShortcut: false };
  }
  return null;
}

function focusToolbarButtonAt(currentButton: HTMLButtonElement, nextIndex: number): void {
  const toolbar = currentButton.closest<HTMLElement>('[role="toolbar"]');
  const buttons = toolbar?.querySelectorAll<HTMLButtonElement>("button");
  const target = buttons?.[nextIndex];
  target?.focus({ preventScroll: true });
  target?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

/** Render the canonical full editor for the single Brush Studio product. */
export function StudioBrushLabPage() {
  const params = useParams<{ workId?: string; sourceWorkId?: string; brushId?: string }>();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const context = resolveStudioBrushEditorContext(params, location.search);
  const scopedDraft = isStudioBrushWorkOrRemixScope(context.scope);
  const requestedTask = searchParams.get("brushTask");
  const editRequested = Boolean(params.brushId || (scopedDraft && resolveBrushStudioRecipeSelection(searchParams)));
  const task = requestedTask ?? (editRequested ? "edit" : "presets");
  const activeTask = ["presets", "edit", "engine", "texture"].includes(task) ? task : "presets";
  const previousTask = useRef(activeTask);
  const taskHeading = useRef<HTMLHeadingElement>(null);
  const locationState: unknown = location.state;
  const focusBrushEditor = activeTask === "edit" && locationState !== null && typeof locationState === "object"
    && "focusBrushEditor" in locationState && locationState.focusBrushEditor === true;
  useEffect(() => {
    const taskChanged = previousTask.current !== activeTask;
    previousTask.current = activeTask;
    if (focusBrushEditor || taskChanged && (activeTask !== "edit" || !document.activeElement?.closest("[data-studio-brush-recipe-decision]"))) {
      taskHeading.current?.focus();
    }
  }, [activeTask, focusBrushEditor, location.key]);
  const [startedScope, setStartedScope] = useState<string | null>(null);
  useEffect(() => {
    if (activeTask === "edit") setStartedScope(context.scope);
  }, [activeTask, context.scope]);
  const taskHref = (next: string) => { const query = new URLSearchParams(location.search); query.set("brushTask", next); return `${location.pathname}?${query.toString()}${location.hash}`; };
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const [kernelMode, setKernelMode] = useState<(typeof KERNEL_MODES)[number]["id"]>("dual-tip-multiply");
  const [stylusCurve, setStylusCurve] = useState<(typeof STYLUS_CURVES)[number]["id"]>("scurve-soft-ink");
  const pendingEnginePresetRef = useRef<{ kernelMode: (typeof KERNEL_MODES)[number]["id"]; stylusCurve: (typeof STYLUS_CURVES)[number]["id"] } | null>(null);
  const [flagshipRecipeId, setFlagshipRecipeId] =
    useState<(typeof FLAGSHIP_RECIPES)[number]["id"]>("csp-real-gpen-aa");
  const [pinResult, setPinResult] = useState<StudioFavoriteSlotPinResult | null>(null);
  const [pinError, setPinError] = useState<boolean>(false);
  const [isPinningFavorites, setIsPinningFavorites] = useState<boolean>(false);
  const activeKernel = KERNEL_MODES.find((item) => item.id === kernelMode) ?? KERNEL_MODES[0];
  const activeCurve = STYLUS_CURVES.find((item) => item.id === stylusCurve) ?? STYLUS_CURVES[0];
  const activeFlagshipRecipe =
    FLAGSHIP_RECIPES.find((item) => item.id === flagshipRecipeId) ?? FLAGSHIP_RECIPES[0];

  const flagshipRefinement = useMemo(
    () =>
      refineStudioCompetitorFreehandStroke({
        points: [14, 38, 56, 8, 98, 40, 152, 10, 198, 28],
        pressures: [0.34, 0.78, 0.92, 0.68, 0.16],
        strokeWidthPx: 12,
        baseSpacingRatio: activeFlagshipRecipe.spacing,
        subdivisionsPerSegment: 8,
        exitTaperStrength01: activeFlagshipRecipe.taper,
      }),
    [activeFlagshipRecipe.spacing, activeFlagshipRecipe.taper],
  );

  const workbenchMounted = !scopedDraft || activeTask === "edit" || startedScope === context.scope;

  useEffect(() => {
    if (!workbenchMounted || !pendingEnginePresetRef.current) return;
    const pending = pendingEnginePresetRef.current;
    pendingEnginePresetRef.current = null;
    globalThis.dispatchEvent?.(
      new CustomEvent("toonspectrum:brush-lab-rea-preset", {
        detail: pending,
      }),
    );
  }, [workbenchMounted]);

  function selectKernelMode(nextId: (typeof KERNEL_MODES)[number]["id"]): void {
    setKernelMode(nextId);
    if (!workbenchMounted) {
      pendingEnginePresetRef.current = { kernelMode: nextId, stylusCurve };
    }
    globalThis.dispatchEvent?.(
      new CustomEvent("toonspectrum:brush-lab-rea-preset", {
        detail: { kernelMode: nextId },
      }),
    );
  }

  function selectStylusCurve(nextId: (typeof STYLUS_CURVES)[number]["id"]): void {
    setStylusCurve(nextId);
    if (!workbenchMounted) {
      pendingEnginePresetRef.current = { kernelMode, stylusCurve: nextId };
    }
    globalThis.dispatchEvent?.(
      new CustomEvent("toonspectrum:brush-lab-rea-preset", {
        detail: { stylusCurve: nextId },
      }),
    );
  }

  async function runPinFavorites(resetCustomizations: boolean): Promise<void> {
    if (isPinningFavorites) return;
    setIsPinningFavorites(true);
    setPinError(false);
    try {
      const result = await pinStudioCompetitorFavoritesToProductRepository(
        undefined,
        resetCustomizations ? { resetCustomizations: true } : undefined,
      );
      setPinResult(result);
    } catch {
      setPinError(true);
      setPinResult(null);
    } finally {
      setIsPinningFavorites(false);
    }
  }

  const contextEn = resolveContextEn(context);
  useEffect(() => {
    registerStudioBrushGrainSourcesV1();
  }, []);
  const editingSavedBrush = context.mode === "edit";
  const isRemixContext = context.kind === "remix";
  const heroArt = isRemixContext
    ? {
        src: "/brand/hero-20261009/remix-brush-hero.webp",
        srcSet: "/brand/hero-20261009/remix-brush-hero-960.webp 960w, /brand/hero-20261009/remix-brush-hero.webp 1680w",
        alt: pickLang(
          "하나의 원고 캔버스에서 주황과 청록 두 갈래로 갈라지는 리믹스 변형 캔버스와 붓",
          "Remix canvas branching into warm orange and teal creative streams with ink brushes",
        ),
      }
    : {
        src: "/brand/hero-20261009/brush-lab-hero.webp",
        srcSet: "/brand/hero-20261009/brush-lab-hero-960.webp 960w, /brand/hero-20261009/brush-lab-hero.webp 1680w",
        alt: pickLang(
          "붓과 잉크, 수채 도구와 펜 태블릿이 놓인 작가 책상에서 만화 원고를 그리는 손",
          "Artist desk with ink nibs, watercolor wash tools, and pen display illustrating a webtoon page",
        ),
      };

  const pinNeedsAttention = pinError || pinResult?.status === "memory-only";

  return (
    <div className="mx-auto min-h-screen w-full max-w-[1920px] px-4 py-5 sm:px-6 lg:px-8">
      <header className="relative overflow-hidden rounded-[1.75rem] border border-accent/25 bg-card p-4 shadow-sm sm:p-5">
        <img
          src="/brand/luminous-atelier-20261114/scene-brush-lab-master-atelier.webp"
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-[420px] object-cover opacity-20 mix-blend-luminosity lg:block"
        />
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-4xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent-soft/45 px-3 py-1 text-xs font-bold uppercase tracking-wide text-accent">
              <img
                src="/brand/luminous-atelier-20261114/icon-studio-pen-ink.webp"
                alt=""
                width={20}
                height={20}
                aria-hidden="true"
                className="size-5 shrink-0 rounded-md object-cover"
              />
              BRUSH STUDIO · LUMINOUS ATELIER
            </p>
            <h1 className="mt-2 text-pretty text-2xl font-bold tracking-tight text-fg sm:text-4xl">
              {isKo ? <>{context.workspaceTitle}</> : contextEn.title}
            </h1>
            <p className="mt-2 text-sm leading-6 text-fg-2">
              {pickLang("작업을 고른 뒤 브러시를 시험하고 저장하세요.", "Choose a task, test your brush, then save it.")}
            </p>
            <p className="mt-3 inline-flex rounded-full border border-line bg-panel px-3 py-1 text-xs font-bold text-fg-3">
              {isKo ? <>{context.contextLabel}</> : contextEn.badge}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={STUDIO_BRUSH_LIBRARY_ROUTE}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-4 py-2 text-sm font-bold text-fg transition-colors hover:border-line-strong hover:bg-raised ${STUDIO_FOCUS_RING}`}
            >
              <Library size={15} aria-hidden />
              {pickLang(STUDIO_BRUSH_LABELS.choose, "Choose Brush")}
            </Link>
            <Link
              href={context.returnHref}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-4 py-2 text-sm font-bold text-fg transition-colors hover:border-line-strong hover:bg-raised ${STUDIO_FOCUS_RING}`}
            >
              <ArrowLeft size={15} aria-hidden />
              {isKo ? context.returnLabel : contextEn.ret}
            </Link>
          </div>
        </div>

        {isRemixContext ? (
          <div className="relative z-10 mt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-accent/35 bg-accent/10 px-4 py-3" role="status">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
              <GitFork size={14} aria-hidden />
              {pickLang("리믹스 작업 중", "Remix in progress")}
            </span>
            <p className="text-xs leading-5 text-fg-2">
              {pickLang(
                "이 작업 공간은 원본 작품에서 갈라져 나온 리믹스 전용이에요. 여기서 만든 브러시는 리믹스 원고에만 적용되고, 원본 작품은 바뀌지 않아요.",
                "This workspace belongs to a forked remix. Brushes saved here apply only to your remix draft without altering the original work.",
              )}
            </p>
          </div>
        ) : null}

        <details className="relative z-10 mt-4"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{pickLang("시작 방법과 전문가 설정 안내", "Getting started and advanced settings guide")}</summary>
        <p className="mt-3 text-sm leading-7 text-fg-2">{editingSavedBrush ? pickLang("저장한 브러시를 실제 획으로 비교하면서 재료·입력·패턴·엔진 구성을 한곳에서 다듬어요.", "Refine your saved brush with live stroke comparison across material, stylus input, pattern, and engine nodes.") : pickLang("시작 브러시를 고른 뒤 실제 획으로 시험하고, 재료·입력·패턴을 필요한 깊이까지 조절해요.", "Select a starting brush, test live strokes, and tune material, input, and pattern to the depth you need.")} {pickLang("기본 편집과 전문가 설정은 같은 브러시 정의와 저장 경로를 사용해요.", "Quick and expert modes share the exact same brush definition and persistence pipeline.")}</p>
        <figure className="relative mt-4"><img src={heroArt.src} srcSet={heroArt.srcSet} sizes="(max-width: 1920px) 100vw, 1856px" width={1680} height={560} alt={heroArt.alt} loading="lazy" decoding="async" className="block aspect-[3/1] w-full rounded-2xl object-cover" /><figcaption className="mt-1 text-xs text-fg-3">{pickLang("브러시 엔진 · 필압·질감 아틀리에 일러스트", "Brush engine · pressure and texture atelier illustration")}</figcaption></figure>
        <section className="mt-6 grid gap-2 md:grid-cols-2" aria-label={pickLang("브러시 스튜디오 편집 깊이", "Brush Studio editing depth")}>
          <article className="rounded-2xl border border-line bg-panel/45 p-4">
            <span className="text-xs font-bold uppercase tracking-wide text-fg-3">QUICK</span>
            <h2 className="mt-1 text-sm font-bold text-fg">{pickLang(STUDIO_BRUSH_LABELS.editCurrent, "Quick Canvas Brush Edit")}</h2>
            <p className="mt-1 text-xs leading-5 text-fg-3">
              {pickLang("캔버스 안에서 크기·필압·펜촉·질감을 빠르게 조절해요. 현재 작업을 끊지 않는 간편 모드예요.", "Adjust size, pressure, nib, and grain right inside the canvas without interrupting drawing.")}
            </p>
          </article>
          <article aria-current="page" className="rounded-2xl border border-accent/45 bg-accent/10 p-4">
            <span className="text-xs font-bold uppercase tracking-wide text-accent">FULL · CURRENT</span>
            <h2 className="mt-1 text-sm font-bold text-fg">{pickLang(`${STUDIO_BRUSH_LABELS.product} · ${STUDIO_BRUSH_LABELS.fullEditor}`, "Brush Studio · Full Editor")}</h2>
            <p className="mt-1 text-xs leading-5 text-fg-3">
              {pickLang("시작점 선택, 실제 입력 시험, A/B 비교, 재료·물리·패턴·엔진 구성과 저장을 한 화면에서 진행해요.", "Choose recipes, test live stylus strokes, run A/B comparisons, and configure material physics in one studio.")}
            </p>
          </article>
        </section>

        <ol className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-4" aria-label={pickLang("브러시 전체 편집 단계", "Brush Studio workflow steps")}>
          {STEPS.map(({ icon: Icon, number, title, enTitle, description, enDescription }) => (
            <li key={number} className="rounded-2xl border border-line bg-panel/55 p-3.5">
              <div className="flex items-center gap-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                  <Icon size={15} aria-hidden />
                </span>
                <span className="text-xs font-bold text-accent">STEP {number}</span>
              </div>
              <strong className="mt-3 block text-sm text-fg">{pickLang(title, enTitle)}</strong>
              <span className="mt-1 block text-xs leading-5 text-fg-3">{pickLang(description, enDescription)}</span>
            </li>
          ))}
        </ol>

        <details className="mt-4 rounded-2xl border border-line bg-panel/35 p-3.5">
          <summary className={`flex min-h-11 cursor-pointer items-center gap-2 text-xs font-bold text-fg-2 ${STUDIO_FOCUS_RING}`}>
            <Gauge size={15} className="text-accent" aria-hidden />
            {pickLang("전문가 설정은 필요할 때만 표시돼요", "Expert engine settings appear only on demand")}
          </summary>
          <div className="mt-3 border-t border-line pt-3">
            <p className="text-xs leading-6 text-fg-3">
              {pickLang(
                "기본 편집에서는 레시피·비교·재료·입력·패턴에 집중해요. 전문가 설정을 켜면 엔진 조합, 물리 패스, 공급자 호환성과 실행 비용을 추가로 확인할 수 있어요.",
                "Default editing focuses on recipes, A/B comparison, material, stylus input, and patterns. Enable expert mode to inspect engine passes, physics nodes, and runtime cost.",
              )}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-semibold text-fg-3">
              {([
                ["필압·기울기", "Pressure & Tilt"],
                ["종이·재질", "Paper & Grain"],
                ["수채·유화", "Watercolor & Oil"],
                ["듀얼 팁·입자", "Dual Tip & Particles"],
                ["패턴·문양", "Patterns"],
                ["엔진 조합", "Engine Graph"],
                ["가져오기·내보내기", "Import & Export"],
              ] as const).map(([koLabel, enLabel]) => (
                <span key={koLabel} className="rounded-full border border-line bg-card px-2.5 py-1">{pickLang(koLabel, enLabel)}</span>
              ))}
            </div>
          </div>
        </details>

        <section
          aria-label={pickLang("용도별 대표 브러시 가이드", "Purpose-Built Brush Matching Guide")}
          data-testid="brush-lab-competitor-matching"
          className="mt-4 rounded-2xl border border-accent/25 bg-accent/5 p-3.5"
        >
          <p className="text-xs font-bold uppercase tracking-wide text-accent">
            {pickLang("PURPOSE BRUSH GUIDE · 작업 용도별 대표 브러시 바로 시작하기", "PURPOSE BRUSH GUIDE · START WITH STUDIO FLAGSHIP BRUSHES")}
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-line bg-card/85 px-3 py-2">
              <strong className="block text-xs font-bold text-fg">{pickLang("만화 펜선 · 리얼 G펜·마루펜", "Comic Inking · Real G-Pen & Maru")}</strong>
              <span className="mt-0.5 block text-xs leading-4 text-fg-3">
                {pickLang("→ 리얼 G펜 · 서브픽셀 칼선 (곡률 적응 스탬프 + 서브픽셀 경계 보정)", "-> Real G-Pen · Subpixel AA (Adaptive curvature stamp + crisp edge AA)")}
              </span>
            </div>
            <div className="rounded-xl border border-line bg-card/85 px-3 py-2">
              <strong className="block text-xs font-bold text-fg">{pickLang("연필 스케치 · 6B 연필·잉크 라이너", "Pencil Sketch · 6B Graphite & Ink Liner")}</strong>
              <span className="mt-0.5 block text-xs leading-4 text-fg-3">
                {pickLang("→ 6B 틸트 그래파이트 (저고도 기울기 측면 셰이딩 + 판화지 요철 침착)", "-> 6B Tilt Graphite (Low-angle tilt shading + printmaking tooth)")}
              </span>
            </div>
            <div className="rounded-xl border border-line bg-card/85 px-3 py-2">
              <strong className="block text-xs font-bold text-fg">{pickLang("정밀 선화 · 수채 혼색 블렌더", "Precision Line & Water Mix Blender")}</strong>
              <span className="mt-0.5 block text-xs leading-4 text-fg-3">
                {pickLang("→ 샤프·수채 혼색 브러시 (견인줄 손떨림 평활화 + 감산 안료 혼색)", "-> Sharp & Water Mix Brush (Pulled-string stabilizer + pigment mix)")}
              </span>
            </div>
            <div className="rounded-xl border border-line bg-card/85 px-3 py-2">
              <strong className="block text-xs font-bold text-fg">{pickLang("습식 수채 · 두꺼운 유화 강모", "Wet Watercolor & Impasto Oil Bristle")}</strong>
              <span className="mt-0.5 block text-xs leading-4 text-fg-3">
                {pickLang("→ 모세관 꽃양배추 수채 / 원심 강모 임파스토 믹서 (커피링·부채꼴 강모)", "-> Capillary Cauliflower Wash & Centrifugal Impasto Bristle")}
              </span>
            </div>
          </div>
        </section></details>
      </header>
      <nav aria-label={pickLang("브러시 작업 선택", "Choose a brush task")} className="my-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {([["presets", "브러시 고르기", "Choose a brush"], ["edit", "브러시 조절", "Adjust brush"], ["engine", "입력·엔진", "Input and engine"], ["texture", "질감·톤", "Texture and tone"]] as const).map(([id, ko, en]) => <Link key={id} href={taskHref(id)} aria-current={activeTask === id ? "page" : undefined}
          className={`flex min-h-12 items-center justify-center rounded-xl border px-3 py-3 text-sm font-semibold ${activeTask === id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg hover:bg-raised"} ${STUDIO_FOCUS_RING}`}>{pickLang(ko, en)}</Link>)}
      </nav>
      <h2 ref={taskHeading} tabIndex={-1} className="mb-4 text-lg font-bold text-fg">{pickLang(({ presets: "브러시 고르기", edit: "브러시 조절", engine: "입력·엔진", texture: "질감·톤" } as Record<string, string>)[activeTask], ({ presets: "Choose a brush", edit: "Adjust brush", engine: "Input and engine", texture: "Texture and tone" } as Record<string, string>)[activeTask])}</h2>

      <section hidden={activeTask !== "engine"}
        data-testid="brush-lab-rea-wetmix-wgsl-bar"
        aria-label={pickLang("브러시 랩 습식 안료 및 스타일러스 커브 워크벤치", "Brush Lab Wet-Mix & Stylus Curve Workbench")}
        className="mt-3 mb-4 rounded-2xl border border-line bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-xs font-semibold text-accent">
              {pickLang("브러시 엔진 · 습식 혼색 & 스타일러스 커브", "BRUSH ENGINE · WET-MIX & STYLUS CURVE")}
            </p>
            <p className="mt-2 text-xs font-semibold text-fg">
              {pickLang(
                "듀얼 팁·습식 안료 커널과 필압·기울기 응답 곡선을 조합해 실제 획감을 조율해요.",
                "Tune dual-tip and wet-pigment kernels with stylus pressure and tilt curves.",
              )}
            </p>
          </div>
          <span className="rounded-lg border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2">
            {pickLang(
              "듀얼 팁 합성 · 습식 안료 확산 · .sut / .kpp / .abr 호환",
              "Dual-Tip Multiply · Wet Pigment Diffusion · .sut / .kpp / .abr Import",
            )}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("커널 모드:", "Kernel Mode:")}
          </span>
          <div
            role="toolbar"
            aria-label={pickLang("커널 모드 선택", "Select Kernel Mode")}
            className="flex flex-wrap items-center gap-2"
          >
            {KERNEL_MODES.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                tabIndex={kernelMode === item.id ? 0 : -1}
                data-testid={`brush-lab-rea-kernel-${item.id}`}
                aria-pressed={kernelMode === item.id}
                onClick={() => selectKernelMode(item.id)}
                onKeyDown={(event) => {
                  const nav = resolveToolbarNextIndex(event, idx, KERNEL_MODES.length);
                  const next = nav ? KERNEL_MODES[nav.nextIndex] : undefined;
                  if (!nav || !next) return;
                  event.preventDefault();
                  selectKernelMode(next.id);
                  focusToolbarButtonAt(event.currentTarget, nav.nextIndex);
                }}
                className={`inline-flex min-h-11 items-center ${
                  kernelMode === item.id
                    ? "rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent"
                    : "rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2"
                } ${STUDIO_FOCUS_RING}`}
              >
                {pickLang(item.ko, item.en)}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("스타일러스 곡선:", "Stylus Curve:")}
          </span>
          <div
            role="toolbar"
            aria-label={pickLang("스타일러스 곡선 선택", "Select Stylus Curve")}
            className="flex flex-wrap items-center gap-2"
          >
            {STYLUS_CURVES.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                tabIndex={stylusCurve === item.id ? 0 : -1}
                data-testid={`brush-lab-rea-curve-${item.id}`}
                aria-pressed={stylusCurve === item.id}
                onClick={() => selectStylusCurve(item.id)}
                onKeyDown={(event) => {
                  const nav = resolveToolbarNextIndex(event, idx, STYLUS_CURVES.length);
                  const next = nav ? STYLUS_CURVES[nav.nextIndex] : undefined;
                  if (!nav || !next) return;
                  event.preventDefault();
                  selectStylusCurve(next.id);
                  focusToolbarButtonAt(event.currentTarget, nav.nextIndex);
                }}
                className={`inline-flex min-h-11 items-center ${
                  stylusCurve === item.id
                    ? "rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent"
                    : "rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2"
                } ${STUDIO_FOCUS_RING}`}
              >
                {pickLang(item.ko, item.en)}
              </button>
            ))}
          </div>
        </div>
        <p
          data-testid="brush-lab-rea-status"
          aria-live="polite"
          aria-atomic="true"
          className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2"
        >
          {pickLang(
            `커널: ${activeKernel.ko} · 곡선: ${activeCurve.ko}`,
            `Kernel: ${activeKernel.en} · Curve: ${activeCurve.en}`,
          )}
        </p>
      </section>

      <section hidden={activeTask !== "presets"}
        data-testid="brush-lab-wave37-stroke-refinement-panel"
        aria-label={pickLang(
          "대표 브러시 곡률 보간 및 필선 미리보기 바",
          "Flagship Brush Curvature & Taper Preview Bar",
        )}
        className="mb-5 rounded-2xl border border-line bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-semibold text-accent">
              {pickLang(
                "드로잉 캔버스 직결 · 곡률 적응 스탬프 & 서브픽셀 필선 보정",
                "LIVE CANVAS READY · ADAPTIVE CURVATURE STAMP & SUBPIXEL AA",
              )}
            </p>
            <p className="mt-1 text-xs text-fg-2">
              {pickLang(
                "아래 대표 브러시 6종은 원고 드로잉 캔버스와 브러시 스튜디오에 함께 등록되어 바로 사용할 수 있어요.",
                "These 6 flagship recipes run natively in both Brush Studio and the live drawing canvas.",
              )}
            </p>
          </div>
          <svg
            viewBox="0 0 212 48"
            className="h-11 w-52 shrink-0 rounded-xl border border-line bg-panel/80"
            aria-label={pickLang("구심 곡률 보간 스탬프 프리뷰", "Centripetal adaptive stamp preview")}
          >
            <polyline
              points="14,38 56,8 98,40 152,10 198,28"
              fill="none"
              stroke="currentColor"
              strokeOpacity={0.28}
              strokeDasharray="3 2"
              strokeWidth={1}
            />
            {flagshipRefinement.stamps.map((s, idx) => (
              <circle
                key={idx}
                cx={s.x}
                cy={s.y}
                r={Math.max(0.6, s.radiusPx * 0.65)}
                className="text-accent"
                fill="currentColor"
                fillOpacity={0.34}
              />
            ))}
          </svg>
        </div>
        <div
          role="toolbar"
          aria-label={pickLang("대표 6종 레시피 선택 (방향키·숫자 1~6)", "Select 6 Flagship Recipes (Arrow Keys or 1-6)")}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          {FLAGSHIP_RECIPES.map((recipe, idx) => (
            <button
              key={recipe.id}
              type="button"
              tabIndex={flagshipRecipeId === recipe.id ? 0 : -1}
              aria-keyshortcuts={String(idx + 1)}
              data-testid={`brush-lab-wave37-recipe-${recipe.id}`}
              aria-pressed={flagshipRecipeId === recipe.id}
              onClick={() => setFlagshipRecipeId(recipe.id)}
              onKeyDown={(event) => {
                const nav = resolveToolbarNextIndex(event, idx, FLAGSHIP_RECIPES.length, true);
                const next = nav ? FLAGSHIP_RECIPES[nav.nextIndex] : undefined;
                if (!nav || !next) return;
                event.preventDefault();
                setFlagshipRecipeId(next.id);
                focusToolbarButtonAt(event.currentTarget, nav.nextIndex);
              }}
              className={`inline-flex min-h-11 items-center ${
                flagshipRecipeId === recipe.id
                  ? "rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent"
                  : "rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2"
              } ${STUDIO_FOCUS_RING}`}
            >
              {pickLang(`${idx + 1}. ${recipe.ko}`, `${idx + 1}. ${recipe.en}`)}
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isPinningFavorites}
              aria-busy={isPinningFavorites || undefined}
              data-testid="brush-lab-pin-favorites-btn"
              onClick={() => {
                void runPinFavorites(false);
              }}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-bold text-accent hover:bg-accent/20 disabled:opacity-60 ${STUDIO_FOCUS_RING}`}
            >
              {pickLang(
                `원고 캔버스 빠른 선반에 대표 ${STUDIO_COMPETITOR_FAVORITE_SLOT_SPECS.length}종 고정 배치`,
                `Pin ${STUDIO_COMPETITOR_FAVORITE_SLOT_SPECS.length} Flagships to Canvas Quick Shelf`,
              )}
            </button>
            <button
              type="button"
              disabled={isPinningFavorites}
              data-testid="brush-lab-restore-favorites-order-btn"
              onClick={() => {
                void runPinFavorites(true);
              }}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 hover:border-line-strong hover:bg-raised disabled:opacity-60 ${STUDIO_FOCUS_RING}`}
            >
              <RotateCcw size={13} aria-hidden />
              {pickLang("기본값·1~6 순서 복원", "Restore Default 1-6 Order")}
            </button>
          </div>
          {pinError || pinResult !== null ? (
            <span
              role={pinNeedsAttention ? "alert" : "status"}
              aria-live="polite"
              aria-atomic="true"
              data-testid="brush-lab-pin-favorites-status"
              className={`font-mono text-xs font-semibold ${pinNeedsAttention ? "text-bad" : "text-accent"}`}
            >
              {pinNeedsAttention
                ? pickLang(
                    "저장소 제한으로 영구 저장하지 못하고 현재 화면 복구본만 준비했어요. 공간 확인 후 다시 시도해 주세요.",
                    "Storage unavailable: prepared in-memory recovery slots only. Check storage and retry.",
                  )
                : pinResult?.status === "pinned-memory-session"
                  ? pickLang(
                      `현재 세션 빠른 선반에 ${pinResult.pinnedCount}종 고정 완료 (비영속 세션${pinResult.collapsedDuplicateCount > 0 ? ` · 중복 ${pinResult.collapsedDuplicateCount}개 병합` : ""})`,
                      `Pinned ${pinResult.pinnedCount} flagships to active session quick shelf (non-persistent${pinResult.collapsedDuplicateCount > 0 ? ` · merged ${pinResult.collapsedDuplicateCount} duplicates` : ""})`,
                    )
                  : pickLang(
                      `원고 캔버스 즐겨찾기 빠른 선반에 ${pinResult?.pinnedCount ?? 0}종 고정 완료${(pinResult?.collapsedDuplicateCount ?? 0) > 0 ? ` (중복 ${pinResult?.collapsedDuplicateCount}개 병합)` : ""}`,
                      `Pinned ${pinResult?.pinnedCount ?? 0} flagship brushes to canvas quick shelf${(pinResult?.collapsedDuplicateCount ?? 0) > 0 ? ` (merged ${pinResult?.collapsedDuplicateCount} duplicates)` : ""}`,
                    )}
            </span>
          ) : null}
        </div>
        <p
          data-testid="brush-lab-wave37-metrics"
          aria-live="polite"
          aria-atomic="true"
          className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2"
        >
          {pickLang(
            `레시피: ${activeFlagshipRecipe.ko} · 적응 스탬프 ${flagshipRefinement.stamps.length}개 · 코너 꺾임 감소 -${(flagshipRefinement.kinkReductionRatio01 * 100).toFixed(1)}% · 콩알자국 이득 -${(flagshipRefinement.scallopReductionGain01 * 100).toFixed(1)}% · 출필 끝선 반경 ${flagshipRefinement.terminalTaperRadiusPx.toFixed(2)}px`,
            `Recipe: ${activeFlagshipRecipe.en} · Stamps ${flagshipRefinement.stamps.length} · Kink -${(flagshipRefinement.kinkReductionRatio01 * 100).toFixed(1)}% · Scallop -${(flagshipRefinement.scallopReductionGain01 * 100).toFixed(1)}% · Tip ${flagshipRefinement.terminalTaperRadiusPx.toFixed(2)}px`,
          )}
        </p>
      </section>

      <StudioBrushLabLiveStrokePad lang={lang} />

      <div className="mt-5 space-y-5">
        {activeTask === "presets" ? (
          <div><StudioBrushProductCataloguePanel baseHref={context.baseHref} /></div>
        ) : null}
        <div key={context.scope} hidden={activeTask !== "edit"}>
          {workbenchMounted ? <StudioBrushIntegratedWorkbench scope={context.scope} /> : null}
        </div>
        {activeTask === "texture" ? (
          <section
            aria-label={pickLang("질감·톤 실험실", "Texture & Tone Lab")}
            className="overflow-hidden rounded-[1.75rem] border border-line bg-card/55 p-5 shadow-sm sm:p-7"
          >
            <div className="max-w-4xl">
              <p className="text-xs font-bold uppercase tracking-wide text-accent">
                {pickLang("질감 · 톤 실험실", "TEXTURE · TONE LAB")}
              </p>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-fg sm:text-2xl">
                {pickLang("질감·톤 실험실", "Texture & Tone Lab")}
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-7 text-fg-2">
                {pickLang(
                  "브러시에 종이결을 입히고, 만화 톤을 붙이고, 색감을 한 번에 바꾸는 실험실이에요. 이중 브러시·스크린톤·그라데이션 맵을 실시간 캔버스 프리뷰로 시험해 보세요.",
                  "Layer paper grain onto brushes, apply manga screentones, and remap color palettes in one place. Test dual brushes, screentones, and gradient maps live.",
                )}
              </p>
            </div>
            <div className="mt-5">
              <Suspense fallback={<p role="status" className="text-xs text-fg-2">{pickLang("질감·톤 실험실을 불러오는 중…", "Loading Texture & Tone Lab…")}</p>}>
                <LazyStudioTextureToneLab />
              </Suspense>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
