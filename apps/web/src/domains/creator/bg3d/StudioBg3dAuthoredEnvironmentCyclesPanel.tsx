import { bg3dPanelStatusText } from "../studio-bg3d-panel-status-i18n";
import { useState } from "react";

import {
  applyStudioBg3dCyclesLayerOverrides,
  buildStudioBg3dCyclesMultiPassPsd,
  type StudioBg3dCyclesLayerOverrideMap,
  type StudioBg3dCyclesPassBufferMap,
  type StudioBg3dCyclesPassKey,
} from "./studio-bg3d-cycles-multipass-compositor";
import {
  STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS,
  STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS,
  STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS,
  buildStudioBg3dCyclesCompositorLayerPlan,
  getStudioBg3dEnvironmentCyclesPasses,
  resolveStudioBg3dCc0CounterpartEnvironment,
  type StudioBg3dCyclesCompositorLayerDescriptor,
  type StudioBg3dEnvironmentAsset,
  type StudioBg3dEnvironmentTheme,
} from "./studio-bg3d-environment-catalog";

import { cx } from "@/shared/lib/cx";

export interface StudioBg3dAuthoredEnvironmentCyclesPanelProps {
  readonly disabled?: boolean;
  readonly defaultExpanded?: boolean;
  readonly onAdd: (id: string) => void;
}

type PanelTab = "authored-v1" | "cycles-v6";
type CyclesPassKey = StudioBg3dCyclesCompositorLayerDescriptor["pass"];

const THEME_LABELS_KO: Readonly<Record<StudioBg3dEnvironmentTheme, string>> = Object.freeze({
  nature: "자연·정원",
  home: "주거·실내",
  hospitality: "카페·로비",
  urban: "도시·거리",
  education: "학교·캠퍼스",
  healthcare: "병원·의료",
  heritage: "전통·한옥",
  retail: "상점·매장",
  transit: "교통·역사",
  fantasy: "판타지",
  "science-fiction": "SF·연구소",
});

const AUTHORED_THEMES: readonly StudioBg3dEnvironmentTheme[] = Object.freeze(
  Array.from(new Set(STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.map((asset) => asset.theme))),
);

const PASS_LABELS_KO: Readonly<Record<CyclesPassKey, string>> = Object.freeze({
  beauty: "Beauty (컬러 원화)",
  ao: "AO (접촉 그림자)",
  normal: "Normal (법선 조명 가이드)",
  depth: "Depth (깊이 안개 가이드)",
});

function formatKilobytes(bytes: number): string {
  return `${Math.round(bytes / 1024).toLocaleString("ko-KR")}KB`;
}

function buildFallbackCyclesPassBuffers(
  width: number,
  height: number,
): StudioBg3dCyclesPassBufferMap {
  const createSolid = (r: number, g: number, b: number, a = 255): Uint8ClampedArray => {
    const buf = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = a;
    }
    return buf;
  };
  return {
    beauty: createSolid(218, 210, 198, 255),
    ao: createSolid(196, 196, 196, 255),
    normal: createSolid(128, 128, 255, 255),
    depth: createSolid(180, 190, 205, 255),
  };
}

