import "../../../../shared/styles/studio-route.css";

import {
  ArrowLeft,
  Gauge,
  GitFork,
  Library,
  RotateCcw,
  Star, SlidersHorizontal
} from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { registerStudioBrushGrainSourcesV1 } from "../studio-brush-grain-source-catalog";
import {
  STUDIO_COMPETITOR_FAVORITE_SLOT_SPECS,
  pinStudioCompetitorFavoritesToProductRepository,
  type StudioFavoriteSlotPinResult,
} from "../studio-competitor-favorite-slots";
import { refineStudioCompetitorFreehandStroke } from "../studio-competitor-stroke-refinement";
import {
  STUDIO_BRUSH_LABELS,
  STUDIO_BRUSH_LIBRARY_ROUTE,
  resolveStudioBrushEditorContext,
  type StudioBrushEditorContext,
} from "../studio-brush-product-model";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import {
  BrushLabFlagshipRecipeToolbar,
  BrushLabStylusCurveToolbar,
  BrushLabTaskNav,
  BrushLabWorkflowStepsDiagram,
  type BrushLabCurveOption,
  type BrushLabKernelOption,
  type BrushLabRecipeOption,
  type FlagshipRecipeId,
  type KernelModeId,
  type StylusCurveId,
} from "./BrushLabVisualPreviews";
import { brushLabTaskItems } from "./brush-lab-task-items";
import { BrushLabPigmentHeroStrip } from "./BrushLabPigmentHeroStrip";
import {
  BrushKernelLiveOscilloscopeSvg,
  BrushNibAcousticAuditionBar,
} from "./BrushLabTactileAcoustics";
import { StudioBrushIntegratedWorkbench } from "./StudioBrushIntegratedWorkbench";
import { StudioBrushLabLiveStrokePad } from "./StudioBrushLabLiveStrokePad";
import { StudioBrushProductCataloguePanel } from "./StudioBrushProductCataloguePanel";
import { isStudioBrushWorkOrRemixScope, resolveBrushStudioRecipeSelection } from "./brush-studio-version-integration";

const LazyStudioTextureToneLab = lazyRetry(
  () => import("../../drawing/StudioTextureToneLab").then((mod) => ({ default: mod.StudioTextureToneLab })),
  "StudioTextureToneLab",
);

const KERNEL_MODES: readonly BrushLabKernelOption[] = [
  { id: "dual-tip-multiply", ko: "듀얼 팁 Multiply 합성", en: "Dual-Tip Multiply Kernel", domain: "draw" },
  { id: "rebelle-wet-pigment", ko: "모세관 습식 안료 확산", en: "Capillary Wet-Pigment Diffusion", domain: "3d" },
  { id: "gpen-velocity-taper", ko: "G펜 속도 감응 칼끝 테이퍼", en: "G-Pen Velocity Taper", domain: "character" },
];

const STYLUS_CURVES: readonly BrushLabCurveOption[] = [
  { id: "scurve-soft-ink", ko: "S-커브 소프트 잉크 필압", en: "S-Curve Soft Ink Pressure", domain: "draw" },
  { id: "linear-precision", ko: "선형 정밀 드로잉 응답", en: "Linear Precision Response", domain: "3d" },
  { id: "heavy-chisel-tilt", ko: "고필압 치즐 기울기 보정", en: "Heavy Chisel Tilt Curve", domain: "character" },
];

const FLAGSHIP_RECIPES: readonly BrushLabRecipeOption[] = [
  { id: "csp-real-gpen-aa", ko: "리얼 G펜 · 서브픽셀 칼선", en: "Real G-Pen · Subpixel AA", spacing: 0.08, taper: 0.85, domain: "draw" },
  { id: "csp-dual-chalk-ink-liner", ko: "듀얼 초크 건식 펜선", en: "Dual-Chalk Dry Ink Liner", spacing: 0.08, taper: 0.78, domain: "character" },
  { id: "calligraphy-barrel-twist-nib", ko: "배럴 트위스트 납작 닙", en: "Barrel-Twist Chisel Nib", spacing: 0.08, taper: 0.68, domain: "collab" },
  { id: "procreate-6b-tilt-graphite", ko: "6B 틸트 그래파이트", en: "6B Tilt Graphite", spacing: 0.1, taper: 0.62, domain: "character" },
  { id: "rebelle-capillary-wash", ko: "모세관 꽃양배추 수채 워시", en: "Capillary Cauliflower Wash", spacing: 0.11, taper: 0.45, domain: "3d" },
  { id: "krita-impasto-fan-bristle", ko: "원심 강모 임파스토 믹서", en: "Centrifugal Impasto Bristle", spacing: 0.09, taper: 0.54, domain: "market" },
];

