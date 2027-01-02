import { ArrowUpRight, Boxes, Camera, Clapperboard, Download } from "lucide-react";
import { Suspense, useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { STUDIO_BG3D_CONTROL_BUTTON, studioBg3dClassNames as cx } from "./studio-bg3d-editor-ui";
import { StudioBg3dProSuiteRuntimeContext, useStudioBg3dProSuiteRuntime } from "./studio-bg3d-suite-runtime-context";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";
import { StudioBg3dCompositionLensPanel } from "./StudioBg3dCompositionLensPanel";
import { StudioBg3dProfessionalReadinessPanel } from "./StudioBg3dProfessionalReadinessPanel";

const SplatReference = lazyRetry(() => import("../scene-3d/core-runtime/specialists/StudioScene3dSplatReferencePanel").then((module) => ({ default: module.StudioScene3dSplatReferencePanel })), "StudioScene3dSplatReferencePanel");
const AssetTools = lazyRetry(() => import("../scene-3d/core-runtime/specialists/StudioScene3dAssetToolsPanel").then((module) => ({ default: module.StudioScene3dAssetToolsPanel })), "StudioScene3dAssetToolsPanel");
const Director = lazyRetry(() => import("./StudioBg3dCinematicDirectorPanel").then((module) => ({ default: module.StudioBg3dCinematicDirectorPanel })), "StudioBg3dCinematicDirectorPanel");
const MultiPass = lazyRetry(() => import("./StudioBg3dMultiPassExporterPanel").then((module) => ({ default: module.StudioBg3dMultiPassExporterPanel })), "StudioBg3dMultiPassExporterPanel");

export type ProSuiteActiveTab = "lens" | "director" | "multipass";
export type ProSuiteCategory = "director";
export interface StudioBg3dProSuitePanelProps {
  readonly disabled?: boolean;
  readonly onOpenPrecisionModeler?: () => void;
}

const TOOLS = [
  { id: "lens", label: "구도", icon: Camera },
  { id: "director", label: "컷 디렉터", icon: Clapperboard },
  { id: "multipass", label: "원고 출력", icon: Download },
] as const;

/** Only canonical scene commands belong here. Prototype calculators are not production controls. */
export function StudioBg3dProSuitePanel({
  disabled = false,
  onOpenPrecisionModeler,
}: StudioBg3dProSuitePanelProps) {
  const t = useBilingual("scene3d-specialists");
  const runtime = useStudioBg3dProSuiteRuntime();
  const id = useId();
  const [assetToolsOpen, setAssetToolsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ProSuiteActiveTab>("lens");
  const [visited, setVisited] = useState<ReadonlySet<ProSuiteActiveTab>>(() => new Set(["lens"]));
  const locked = disabled || (runtime?.disabled ?? true);
  const modelerUnavailableReason = !onOpenPrecisionModeler
    ? t(
        "문서 편집기에서 3D 장면을 열면 정밀 3D 모델링으로 이동할 수 있어요.",
        "Open a 3D scene from the document editor to go to precision 3D modeling.",
      )
    : locked
      ? t(
          "현재 3D 장면이 잠겨 있거나 준비 중이에요.",
          "The 3D scene is currently locked or initializing.",
        )
      : undefined;

  function activate(tab: ProSuiteActiveTab) {
    setActiveTab(tab);
    if (!visited.has(tab)) setVisited(new Set([...visited, tab]));
  }

  return (
    <div className="space-y-3 p-3 text-fg break-keep" data-bg3d-production-workbench="true">
      <div>
        <h2 className="text-sm font-semibold">웹툰 컷 제작</h2>
        <p className="mt-1 text-xs leading-relaxed text-fg-2">구도를 잡고, 여러 컷으로 저장한 뒤, 레이어가 나뉜 원고로 출력해요.</p>
      </div>
      {!runtime ? <p role="status" className="rounded-lg border border-line p-3 text-xs text-fg-2">3D 장면을 연 뒤 사용할 수 있어요.</p> : null}
      {runtime ? (
        <StudioBg3dProfessionalReadinessPanel readiness={runtime.professionalReadiness} />
      ) : null}
      <section
        aria-labelledby={`${id}-precision-modeler-title`}
        className="rounded-xl border border-line bg-card/75 p-3 shadow-sm"
      >
        <div className="flex items-start gap-2.5">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-md bg-raised text-fg-2"
            aria-hidden="true"
          >
            <Boxes className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 id={`${id}-precision-modeler-title`} className="text-xs font-semibold text-fg">
              {t("정밀 3D 모델링", "Precision 3D modeling")}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-fg-2">
              {t(
                "책상·의자 같은 소품을 직접 만들고 다듬는 작업대를 열어요. 지금 장면은 먼저 안전하게 보관되고, 만든 결과는 이 편집기로 돌아와요.",
                "Open the workbench for building and refining props such as desks and chairs. This scene is safely kept first, and your result comes back to this editor.",
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="studio-bg3d-open-precision-modeler"
          disabled={locked || !onOpenPrecisionModeler}
          title={modelerUnavailableReason}
          onClick={onOpenPrecisionModeler}
          className={cx(
            STUDIO_BG3D_CONTROL_BUTTON,
            "mt-3 w-full border-line bg-card text-fg hover:bg-raised disabled:border-line/60 disabled:text-fg-3",
          )}
        >
          <Boxes className="size-3.5 shrink-0 text-fg-2" aria-hidden="true" />
          {t("정밀 3D 모델링 열기", "Open precision 3D modeling")}
          <ArrowUpRight className="ml-auto size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
        </button>
        {onOpenPrecisionModeler ? (
          <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
            {t(
              "배경 속 물체를 자동으로 바꾸지 않아요. 새로 만든 모델만 확인을 거쳐 3D 배경 편집기로 전달돼요.",
              "Objects already in the background are never changed automatically. Only newly built models are checked and sent back to the 3D background editor.",
            )}
          </p>
        ) : (
          <p className="mt-1.5 text-xs leading-relaxed text-fg-3" aria-live="polite">
            {t(
              "문서 편집기에서 3D 장면을 열면 정밀 3D 모델링으로 이동할 수 있어요.",
              "Open a 3D scene from the document editor to go to precision 3D modeling.",
            )}
          </p>
        )}
      </section>
      <button type="button" aria-expanded={assetToolsOpen} aria-controls={`${id}-asset-tools`} disabled={locked}
        title={locked ? t("3D 장면을 연 뒤 고급 자산 가공을 사용할 수 있어요.", "Open a 3D scene to use advanced asset processing.") : undefined}
        className={cx(STUDIO_BG3D_CONTROL_BUTTON, "w-full")} onClick={() => setAssetToolsOpen((open) => !open)}>
        {t("3D 자산 고급 가공 · LOD / 불리언 / 이동 경로", "Advanced 3D assets · LOD / Boolean / Navigation")}
      </button>
      {assetToolsOpen ? <div id={`${id}-asset-tools`}><Suspense fallback={<StudioPanelLoading label={t("3D 자산 도구를 불러오는 중이에요.", "Loading 3D asset tools.")} />}>
        <AssetTools disabled={locked || runtime?.proSuiteActive === false} inplaceTools={runtime?.inplaceTools} />
        <SplatReference disabled={locked || runtime?.proSuiteActive === false} />
      </Suspense></div> : null}
      <div role="tablist" aria-label="웹툰 컷 제작 단계" className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-panel/70 p-1">
        {TOOLS.map((tool, index) => {
          const Icon = tool.icon;
          return <button key={tool.id} type="button" role="tab" id={`${id}-${tool.id}-tab`} aria-controls={`${id}-${tool.id}-panel`}
            aria-selected={activeTab === tool.id} tabIndex={activeTab === tool.id ? 0 : -1}
            className={cx(STUDIO_BG3D_CONTROL_BUTTON, "border-transparent px-1 font-medium", activeTab === tool.id ? "bg-card text-fg shadow-xs" : "text-fg-2 hover:bg-raised")}
            onClick={() => activate(tool.id)} onKeyDown={(event) => {
              const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
              const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? TOOLS.length - 1 : step ? (index + step + TOOLS.length) % TOOLS.length : null;
              if (nextIndex === null) return;
              event.preventDefault();
              const next = TOOLS[nextIndex];
              activate(next.id);
              document.getElementById(`${id}-${next.id}-tab`)?.focus();
            }}><Icon className="size-3.5 shrink-0" aria-hidden="true" />{tool.label}</button>;
        })}
      </div>
      {TOOLS.map((tool) => <div key={tool.id} role="tabpanel" id={`${id}-${tool.id}-panel`} aria-labelledby={`${id}-${tool.id}-tab`} hidden={activeTab !== tool.id}>
        {visited.has(tool.id) ? <Suspense fallback={<StudioPanelLoading label={t("제작 도구를 불러오는 중이에요.", "Loading production tools.")} />}>
          {tool.id === "lens" ? <StudioBg3dCompositionLensPanel disabled={locked} /> : null}
          {tool.id === "director" && runtime ? <Director disabled={locked || activeTab !== "director" || runtime.proSuiteActive === false} /> : null}
          {tool.id === "multipass" && runtime?.productionBatch ? <StudioBg3dProSuiteRuntimeContext.Provider
            value={{ ...runtime, outputPreviewActive: activeTab === "multipass" && runtime.proSuiteActive !== false }}>
            <MultiPass disabled={locked} />
          </StudioBg3dProSuiteRuntimeContext.Provider> : null}
          {tool.id === "multipass" && runtime && !runtime.productionBatch ? <p role="status" className="p-3 text-xs text-fg-2">출력할 장면과 컷 정보를 준비하고 있어요.</p> : null}
        </Suspense> : null}
      </div>)}
    </div>
  );
}