export function StudioBg3dAuthoredEnvironmentCyclesPanel({
  disabled = false,
  defaultExpanded = false,
  onAdd,
}: StudioBg3dAuthoredEnvironmentCyclesPanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [activeTab, setActiveTab] = useState<PanelTab>("authored-v1");
  const [themeFilter, setThemeFilter] = useState<StudioBg3dEnvironmentTheme | "all">("all");
  const [selectedV6Id, setSelectedV6Id] = useState<string>(
    STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS[0]?.id ?? "",
  );
  const [activePass, setActivePass] = useState<CyclesPassKey>("beauty");
  const [layerOverrides, setLayerOverrides] = useState<StudioBg3dCyclesLayerOverrideMap>({});
  const [psdReceiptText, setPsdReceiptText] = useState<string | null>(null);

  const visibleAuthoredAssets = STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.filter(
    (asset) => themeFilter === "all" || asset.theme === themeFilter,
  );

  const selectedV6Asset: StudioBg3dEnvironmentAsset | undefined =
    STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.find((asset) => asset.id === selectedV6Id) ??
    STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS[0];

  const selectedCyclesPasses = selectedV6Asset
    ? getStudioBg3dEnvironmentCyclesPasses(selectedV6Asset.id)
    : null;
  const baseCompositorPlan = selectedV6Asset
    ? buildStudioBg3dCyclesCompositorLayerPlan(selectedV6Asset.id)
    : null;
  const compositorPlan = baseCompositorPlan
    ? applyStudioBg3dCyclesLayerOverrides(baseCompositorPlan, layerOverrides)
    : null;
  const activeLayerDescriptor =
    compositorPlan?.find((layer) => layer.pass === activePass) ?? compositorPlan?.[0] ?? null;

  const handleTogglePassVisible = (pass: StudioBg3dCyclesPassKey, currentVisible: boolean) => {
    setLayerOverrides((prev) => ({
      ...prev,
      [pass]: {
        ...prev[pass],
        visible: !currentVisible,
      },
    }));
  };

  const handleChangePassOpacity = (pass: StudioBg3dCyclesPassKey, nextOpacityPercent: number) => {
    const clamped = Math.min(100, Math.max(0, nextOpacityPercent)) / 100;
    setLayerOverrides((prev) => ({
      ...prev,
      [pass]: {
        ...prev[pass],
        opacity: clamped,
      },
    }));
  };

  const handleExportCyclesPsd = () => {
    if (disabled || !selectedV6Asset || !compositorPlan) return;
    const exportWidth = 64;
    const exportHeight = 48;
    const result = buildStudioBg3dCyclesMultiPassPsd({
      environmentId: selectedV6Asset.id,
      title: `${selectedV6Asset.name} Cycles 4-Pass`,
      width: exportWidth,
      height: exportHeight,
      layers: compositorPlan,
      buffers: buildFallbackCyclesPassBuffers(exportWidth, exportHeight),
    });
    setPsdReceiptText(
      `PSD 생성 완료: ${result.fileName} (${result.layerNames.length}레이어 · 활성 ${result.visiblePassCount}패스 · ${formatKilobytes(result.byteLength)})`,
    );
  };

  const handleAddEnvironment = (environmentId: string) => {
    if (disabled) return;
    onAdd(environmentId);
  };

  return (
    <section
      data-testid="bg3d-authored-cycles-panel"
      aria-label="자체 제작 CC0 웹툰 배경 및 V6 Cycles 멀티패스 레퍼런스"
      className="mt-3 rounded-xl border border-line bg-card/60 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-fg">
            자체 제작 CC0 웹툰 배경 ({STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.length}종) · V6 Cycles 멀티패스 ({STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.length}세트 · {STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.length * 4}패스)
          </h4>
          <p className="mt-0.5 text-xs text-fg-3">
            {bg3dPanelStatusText("studio.bg3dPanelStatus.bundled.cc0Summary", { count: STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS.length }, "CC0-1.0 권리 기록이 있는 환경 총 {count}종 · Blender Cycles Beauty/AO/Normal/Depth 2D 합성 플랜")}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={expanded}
          data-testid="bg3d-authored-cycles-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          className="min-h-11 min-w-11 shrink-0 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-45"
        >
          {expanded ? "패널 접기" : "CC0 배경·멀티패스 열기"}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line/70 pt-2.5">
          {/* Mode Tabs */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="CC0 배경 및 멀티패스 탭">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "authored-v1"}
              data-testid="bg3d-tab-authored-v1"
              onClick={() => setActiveTab("authored-v1")}
              className={cx(
                "rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors",
                activeTab === "authored-v1"
                  ? "border-accent/60 bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              자체 제작 CC0 웹툰 배경 ({STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.length}종)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "cycles-v6"}
              data-testid="bg3d-tab-cycles-v6"
              onClick={() => setActiveTab("cycles-v6")}
              className={cx(
                "rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors",
                activeTab === "cycles-v6"
                  ? "border-accent/60 bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              V6 Cycles 멀티패스 합성 가이드 ({STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.length}종 · {STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.length * 4} PNG)
            </button>
          </div>

          {activeTab === "authored-v1" ? (
            <div className="space-y-2" data-testid="bg3d-authored-v1-section">
              <div className="flex flex-wrap gap-1" role="group" aria-label="자체 제작 CC0 배경 테마 필터">
                <button
                  type="button"
                  aria-pressed={themeFilter === "all"}
                  data-testid="bg3d-authored-theme-all"
                  onClick={() => setThemeFilter("all")}
                  className={cx(
                    "rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
                    themeFilter === "all"
                      ? "border-accent/60 bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg",
                  )}
                >
                  전체 ({STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.length})
                </button>
                {AUTHORED_THEMES.map((themeId) => {
                  const count = STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.filter(
                    (asset) => asset.theme === themeId,
                  ).length;
                  return (
                    <button
                      key={themeId}
                      type="button"
                      aria-pressed={themeFilter === themeId}
                      data-testid={`bg3d-authored-theme-${themeId}`}
                      onClick={() => setThemeFilter(themeId)}
                      className={cx(
                        "rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
                        themeFilter === themeId
                          ? "border-accent/60 bg-accent-soft text-accent"
                          : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg",
                      )}
                    >
                      {THEME_LABELS_KO[themeId]} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                {visibleAuthoredAssets.map((asset) => {
                  const counterpart = resolveStudioBg3dCc0CounterpartEnvironment(asset.fileName);
                  return (
                    <article
                      key={asset.id}
                      data-testid={`bg3d-authored-card-${asset.id}`}
                      className="flex flex-col justify-between gap-1.5 rounded-lg border border-line bg-panel p-2"
                    >
                      <div className="flex items-start gap-2">
                        <img
                          src={asset.thumbnailUrl}
                          alt={asset.name}
                          loading="lazy"
                          className="h-12 w-16 shrink-0 rounded border border-line/60 bg-card object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-fg">{asset.name}</p>
                          <p className="line-clamp-2 text-xs leading-snug text-fg-3">
                            {asset.description}
                          </p>
                          <p className="mt-0.5 text-xs text-fg-3">
                            {counterpart?.provenance.license ?? asset.provenance.license} ·{" "}
                            {formatKilobytes(asset.byteSize)} · FOV {asset.camera.fovDegrees}°
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={disabled}
                        data-testid={`bg3d-authored-add-${asset.id}`}
                        onClick={() => handleAddEnvironment(asset.id)}
                        className="w-full rounded border border-accent/50 bg-accent-soft px-2 py-1 text-xs font-bold text-accent transition-colors hover:bg-accent/20 disabled:opacity-45"
                      >
                        배치 위치 고르기
                      </button>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="bg3d-cycles-v6-section">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="bg3d-cycles-v6-select"
                  className="text-xs font-semibold text-fg-2"
                >
                  V6 Cycles 멀티패스 대상 환경 ({STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.length}종)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedV6Asset ? (
                    <button
                      type="button"
                      disabled={disabled}
                      data-testid="bg3d-cycles-v6-add-scene"
                      onClick={() => handleAddEnvironment(selectedV6Asset.id)}
                      className="rounded border border-accent/50 bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent transition-colors hover:bg-accent/20 disabled:opacity-45"
                    >
                      {`${selectedV6Asset.name} 배치 위치 고르기`}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={disabled || !selectedV6Asset || !compositorPlan}
                    data-testid="bg3d-cycles-export-psd"
                    onClick={handleExportCyclesPsd}
                    className="rounded border border-line bg-panel px-2.5 py-1 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-45"
                  >
                    Cycles 4레이어 PSD 저장
                  </button>
                </div>
              </div>

              <select
                id="bg3d-cycles-v6-select"
                data-testid="bg3d-cycles-v6-select"
                value={selectedV6Asset?.id ?? ""}
                onChange={(event) => {
                  setSelectedV6Id(event.target.value);
                  setPsdReceiptText(null);
                }}
                className="w-full rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg"
              >
                {STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name} ({asset.fileName.replace(/\.glb$/u, "")})
                  </option>
                ))}
              </select>

              {psdReceiptText ? (
                <p
                  data-testid="bg3d-cycles-psd-receipt"
                  className="rounded border border-accent/40 bg-accent-soft/60 px-2.5 py-1 text-xs font-semibold text-accent"
                >
                  {psdReceiptText}
                </p>
              ) : null}

              {selectedCyclesPasses && compositorPlan && activeLayerDescriptor ? (
                <div className="space-y-2 rounded-lg border border-line bg-panel p-2.5 [word-break:keep-all]">
                  <details className="rounded border border-line/60 bg-card/50 px-2 py-1 text-xs text-fg-3">
                    <summary className="cursor-pointer font-medium hover:text-fg">
                      렌더 기술 규격 ({selectedCyclesPasses.resolution[0]}×{selectedCyclesPasses.resolution[1]} · {selectedCyclesPasses.samples}샘플)
                    </summary>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 border-t border-line/60 pt-1">
                      <span>
                        엔진: <strong className="text-fg">{selectedCyclesPasses.engine}</strong> ·{" "}
                        해상도: {selectedCyclesPasses.resolution[0]}×{selectedCyclesPasses.resolution[1]} ·{" "}
                        샘플: {selectedCyclesPasses.samples}spp
                      </span>
                      <span>
                        깊이 [{selectedCyclesPasses.depthRange[0]}m~{selectedCyclesPasses.depthRange[1]}m] ·{" "}
                        입체 방향 [{selectedCyclesPasses.normalRange[0]}~{selectedCyclesPasses.normalRange[1]}]
                      </span>
                    </div>
                  </details>

                  {/* Pass Selector Buttons */}
                  <div className="grid grid-cols-2 gap-1 sm:grid-cols-4" role="group" aria-label="Cycles 렌더 패스 전환">
                    {compositorPlan.map((layer) => (
                      <button
                        key={layer.pass}
                        type="button"
                        aria-pressed={activePass === layer.pass}
                        data-testid={`bg3d-cycles-pass-btn-${layer.pass}`}
                        onClick={() => setActivePass(layer.pass)}
                        className={cx(
                          "rounded border px-2 py-1 text-left text-xs transition-colors",
                          activePass === layer.pass
                            ? "border-accent/60 bg-accent-soft font-bold text-accent"
                            : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                        )}
                      >
                        <span className="block truncate">{PASS_LABELS_KO[layer.pass]}</span>
                        <span className="block text-xs text-fg-3">
                          투명도 {Math.round(layer.opacity * 100)}% ·{" "}
                          {layer.visible ? "표시" : "숨김"}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Active Pass Layer Mixer Controls */}
                  <div
                    data-testid="bg3d-cycles-active-layer-controls"
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line/60 bg-card px-2 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={activeLayerDescriptor.visible}
                      data-testid={`bg3d-cycles-toggle-visible-${activeLayerDescriptor.pass}`}
                      onClick={() =>
                        handleTogglePassVisible(
                          activeLayerDescriptor.pass,
                          activeLayerDescriptor.visible,
                        )
                      }
                      className={cx(
                        "rounded border px-2 py-0.5 font-semibold transition-colors",
                        activeLayerDescriptor.visible
                          ? "border-accent/50 bg-accent-soft text-accent"
                          : "border-line bg-panel text-fg-3",
                      )}
                    >
                      {activeLayerDescriptor.visible ? "레이어 표시 켜짐" : "레이어 표시 숨김"}
                    </button>
                    <label className="flex items-center gap-2 text-fg-2">
                      <span>불투명도 ({Math.round(activeLayerDescriptor.opacity * 100)}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={disabled}
                        aria-label={`${activeLayerDescriptor.label} 불투명도`}
                        data-testid={`bg3d-cycles-opacity-${activeLayerDescriptor.pass}`}
                        value={Math.round(activeLayerDescriptor.opacity * 100)}
                        onChange={(event) =>
                          handleChangePassOpacity(
                            activeLayerDescriptor.pass,
                            Number(event.target.value),
                          )
                        }
                        className="w-24 accent-accent"
                      />
                    </label>
                  </div>

                  {/* Active Pass Preview Image */}
                  <div
                    data-testid="bg3d-cycles-active-pass-preview"
                    className="overflow-hidden rounded border border-line/70 bg-card"
                  >
                    <img
                      src={activeLayerDescriptor.url}
                      alt={activeLayerDescriptor.label}
                      className="max-h-44 w-full object-contain"
                    />
                    <div className="flex items-center justify-between border-t border-line/60 px-2 py-1 text-xs text-fg-3">
                      <span className="font-semibold text-fg">{activeLayerDescriptor.label}</span>
                      <span>
                        블렌드: {activeLayerDescriptor.blendMode} · 기본 불투명도:{" "}
                        {Math.round(activeLayerDescriptor.opacity * 100)}% · 기본 표시:{" "}
                        {activeLayerDescriptor.visible ? "켜짐" : "보조 가이드"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
