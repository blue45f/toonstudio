/**
 * 3D 형태 편집·부품 조립 BOM · 4단계 3D 에셋 파이프라인 탭 섹션 UI.
 *
 * - P2-4: 창문·아치 뚫기와 모서리 다듬기(2단)를 독립·동시 합성하도록 수정.
 * - P2-15/17/18: forced-colors 체크/시스템색상 표시, role="status" 라이브 리전, WCAG 2.5.3 Label-in-Name 준수.
 */

import {
  AlertTriangle,
  Box,
  Check,
  CheckCircle2,
  Cpu,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import type { AspectRatioPresetId } from "./isotropic-npr-ink-contract";
import {
  DEFAULT_3D_PROVIDER_ADAPTERS,
  GLBFORGE_QUALITY_PROFILES,
  planAndEvaluate3dAssetPipeline,
  type Asset3dProviderId,
  type AssetKind,
  type GlbForgeProfileId,
} from "./multi-provider-3d-asset-pipeline";
import {
  CLEAN_HUMAN_KITBASH_CATALOG,
  buildKitbashRightsBomCertificate,
  evaluateParametricOperationGraph,
  validateManifoldMeshTopology,
  type KitbashBomEntryInput,
  type KitbashGenreId,
  type Parametric3dOperation,
} from "./parametric-3d-kitbash-editor";

export {
  PoseAndMultiCutTabSection,
  type PoseAndMultiCutTabSectionProps,
} from "./Studio3dPoseAndMultiCutSection";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent forced-colors:border-[Highlight] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:underline`;
const BTN_SOLID = `${BTN_BASE} border-accent bg-accent text-on-accent hover:opacity-95 forced-colors:border-[Highlight]`;

const GENRE_FILTERS: readonly { readonly id: KitbashGenreId; readonly labelKo: string }[] =
  Object.freeze([
    { id: "rofan-palace", labelKo: "로판 궁전" },
    { id: "modern-office", labelKo: "현대 오피스" },
    { id: "korean-school", labelKo: "한국 학교" },
    { id: "hunter-dungeon", labelKo: "헌터 던전" },
    { id: "korean-night-alley", labelKo: "한국 야간 골목" },
  ]);

export interface KitbashEditorTabSectionProps {
  readonly bomEntries: readonly KitbashBomEntryInput[];
  readonly onAddPart: (partId: string) => void;
  readonly onRemovePart: (partId: string) => void;
}

export function KitbashEditorTabSection(props: KitbashEditorTabSectionProps): ReactElement {
  const { bomEntries, onAddPart, onRemovePart } = props;
  const projectTitleId = useId();
  const arrayCountId = useId();

  const [genre, setGenre] = useState<KitbashGenreId>("rofan-palace");
  const [projectTitle, setProjectTitle] = useState<string>("에피소드 12 연회장 배경");
  const [enableBevel, setEnableBevel] = useState<boolean>(true);
  const [enableCutout, setEnableCutout] = useState<boolean>(true);
  const [enableMirror, setEnableMirror] = useState<boolean>(false);
  const [arrayCount, setArrayCount] = useState<number>(2);
  const [simulateOpenEdgeDefect, setSimulateOpenEdgeDefect] = useState<boolean>(false);

  const operations = useMemo<readonly Parametric3dOperation[]>(() => {
    const ops: Parametric3dOperation[] = [
      { kind: "sketch-extrude", labelKo: "평면 벽체 돌출", profile: "rect", widthM: 2.6, depthM: 0.36, heightM: 3.2 },
    ];
    // P2-4: 창문 뚫기와 모서리 다듬기를 독립적으로 동시에 합성
    if (enableBevel) {
      ops.push({ kind: "edge-bevel", labelKo: "모서리 2단 마이크로 베벨", segments: 2, bevelWidthM: 0.04 });
    }
    if (enableCutout) {
      ops.push({ kind: "boolean-difference", labelKo: "창문 개구부 뚫기", openingWidthM: 1.4, openingHeightM: 1.85, sillHeightM: 0.75 });
    }
    if (arrayCount > 1) {
      ops.push({ kind: "linear-array", labelKo: `모듈 ${arrayCount}열 선형 배열`, axis: "x", count: arrayCount, spacingM: 3.0 });
    }
    if (enableMirror) {
      ops.push({ kind: "mirror-symmetry", labelKo: "좌우 대칭 복제", axis: "y", offsetM: 2.2 });
    }
    ops.push({ kind: "floor-ground-z0", labelKo: "바닥 Z=0 접지 · 스케일 고정", freezeUnitScale: true });
    return ops;
  }, [enableBevel, enableCutout, enableMirror, arrayCount]);

  const evaluated = useMemo(() => evaluateParametricOperationGraph(operations), [operations]);
  const activeManifold = useMemo(() => {
    if (!simulateOpenEdgeDefect) return evaluated.manifold;
    return validateManifoldMeshTopology({
      ...evaluated.mesh,
      triangles: evaluated.mesh.triangles.slice(0, Math.max(1, evaluated.mesh.triangles.length - 1)),
    });
  }, [evaluated, simulateOpenEdgeDefect]);

  const genreParts = useMemo(
    () => CLEAN_HUMAN_KITBASH_CATALOG.filter((part) => part.genre === genre),
    [genre],
  );
  const bomCert = useMemo(
    () => buildKitbashRightsBomCertificate(bomEntries, projectTitle),
    [bomEntries, projectTitle],
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="kitbash-editor-section">
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Box className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">3D 형태 만들기 단계</h3>
          </div>
          <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="manifold-gate-badge"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums ${
              activeManifold.passed ? "border-good bg-good-soft text-good" : "border-bad bg-bad-soft text-bad"
            }`}
          >
            {activeManifold.passed ? (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {activeManifold.passed ? "빈틈없는 입체(0결함) 통과" : "결함 차단(Fail-Closed)"}
          </span>
        </header>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={enableCutout} onClick={() => setEnableCutout((v) => !v)} className={enableCutout ? BTN_ACTIVE : BTN_IDLE}>
            {enableCutout && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            창문·아치 뚫기 {enableCutout ? "켜짐" : "꺼짐"}
          </button>
          <button type="button" aria-pressed={enableBevel} onClick={() => setEnableBevel((v) => !v)} className={enableBevel ? BTN_ACTIVE : BTN_IDLE}>
            {enableBevel && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            모서리 다듬기(2단) {enableBevel ? "켜짐" : "꺼짐"}
          </button>
          <button type="button" aria-pressed={enableMirror} onClick={() => setEnableMirror((v) => !v)} className={enableMirror ? BTN_ACTIVE : BTN_IDLE}>
            {enableMirror && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            좌우 대칭 복제 {enableMirror ? "켜짐" : "꺼짐"}
          </button>
          <button type="button" aria-pressed={simulateOpenEdgeDefect} onClick={() => setSimulateOpenEdgeDefect((v) => !v)} className={simulateOpenEdgeDefect ? BTN_ACTIVE : BTN_IDLE}>
            {simulateOpenEdgeDefect && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            결함 차단 점검 {simulateOpenEdgeDefect ? "시뮬레이션" : "정상"}
          </button>
        </div>

        <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor={arrayCountId} className="font-semibold text-fg">선형 배열 수량(기둥·창문 모듈)</label>
            <span className="font-semibold tabular-nums text-accent">{arrayCount}열</span>
          </div>
          <input
            id={arrayCountId}
            type="range"
            min={1}
            max={6}
            step={1}
            value={arrayCount}
            onChange={(e) => setArrayCount(Number(e.target.value))}
            className={`h-6 w-full accent-accent ${FOCUS_RING}`}
          />
        </div>

        <dl className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-card p-3 text-xs sm:grid-cols-3">
          <div><dt className="text-fg-3" title="비다양체 모서리 · 보우타이 정점">열린 면 · 겹친 점</dt><dd className="font-bold tabular-nums text-fg">{activeManifold.nonManifoldEdgeCount} / {activeManifold.bowtieVertexCount}</dd></div>
          <div><dt className="text-fg-3" title="느슨한 정점 · 와이어 엣지">떨어진 점 · 빈 선</dt><dd className="font-bold tabular-nums text-fg">{activeManifold.looseVertexCount} / {activeManifold.wireEdgeCount}</dd></div>
          <div><dt className="text-fg-3" title="영면적 삼각형 · 뒤집힌 셸">찌그러진 면 · 뒤집힌 면</dt><dd className="font-bold tabular-nums text-fg">{activeManifold.zeroAreaTriangleCount} / {activeManifold.invertedShellCount}</dd></div>
          <div><dt className="text-fg-3">실측 치수(m)</dt><dd className="font-bold tabular-nums text-fg">{evaluated.dimensionsM[0]}×{evaluated.dimensionsM[1]}×{evaluated.dimensionsM[2]}</dd></div>
          <div><dt className="text-fg-3">면 수 · 꼭짓점</dt><dd className="font-bold tabular-nums text-fg" data-testid="manifold-tri-vert-count">{activeManifold.triangleCount} / {activeManifold.vertexCount}</dd></div>
          <div><dt className="text-fg-3">바닥 접지</dt><dd className="font-bold tabular-nums text-fg">{activeManifold.floorGroundedZ0 ? "바닥 0.000m" : `높이 ${activeManifold.minZ}m`}</dd></div>
        </dl>

        {activeManifold.violationsKo.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-xl border border-bad bg-bad-soft p-3 text-xs text-bad">
            {activeManifold.violationsKo.map((msg) => (
              <li key={msg} className="[word-break:keep-all]">• {msg}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-good" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">배경·소품 조립 & 저작권 출처 목록</h3>
          </div>
          <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
            {bomCert.certificateId}
          </span>
        </header>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="웹툰 장르별 부품 분류">
          {GENRE_FILTERS.map((item) => {
            const selected = genre === item.id;
            return (
              <button key={item.id} type="button" aria-pressed={selected} onClick={() => setGenre(item.id)} className={selected ? BTN_ACTIVE : BTN_IDLE}>
                {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                {item.labelKo}
              </button>
            );
          })}
        </div>

        <ul className="flex max-h-56 flex-col gap-2 overflow-y-auto overscroll-contain pr-1">
          {genreParts.map((part) => {
            const countInBom = bomEntries.find((e) => (e.partId ?? e.part?.id) === part.id)?.quantity ?? 0;
            const visibleBtnText = countInBom > 0 ? `${countInBom}개 추가` : "추가";
            return (
              <li key={part.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-fg [word-break:keep-all]">{part.nameKo}</span>
                    <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[11px] font-medium text-fg-2">
                      {part.provenance === "human-authored-parametric" ? "인간 제작" : part.provenance === "cc0-verified" ? "CC0 검증" : "AI 보조 리메쉬"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-fg-2 [word-break:keep-all]">
                    {part.summaryKo} · <span className="tabular-nums">{part.quadCount} 쿼드</span>
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {countInBom > 0 && (
                    <button type="button" aria-label={`${part.nameKo} 1개 제거`} onClick={() => onRemovePart(part.id)} className={BTN_IDLE}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`${part.nameKo} BOM ${visibleBtnText}`}
                    onClick={() => onAddPart(part.id)}
                    className={BTN_SOLID}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">{visibleBtnText}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={projectTitleId} className="font-semibold text-fg-2">장면 이름</label>
            <input
              id={projectTitleId}
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              className={`min-h-11 w-48 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg ${FOCUS_RING}`}
            />
          </div>
          <p
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="font-medium text-fg [word-break:keep-all]"
            data-testid="bom-certificate-summary"
          >
            {bomCert.summaryKo}
          </p>
          <div className="flex flex-wrap gap-2 text-[11px] tabular-nums text-fg-2">
            <span>총 삼각형 {bomCert.totalTriangles.toLocaleString("ko-KR")}</span>
            <span>· 인간/CC0 {Math.round(bomCert.humanCleanRatio * 100)}%</span>
            <span>· {bomCert.integrityDigest.slice(0, 23)}…</span>
          </div>
        </div>
      </section>
    </div>
  );
}

const PROFILE_LABELS_KO: Readonly<Record<GlbForgeProfileId, string>> = Object.freeze({
  "mobile-hero": "모바일 웹툰",
  "desktop-hero": "데스크톱 고화질",
  "product-configurator": "소품 클로즈업",
});

export interface AssetPipelineTabSectionProps {
  readonly aspectPresetId: AspectRatioPresetId;
  readonly targetInkPx: number;
}

export function AssetPipelineTabSection(props: AssetPipelineTabSectionProps): ReactElement {
  const { aspectPresetId, targetInkPx } = props;
  const budgetId = useId();
  const quadId = useId();

  const [assetKind, setAssetKind] = useState<AssetKind>("character");
  const [selectionMode, setSelectionMode] = useState<"auto" | Asset3dProviderId>("auto");
  const [maxCreditBudget, setMaxCreditBudget] = useState<number>(30);
  const [cloudCreditsAvailable, setCloudCreditsAvailable] = useState<boolean>(true);
  const [targetQuadCount, setTargetQuadCount] = useState<number>(8500);
  const [glbProfileId, setGlbProfileId] = useState<GlbForgeProfileId>("mobile-hero");
  const [heavyAssetSimulation, setHeavyAssetSimulation] = useState<boolean>(false);

  const adapters = useMemo(
    () =>
      DEFAULT_3D_PROVIDER_ADAPTERS.map((adapter) =>
        adapter.localZeroCost
          ? adapter
          : { ...adapter, availableCredits: cloudCreditsAvailable ? adapter.availableCredits : 0 },
      ),
    [cloudCreditsAvailable],
  );

  const plan = useMemo(
    () =>
      planAndEvaluate3dAssetPipeline({
        sceneId: "studio-ep12-hall",
        assetKind,
        selectionMode,
        maxCreditBudget,
        allowLocalParametricFallback: selectionMode === "auto",
        requireAutoRig: false,
        requirePartSegmentation: assetKind === "background-prop",
        targetQuadCount,
        glbForgeProfileId: glbProfileId,
        assetMetrics: heavyAssetSimulation
          ? { triangleCount: 245_000, drawCalls: 9, fileSizeMb: 14.5, maxTextureResPx: 4096, materialSlots: 7, nonManifoldEdges: 0 }
          : { triangleCount: 68_400, drawCalls: 3, fileSizeMb: 4.2, maxTextureResPx: 1024, materialSlots: 3, nonManifoldEdges: 0 },
        cutCount: 12,
        aspectPresetId,
        targetInkPx,
        adapters,
      }),
    [assetKind, selectionMode, maxCreditBudget, targetQuadCount, glbProfileId, heavyAssetSimulation, aspectPresetId, targetInkPx, adapters],
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="asset-pipeline-section">
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              1~2단계: AI 3D 생성 · 면 정리 · 부품 나누기
            </h3>
          </div>
          <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="pipeline-stage1-status"
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              plan.stage1.status === "fail-closed"
                ? "border-bad bg-bad-soft text-bad"
                : plan.stage1.status === "fallback-local"
                  ? "border-warn bg-warning-soft text-warn"
                  : "border-good bg-good-soft text-good"
            }`}
          >
            {plan.stage1.status === "selected" ? "어댑터 선택 완료" : plan.stage1.status === "fallback-local" ? "로컬 0원 대체" : "크레딧 부족 차단"}
          </span>
        </header>

        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={assetKind === "character"} onClick={() => setAssetKind("character")} className={assetKind === "character" ? BTN_ACTIVE : BTN_IDLE}>
            {assetKind === "character" && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            3D 캐릭터 스튜디오
          </button>
          <button type="button" aria-pressed={assetKind === "background-prop"} onClick={() => setAssetKind("background-prop")} className={assetKind === "background-prop" ? BTN_ACTIVE : BTN_IDLE}>
            {assetKind === "background-prop" && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            3D 배경·소품 제작실
          </button>
          <button type="button" aria-pressed={!cloudCreditsAvailable} onClick={() => setCloudCreditsAvailable((v) => !v)} className={!cloudCreditsAvailable ? BTN_ACTIVE : BTN_IDLE}>
            {!cloudCreditsAvailable && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            클라우드 크레딧 {cloudCreditsAvailable ? "정상" : "0원 시뮬레이션"}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="3D 생성 공급자 선택">
          <button type="button" aria-pressed={selectionMode === "auto"} onClick={() => setSelectionMode("auto")} className={selectionMode === "auto" ? BTN_ACTIVE : BTN_IDLE}>
            {selectionMode === "auto" && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            자동 최적화
          </button>
          {DEFAULT_3D_PROVIDER_ADAPTERS.map((adapter) => {
            const active = selectionMode === adapter.providerId;
            return (
              <button key={adapter.providerId} type="button" aria-pressed={active} onClick={() => setSelectionMode(adapter.providerId)} className={active ? BTN_ACTIVE : BTN_IDLE}>
                {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                {adapter.displayNameKo}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 rounded-xl border border-line bg-card p-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <label htmlFor={budgetId} className="font-semibold text-fg">크레딧 예산 상한</label>
              <span className="font-semibold tabular-nums text-accent">{maxCreditBudget} cr</span>
            </div>
            <input id={budgetId} type="range" min={0} max={60} step={5} value={maxCreditBudget} onChange={(e) => setMaxCreditBudget(Number(e.target.value))} className={`h-6 w-full accent-accent ${FOCUS_RING}`} />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <label htmlFor={quadId} className="font-semibold text-fg">쿼드 정리 목표</label>
              <span className="font-semibold tabular-nums text-accent">{plan.stage2.targetQuadCount.toLocaleString("ko-KR")} quads</span>
            </div>
            <input id={quadId} type="range" min={500} max={25000} step={500} value={targetQuadCount} onChange={(e) => setTargetQuadCount(Number(e.target.value))} className={`h-6 w-full accent-accent ${FOCUS_RING}`} />
          </div>
        </div>

        <div className="rounded-xl border border-line bg-card p-3 text-xs">
          <p className="font-semibold text-fg [word-break:keep-all]">{plan.stage1.selectedDisplayNameKo}</p>
          <p className="mt-1 text-fg-2 [word-break:keep-all]">{plan.stage1.reasonKo}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {plan.stage2.partSegments.map((seg) => (
              <span key={seg.partId} className="rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-fg-2 tabular-nums">
                #{seg.objectIdMaskIndex} {seg.labelKo}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">3단계: 3D 용량·성능 점검</h3>
          </div>
          <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="glbforge-status-badge"
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              plan.stage3.passed ? "border-good bg-good-soft text-good" : "border-warn bg-warning-soft text-warn"
            }`}
          >
            {plan.stage3.passed ? "예산 통과" : `처방 ${plan.stage3.prescriptions.length}건 필요`}
          </span>
        </header>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="3D 용량·성능 기준">
          {(Object.keys(GLBFORGE_QUALITY_PROFILES) as GlbForgeProfileId[]).map((pid) => {
            const selected = glbProfileId === pid;
            return (
              <button
                key={pid}
                type="button"
                aria-pressed={selected}
                title={pid}
                data-profile-id={pid}
                onClick={() => setGlbProfileId(pid)}
                className={selected ? BTN_ACTIVE : BTN_IDLE}
              >
                {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                {PROFILE_LABELS_KO[pid]}
              </button>
            );
          })}
          <button type="button" aria-pressed={heavyAssetSimulation} onClick={() => setHeavyAssetSimulation((v) => !v)} className={heavyAssetSimulation ? BTN_ACTIVE : BTN_IDLE}>
            {heavyAssetSimulation && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            {heavyAssetSimulation ? "고용량 초과 시뮬레이션 중" : "고용량 초과 점검"}
          </button>
        </div>

        <dl className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-card p-3 text-xs tabular-nums">
          <div><dt className="text-fg-3">삼각형 점유율</dt><dd className="text-sm font-bold text-fg">{plan.stage3.triangleUtilizationPct}%</dd></div>
          <div><dt className="text-fg-3">드로우콜 점유율</dt><dd className="text-sm font-bold text-fg">{plan.stage3.drawCallUtilizationPct}%</dd></div>
          <div><dt className="text-fg-3">파일 용량 점유율</dt><dd className="text-sm font-bold text-fg">{plan.stage3.fileSizeUtilizationPct}%</dd></div>
        </dl>

        <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">{plan.stage3.summaryKo}</p>

        {plan.stage3.prescriptions.length > 0 && (
          <ul className="flex flex-col gap-1.5 rounded-xl border border-warn bg-warning-soft p-3 text-xs text-fg">
            {plan.stage3.prescriptions.map((rx) => (
              <li key={rx.kind} className="[word-break:keep-all]">
                <strong className="font-semibold text-warn">{rx.titleKo}:</strong> {rx.detailKo}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