function resolveContextEn(ctx: StudioBrushEditorContext): { title: string; badge: string; ret: string } {
  if (ctx.kind === "remix") return { title: "Create Remix Brush", badge: "Remix Workspace", ret: "Back to Remix" };
  if (ctx.kind === "work") return { title: "Create Manuscript Brush", badge: "Active Manuscript", ret: "Back to Manuscript" };
  if (ctx.kind === "document") return { title: "Create Episode Brush", badge: "Episode Document", ret: "Back to Document" };
  if (ctx.mode === "edit") return { title: "Edit Saved Brush", badge: "Saved Brush Editor", ret: "Back to Library" };
  return { title: "Create Studio Brush", badge: "Brush Studio Library", ret: "Back to Studio" };
}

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
  const [kernelMode, setKernelMode] = useState<KernelModeId>("dual-tip-multiply");
  const [stylusCurve, setStylusCurve] = useState<StylusCurveId>("scurve-soft-ink");
  const pendingEnginePresetRef = useRef<{ kernelMode: KernelModeId; stylusCurve: StylusCurveId } | null>(null);
  const [flagshipRecipeId, setFlagshipRecipeId] = useState<FlagshipRecipeId>("csp-real-gpen-aa");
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
        src: "/brand/hero/remix-brush-hero.webp",
        srcSet: "/brand/hero/remix-brush-hero-960.webp 960w, /brand/hero/remix-brush-hero.webp 1680w",
        alt: pickLang(
          "하나의 원고 캔버스에서 주황과 청록 두 갈래로 갈라지는 리믹스 변형 캔버스와 붓",
          "Remix canvas branching into warm orange and teal creative streams with ink brushes",
        ),
      }
    : {
        src: "/brand/hero/brush-lab-hero.webp",
        srcSet: "/brand/hero/brush-lab-hero-960.webp 960w, /brand/hero/brush-lab-hero.webp 1680w",
        alt: pickLang(
          "붓과 잉크, 수채 도구와 펜 태블릿이 놓인 작가 책상에서 만화 원고를 그리는 손",
          "Artist desk with ink nibs, watercolor wash tools, and pen display illustrating a webtoon page",
        ),
      };

  const pageTitle = isRemixContext
    ? pickLang("리믹스 브러시", "Remix brush")
    : editingSavedBrush
      ? pickLang("브러시 편집", "Edit brush")
      : scopedDraft ? pickLang("원고 브러시", "Manuscript brush") : pickLang("새 브러시", "New brush");

  // 첫 화면은 붓 고르기다. 다른 일은 단추와 더보기에 있고, 들어간 뒤에만 이름표로 자리를 알린다.
  const choosing = activeTask === "presets";
  const pinNeedsAttention = pinError || pinResult?.status === "memory-only";

  return (
    <div className="mx-auto min-h-dvh w-full max-w-[1920px] px-4 py-4 sm:px-6 lg:px-8">
      <SceneHead
        scene="brushes"
        size="strip"
        title={pageTitle}
        corner={choosing ? undefined : <BrushLabTaskNav activeTask={activeTask} taskHref={taskHref} isKo={isKo} />}
        action={!choosing ? undefined : { label: pickLang("브러시 조절", "Adjust brush"), icon: SlidersHorizontal, to: taskHref("edit") }}
        moreLabel={pickLang("더보기", "More")}
        more={[
          { id: "library", label: pickLang(STUDIO_BRUSH_LABELS.choose, "Choose Brush"), icon: Library, to: STUDIO_BRUSH_LIBRARY_ROUTE },
          { id: "return", label: isKo ? context.returnLabel : contextEn.ret, icon: ArrowLeft, to: context.returnHref },
          ...(choosing ? brushLabTaskItems(taskHref, isKo, ["engine", "texture"]) : []),
        ]}
      />
      <PageExtra>
        <p className="m-0 text-sm font-bold text-fg">{isKo ? <>{context.workspaceTitle}</> : contextEn.title}</p>
        <p className="m-0 text-sm text-fg-2">{isKo ? <>{context.contextLabel}</> : contextEn.badge}</p>
      </PageExtra>
      {isRemixContext ? (
        <>
          <p className="m-0 mt-3 flex items-center gap-1.5 text-sm font-bold text-fg" role="status">
            <GitFork size={16} className="shrink-0" aria-hidden />
            {pickLang("리믹스 작업 중 · 원본은 그대로", "Remix in progress · original untouched")}
          </p>
          <PageExtra>
            <p className="m-0 text-sm text-fg-2">
              {pickLang(
                "이 작업 공간은 원본 작품에서 갈라져 나온 리믹스 전용이에요. 여기서 만든 브러시는 리믹스 원고에만 적용되고, 원본 작품은 바뀌지 않아요.",
                "This workspace belongs to a forked remix. Brushes saved here apply only to your remix draft without altering the original work.",
              )}
            </p>
          </PageExtra>
        </>
      ) : null}

      <PageExtra headOnly>
        <BrushLabPigmentHeroStrip
          isKo={isKo}
          isRemixContext={isRemixContext}
          selectedRecipeId={flagshipRecipeId}
          onSelectRecipe={setFlagshipRecipeId}
          disclosureContent={
            <div className="grid gap-4">
              <p className="m-0 text-sm leading-6 text-fg-2">
                {editingSavedBrush
                  ? pickLang("저장한 브러시를 실제 획으로 비교하면서 재료·입력·패턴·엔진 구성을 한곳에서 다듬어요.", "Refine your saved brush with live stroke comparison across material, stylus input, pattern, and engine nodes.")
                  : pickLang("시작 브러시를 고른 뒤 실제 획으로 시험하고, 재료·입력·패턴을 필요한 깊이까지 조절해요.", "Select a starting brush, test live strokes, and tune material, input, and pattern to the depth you need.")}{" "}
                {pickLang("기본 편집과 전문가 설정은 같은 브러시 정의와 저장 경로를 사용해요.", "Quick and expert modes share the exact same brush definition and persistence pipeline.")}
              </p>
              <figure className="m-0">
                <img src={heroArt.src} srcSet={heroArt.srcSet} sizes="(max-width: 1920px) 100vw, 1856px" width={1680} height={560} alt={heroArt.alt} loading="lazy" decoding="async" className="block aspect-[3/1] w-full rounded-2xl object-cover" />
                <figcaption className="mt-1 text-xs text-fg-3">{pickLang("브러시 엔진 · 필압·질감 아틀리에 일러스트", "Brush engine · pressure and texture atelier illustration")}</figcaption>
              </figure>
              <section className="grid gap-2 md:grid-cols-2" aria-label={pickLang("브러시 스튜디오 편집 깊이", "Brush Studio editing depth")}>
                <article className="rounded-2xl border border-line bg-card p-3.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-fg-3">QUICK</span>
                  <h3 className="mt-1 text-sm font-bold text-fg">{pickLang(STUDIO_BRUSH_LABELS.editCurrent, "Quick Canvas Brush Edit")}</h3>
                  <p className="mt-1 text-xs leading-5 text-fg-3">
                    {pickLang("캔버스 안에서 크기·필압·펜촉·질감을 빠르게 조절해요. 현재 작업을 끊지 않는 간편 모드예요.", "Adjust size, pressure, nib, and grain right inside the canvas without interrupting drawing.")}
                  </p>
                </article>
                <article aria-current="page" className="rounded-2xl border border-accent/45 bg-accent/10 p-3.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-accent">FULL · CURRENT</span>
                  <h3 className="mt-1 text-sm font-bold text-fg">{pickLang(`${STUDIO_BRUSH_LABELS.product} · ${STUDIO_BRUSH_LABELS.fullEditor}`, "Brush Studio · Full Editor")}</h3>
                  <p className="mt-1 text-xs leading-5 text-fg-3">
                    {pickLang("시작점 선택, 실제 입력 시험, A/B 비교, 재료·물리·패턴·엔진 구성과 저장을 한 화면에서 진행해요.", "Choose recipes, test live stylus strokes, run A/B comparisons, and configure material physics in one studio.")}
                  </p>
                </article>
              </section>

              <BrushLabWorkflowStepsDiagram isKo={isKo} />

              <div className="rounded-2xl border border-line bg-card p-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-fg">
                  <Gauge size={15} className="text-accent" aria-hidden />
                  <span>{pickLang("전문가 설정은 필요할 때만 표시돼요", "Expert engine settings appear only on demand")}</span>
                </div>
                <p className="mt-2 text-xs leading-6 text-fg-3">
                  {pickLang(
                    "기본 편집에서는 레시피·비교·재료·입력·패턴에 집중해요. 전문가 설정을 켜면 엔진 조합, 물리 패스, 공급자 호환성과 실행 비용을 추가로 확인할 수 있어요.",
                    "Default editing focuses on recipes, A/B comparison, material, stylus input, and patterns. Enable expert mode to inspect engine passes, physics nodes, and runtime cost.",
                  )}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-semibold text-fg-3">
                  {([
                    ["필압·기울기", "Pressure & Tilt"],
                    ["종이·재질", "Paper & Grain"],
                    ["수채·유화", "Watercolor & Oil"],
                    ["듀얼 팁·입자", "Dual Tip & Particles"],
                    ["패턴·문양", "Patterns"],
                    ["엔진 조합", "Engine Graph"],
                    ["가져오기·내보내기", "Import & Export"],
                  ] as const).map(([koLabel, enLabel]) => (
                    <span key={koLabel} className="rounded-full border border-line bg-panel px-2.5 py-1">{pickLang(koLabel, enLabel)}</span>
                  ))}
                </div>
              </div>

              <section
                aria-label={pickLang("용도별 대표 브러시 가이드", "Purpose-Built Brush Matching Guide")}
                data-testid="brush-lab-competitor-matching"
                className="rounded-2xl border border-accent/25 bg-accent/5 p-3.5"
              >
                <span className="block text-xs font-bold uppercase tracking-wide text-accent">
                  {pickLang("작업 용도별 대표 브러시 바로 시작하기", "START WITH STUDIO FLAGSHIP BRUSHES")}
                </span>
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
                      {pickLang("→ 샤프·수채 혼색 브러시 (견인줄 손떨림 보정 + 실제 물감처럼 색 섞기)", "-> Sharp & Water Mix Brush (Pulled-string stabilizer + pigment mix)")}
                    </span>
                  </div>
                  <div className="rounded-xl border border-line bg-card/85 px-3 py-2">
                    <strong className="block text-xs font-bold text-fg">{pickLang("습식 수채 · 두꺼운 유화 강모", "Wet Watercolor & Impasto Oil Bristle")}</strong>
                    <span className="mt-0.5 block text-xs leading-4 text-fg-3">
                      {pickLang("→ 모세관 꽃양배추 수채 / 원심 강모 임파스토 믹서 (커피링·부채꼴 강모)", "-> Capillary Cauliflower Wash & Centrifugal Impasto Bristle")}
                    </span>
                  </div>
                </div>
              </section>
            </div>
          }
        />
      </PageExtra>
      <h2 ref={taskHeading} tabIndex={-1} className="sr-only">{pickLang(({ presets: "브러시 고르기", edit: "브러시 조절", engine: "입력·엔진", texture: "질감·톤" } as Record<string, string>)[activeTask], ({ presets: "Choose a brush", edit: "Adjust brush", engine: "Input and engine", texture: "Texture and tone" } as Record<string, string>)[activeTask])}</h2>

      <section hidden={activeTask !== "engine"}
        data-testid="brush-lab-rea-wetmix-wgsl-bar"
        aria-label={pickLang("브러시 랩 습식 안료 및 스타일러스 커브 워크벤치", "Brush Lab Wet-Mix & Stylus Curve Workbench")}
        className="mt-3 mb-4 rounded-2xl border border-line bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-semibold text-accent">
            {pickLang("브러시 엔진 · 습식 혼색 & 스타일러스 커브", "BRUSH ENGINE · WET-MIX & STYLUS CURVE")}
          </span>
          <span className="rounded-lg border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2">
            {pickLang(
              "듀얼 팁 합성 · 습식 안료 확산 · 외부 브러시 파일 호환",
              "Dual-Tip Multiply · Wet Pigment Diffusion · External Brush Import",
            )}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-fg-2">
            {pickLang("붓질 처리 방식:", "Stroke Mode:")}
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
                data-spectrum-domain={item.domain}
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
                className={`atelier-kinetic-pill inline-flex min-h-11 items-center text-xs font-semibold ${STUDIO_FOCUS_RING}`}
              >
                {pickLang(item.ko, item.en)}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 space-y-2">
          <span className="block text-xs font-semibold text-fg-2">
            {pickLang("펜 압력 반응:", "Stylus Curve:")}
          </span>
          <BrushLabStylusCurveToolbar
            curves={STYLUS_CURVES}
            selectedId={stylusCurve}
            isKo={isKo}
            onSelect={selectStylusCurve}
            onNavigateKey={(event, idx) => {
              const nav = resolveToolbarNextIndex(event, idx, STYLUS_CURVES.length);
              const next = nav ? STYLUS_CURVES[nav.nextIndex] : undefined;
              if (!nav || !next) return;
              event.preventDefault();
              selectStylusCurve(next.id);
              focusToolbarButtonAt(event.currentTarget, nav.nextIndex);
            }}
          />
        </div>
        <div className="mt-3">
          <BrushKernelLiveOscilloscopeSvg kernelMode={kernelMode} stylusCurve={stylusCurve} isKo={isKo} />
        </div>
        <output
          data-testid="brush-lab-rea-status"
          aria-live="polite"
          aria-atomic="true"
          className="mt-2.5 block rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2"
        >
          {pickLang(
            `커널: ${activeKernel.ko} · 곡선: ${activeCurve.ko}`,
            `Kernel: ${activeKernel.en} · Curve: ${activeCurve.en}`,
          )}
        </output>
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
            <div>
              <Suspense fallback={<span role="status" className="block text-xs text-fg-2">{pickLang("질감·톤 실험실을 불러오는 중…", "Loading Texture & Tone Lab…")}</span>}>
                <LazyStudioTextureToneLab />
              </Suspense>
            </div>
          </section>
        ) : null}
      </div>
      <section hidden={activeTask !== "presets"}
        className="mt-3"
        data-testid="brush-lab-wave37-stroke-refinement-panel"
        aria-label={pickLang(
          "대표 브러시 곡률 보간 및 필선 미리보기 바",
          "Flagship Brush Curvature & Taper Preview Bar",
        )}
      >
        <SiteDisclosure
          title={pickLang("대표 브러시", "Flagship brushes")}
          icon={Star}
          badge={<span className="text-sm tabular-nums text-fg-2">{FLAGSHIP_RECIPES.length}</span>}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-xs font-semibold text-accent">
              {pickLang(
                "드로잉 캔버스 직결 · 곡률 적응 스탬프 & 서브픽셀 필선 보정",
                "LIVE CANVAS READY · ADAPTIVE CURVATURE STAMP & SUBPIXEL AA",
              )}
            </span>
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
          <BrushLabFlagshipRecipeToolbar
            recipes={FLAGSHIP_RECIPES}
            selectedId={flagshipRecipeId}
            isKo={isKo}
            onSelect={setFlagshipRecipeId}
            onNavigateKey={(event, idx) => {
              const nav = resolveToolbarNextIndex(event, idx, FLAGSHIP_RECIPES.length, true);
              const next = nav ? FLAGSHIP_RECIPES[nav.nextIndex] : undefined;
              if (!nav || !next) return;
              event.preventDefault();
              setFlagshipRecipeId(next.id);
              focusToolbarButtonAt(event.currentTarget, nav.nextIndex);
            }}
          />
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
          <BrushNibAcousticAuditionBar recipeId={flagshipRecipeId} isKo={isKo} />
          <output
            data-testid="brush-lab-wave37-metrics"
            aria-live="polite"
            aria-atomic="true"
            className="mt-2.5 block rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2 tabular-nums"
          >
            {pickLang(
              `레시피: ${activeFlagshipRecipe.ko} · 적응 스탬프 ${flagshipRefinement.stamps.length}개 · 코너 꺾임 감소 -${(flagshipRefinement.kinkReductionRatio01 * 100).toFixed(1)}% · 콩알자국 이득 -${(flagshipRefinement.scallopReductionGain01 * 100).toFixed(1)}% · 출필 끝선 반경 ${flagshipRefinement.terminalTaperRadiusPx.toFixed(2)}px`,
              `Recipe: ${activeFlagshipRecipe.en} · Stamps ${flagshipRefinement.stamps.length} · Kink -${(flagshipRefinement.kinkReductionRatio01 * 100).toFixed(1)}% · Scallop -${(flagshipRefinement.scallopReductionGain01 * 100).toFixed(1)}% · Tip ${flagshipRefinement.terminalTaperRadiusPx.toFixed(2)}px`,
            )}
          </output>
        </SiteDisclosure>
      </section>
    </div>
  );
}
