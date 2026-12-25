import { Camera, ChevronDown, ChevronUp, FileDown, Film, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { useT } from "@/shared/lib/i18n";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import "../studio-bg3d-panel-status-i18n";

import {
  asSceneLinkedStoryboardCut,
  reissueSceneLinkedCut,
  storyboardSceneMetaBadgeKo,
  type SceneLinkedStoryboardCut,
} from "./studio-bg3d-storyboard-cut-link";
import {
  StudioBg3dCutScopeBanner,
  applyBg3dMultiCutResolution,
  evaluateBg3dCutScope,
  extractCutLinksFromStoryboardCuts,
  planBg3dTextureBatchDownsample,
  type Bg3dEditActionKind,
  type Bg3dMultiCutResolutionMode,
  type Bg3dMultiCutResolutionResult,
  type Bg3dTextureDeviceProfileId,
  type Bg3dTextureSourceMetadata,
} from "./cut-scope";
import { Studio3DContinuityChecker } from "../scene-3d/studio-3d-continuity-checker";
import {
  CUT_ASPECT_RATIO_UI,
  Studio3DStoryboardCutStrip,
  getCutAspectRatioUi,
  type CutAspectRatio,
  type PsdMultiPassExportManifest,
  type StoryboardCut,
} from "../scene-3d/studio-3d-storyboard-cut-strip";

const CUT_ASPECT_IDS = Object.keys(CUT_ASPECT_RATIO_UI) as CutAspectRatio[];

const DEFAULT_CUT_CAMERA = Object.freeze({
  position: [0, 1.6, 6] as const,
  target: [0, 1.4, 0] as const,
  fovDegrees: 45,
  rollDegrees: 0,
});

export interface StudioBg3dCutStripPanelProps {
  readonly cuts: readonly StoryboardCut[];
  /** 웹툰 표준 문서 너비(px). 기본 800. */
  readonly documentWidth?: number;
  readonly disabled?: boolean;
  readonly onAddCut: (cut: StoryboardCut) => void;
  readonly onRemoveCut: (cutId: string) => void;
  readonly onMoveCut: (cutId: string, direction: "up" | "down") => void;
  readonly onUpdateCutAspect: (cutId: string, aspectRatio: CutAspectRatio) => void;
  /**
   * PSD 명세 내보내기. 제공되지 않으면 패널이 JSON 파일로 직접 다운로드합니다.
   */
  readonly onExportPsdManifest?: (manifest: PsdMultiPassExportManifest) => void;
  /**
   * 현재 3D 씬 구도를 동결한 컷 템플릿(`createStoryboardCutFromSceneCapture` 산출).
   * 이 prop 자체를 주지 않으면 씬 배치 구간을 그리지 않는다. null이면 씬이 아직
   * 없어 배치를 잠그고 안내만 보인다. 배치 클릭 시 새 ID·번호로 재발급해
   * 기존 `onAddCut`으로 흘리므로 컷 소유 구조는 그대로다.
   */
  readonly sceneCutTemplate?: SceneLinkedStoryboardCut | null;
  /**
   * 씬 연결 컷의 "씬으로 복귀" 진입점. 호스트가 컷의 sceneMeta로 복원 패치를
   * 만들어 씬 문서를 되돌리고 3D 편집 화면을 연다. 없으면 배지만 보이고
   * 죽은 버튼은 만들지 않는다.
   */
  readonly onReturnToScene?: (cut: SceneLinkedStoryboardCut) => void;
  /** 현재 활성 편집 대상 컷 ID (생략 시 첫 컷 기준으로 적용 범위를 표시). */
  readonly activeCutId?: string;
  /** 현재 3D 배경 편집 액션 종류 (기본 `"camera-orbit"` = 현재 컷 카메라만). */
  readonly activeEditAction?: Bg3dEditActionKind;
  /** 다중 컷 공유 배경 변경 대상 표시명 (예: "카페 테이블"). */
  readonly pendingEditTargetLabelKo?: string;
  /** 다중 컷 1줄 확인 바에서 분리 적용 또는 전체 반영 선택 시 호출. */
  readonly onResolveSharedBackgroundEdit?: (result: Bg3dMultiCutResolutionResult) => void;
  /** 다중 컷 1줄 확인 바 취소 콜백. */
  readonly onCancelSharedBackgroundEdit?: () => void;
  /** 선택적 외부 SKP/GLB 텍스처 목록 (기기 VRAM 프로필 기준 로컬 최적화 요약 산출용). */
  readonly externalTextureSources?: readonly Bg3dTextureSourceMetadata[];
  /** 외부 텍스처 다운샘플링에 적용할 기기 프로필 (기본 `"desktop"`). */
  readonly textureDeviceProfile?: Bg3dTextureDeviceProfileId;
}

function makeCutId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `cut-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

function downloadManifestJson(manifest: PsdMultiPassExportManifest): void {
  const blob = new Blob([JSON.stringify(manifest, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "webtoon-cut-strip-manifest.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * 컷 스트립 — 세로 스크롤 웹툰 원고의 컷 순서·화면비를 잡는 패널.
 * 컷 데이터 자체는 외부(SceneDocument 등 권위 소스)가 소유하고,
 * 이 패널은 추가/삭제/순서 변경/화면비 변경과 PSD 명세 계산을 담당합니다.
 */
export function StudioBg3dCutStripPanel({
  cuts,
  documentWidth = 800,
  disabled = false,
  onAddCut,
  onRemoveCut,
  onMoveCut,
  onUpdateCutAspect,
  onExportPsdManifest,
  sceneCutTemplate,
  onReturnToScene,
  activeCutId,
  activeEditAction = "camera-orbit",
  pendingEditTargetLabelKo,
  onResolveSharedBackgroundEdit,
  onCancelSharedBackgroundEdit,
  externalTextureSources,
  textureDeviceProfile = "desktop",
}: StudioBg3dCutStripPanelProps) {
  const t = useT();
  const [newCutAspect, setNewCutAspect] = useState<CutAspectRatio>("9:16-vertical-climax");
  const [notice, setNotice] = useState<string | null>(null);

  const strip = useMemo(() => {
    const engine = new Studio3DStoryboardCutStrip(cuts);
    engine.setDocumentWidth(documentWidth);
    return engine;
  }, [cuts, documentWidth]);

  const dimensionsByCutId = useMemo(() => {
    const map = new Map<string, { readonly width: number; readonly height: number }>();
    for (const cut of cuts) {
      map.set(cut.id, strip.evaluateCutPixelDimensions(cut.aspectRatio));
    }
    return map;
  }, [cuts, strip]);

  const continuityReport = useMemo(() => {
    const checker = new Studio3DContinuityChecker();
    for (const cut of cuts) {
      const linked = asSceneLinkedStoryboardCut(cut);
      checker.registerSnapshot({
        shotId: cut.id,
        shotName: cut.title,
        properties: [
          {
            nodeId: "camera",
            nodeName: "카메라",
            category: "lighting",
            key: "fovDeg",
            value: cut.cameraFovDeg,
          },
          {
            nodeId: "cast",
            nodeName: "등장 캐릭터",
            category: "costume",
            key: "characterIds",
            value: [...cut.characterIds],
          },
          ...(linked
            ? [
                {
                  nodeId: "scene-lighting",
                  nodeName: "조명 환경색",
                  category: "lighting" as const,
                  key: "ambientColor",
                  value: linked.sceneMeta.lighting.ambientColor,
                },
              ]
            : []),
        ],
      });
    }
    return checker.generateReport(cuts.map((c) => c.id));
  }, [cuts]);

  const totalHeight = strip.evaluateTotalStripHeight();

  const cutLinks = useMemo(
    () => extractCutLinksFromStoryboardCuts(cuts, sceneCutTemplate?.sceneMeta.sceneId),
    [cuts, sceneCutTemplate],
  );

  const scopeDecision = useMemo(() => {
    const activeCut =
      (activeCutId ? cuts.find((cut) => cut.id === activeCutId) : undefined) ?? cuts[0];
    if (!activeCut) return null;
    const activeLinked = asSceneLinkedStoryboardCut(activeCut);
    const backgroundSceneId =
      activeLinked?.sceneMeta.sceneId ??
      sceneCutTemplate?.sceneMeta.sceneId ??
      `isolated-cut:${activeCut.id}`;
    return evaluateBg3dCutScope({
      actionKind: activeEditAction,
      activeCutId: activeCut.id,
      activeCutNumber: activeCut.cutNumber,
      backgroundSceneId,
      linkedCuts: cutLinks,
      targetLabelKo: pendingEditTargetLabelKo,
    });
  }, [activeCutId, activeEditAction, cutLinks, cuts, pendingEditTargetLabelKo, sceneCutTemplate]);

  const textureBatchPlan = useMemo(() => {
    if (!externalTextureSources || externalTextureSources.length === 0) return null;
    return planBg3dTextureBatchDownsample(externalTextureSources, textureDeviceProfile);
  }, [externalTextureSources, textureDeviceProfile]);

  const handleResolveSharedEdit = (resolution: Bg3dMultiCutResolutionMode) => {
    if (!scopeDecision) return;
    const result = applyBg3dMultiCutResolution({
      decision: scopeDecision,
      resolution,
      linkedCuts: cutLinks,
    });
    onResolveSharedBackgroundEdit?.(result);
  };

  const handleAddCut = () => {
    onAddCut({
      id: makeCutId(),
      cutNumber: cuts.length + 1,
      title: `컷 ${cuts.length + 1}`,
      aspectRatio: newCutAspect,
      cameraPosition: [...DEFAULT_CUT_CAMERA.position],
      cameraTarget: [...DEFAULT_CUT_CAMERA.target],
      cameraFovDeg: DEFAULT_CUT_CAMERA.fovDegrees,
      cameraRollDeg: DEFAULT_CUT_CAMERA.rollDegrees,
      characterIds: [],
    });
    setNotice(null);
  };

  const handlePlaceSceneCut = () => {
    if (!sceneCutTemplate) return;
    onAddCut(
      reissueSceneLinkedCut(sceneCutTemplate, {
        id: makeCutId(),
        cutNumber: cuts.length + 1,
      }),
    );
    setNotice(
      resolveJosa`3D 씬을 컷 ${cuts.length + 1}(으)로 배치했어요. 카메라, 포즈, 조명이 함께 저장돼 나중에 씬으로 돌아갈 수 있어요.`,
    );
  };

  const handleExportManifest = () => {
    const manifest = strip.generatePsdExportManifest();
    if (onExportPsdManifest) {
      onExportPsdManifest(manifest);
    } else {
      downloadManifestJson(manifest);
    }
    setNotice(
      `PSD 명세를 준비했어요: ${manifest.cuts.length}컷, ${manifest.documentWidth}×${manifest.documentHeight}px`,
    );
  };

  return (
    <div
      className="flex flex-col gap-3 p-3 text-xs text-fg [word-break:keep-all]"
      data-testid="bg3d-cut-strip-panel"
      aria-labelledby="bg3d-cut-strip-title"
    >
      <div className="flex items-start gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-panel text-accent">
          <Film size={15} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="bg3d-cut-strip-title" className="text-xs font-bold text-fg">
            컷 스트립
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            세로 스크롤 웹툰 원고의 컷 순서와 화면비를 잡아요. 컷을 추가하고
            순서를 맞춘 뒤, PSD 명세로 내보내면 합성·마감 작업에 바로 쓸 수
            있어요.
          </p>
        </div>
      </div>

      {scopeDecision ? (
        <StudioBg3dCutScopeBanner
          decision={scopeDecision}
          disabled={disabled}
          onResolve={onResolveSharedBackgroundEdit ? handleResolveSharedEdit : undefined}
          onCancel={onCancelSharedBackgroundEdit}
          textureBatchPlan={textureBatchPlan}
        />
      ) : null}

      {notice ? (
        <p className="rounded-lg border border-good/40 bg-good/10 px-2.5 py-1.5 text-xs text-good" role="status">
          {notice}
        </p>
      ) : null}

      {sceneCutTemplate !== undefined ? (
        <div className="rounded-lg border border-accent/40 bg-accent/10 p-2.5">
          <button
            type="button"
            disabled={disabled || !sceneCutTemplate}
            onClick={handlePlaceSceneCut}
            data-testid="bg3d-place-scene-as-cut"
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-bold text-on-accent shadow-sm transition-[background-color,border-color,color,transform,opacity] hover:bg-accent/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 motion-reduce:transition-none"
          >
            <Camera className="size-3.5" aria-hidden />
            현재 3D 씬을 컷으로 배치
          </button>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
            {sceneCutTemplate
              ? `${storyboardSceneMetaBadgeKo(sceneCutTemplate.sceneMeta)}. 지금 구도 그대로 컷이 돼요.`
              : "3D 씬에서 구도를 잡으면 현재 화면을 바로 컷으로 배치할 수 있어요."}
          </p>
        </div>
      ) : null}

      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1 text-xs font-semibold text-fg-3">
          새 컷 화면비
          <select
            value={newCutAspect}
            disabled={disabled}
            onChange={(event) => setNewCutAspect(event.target.value as CutAspectRatio)}
            title={getCutAspectRatioUi(newCutAspect)?.tooltipKo ?? ""}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-raised px-2.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {CUT_ASPECT_IDS.map((aspectId) => {
              const ui = getCutAspectRatioUi(aspectId)!;
              return (
                <option key={aspectId} value={aspectId} title={ui.tooltipKo}>
                  {ui.labelKo}
                </option>
              );
            })}
          </select>
        </label>
        <button
          type="button"
          disabled={disabled}
          onClick={handleAddCut}
          className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg bg-accent/15 px-3 py-1.5 text-xs font-bold text-accent transition-[background-color,border-color,color,transform,opacity] hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 motion-reduce:transition-none"
        >
          <Plus className="size-3.5" aria-hidden />
          컷 추가
        </button>
      </div>
      <p className="text-xs text-fg-3">
        {getCutAspectRatioUi(newCutAspect)?.descriptionKo}
      </p>

      {cuts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs leading-relaxed text-fg-3">
          {t("studio.bg3dPanelStatus.cutStrip.empty", "아직 컷이 없어요. 화면비를 고르고 “컷 추가”를 눌러 첫 컷을 만들어 보세요.")}
        </p>
      ) : (
        <ol className="flex flex-col gap-1.5" aria-label="컷 순서">
          {cuts.map((cut, index) => {
            const ui = getCutAspectRatioUi(cut.aspectRatio);
            const dims = dimensionsByCutId.get(cut.id);
            const linkedCut = asSceneLinkedStoryboardCut(cut);
            return (
              <li
                key={cut.id}
                className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="grid size-6 shrink-0 place-items-center rounded bg-raised text-xs font-bold tabular-nums text-fg-2">
                    {cut.cutNumber}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-fg">
                      {cut.title}
                    </p>
                    <p className="truncate text-xs tabular-nums text-fg-3">
                      {ui?.labelKo}
                      {dims ? ` · ${dims.width}×${dims.height}px` : ""}
                    </p>
                    {linkedCut ? (
                      <p className="truncate text-xs font-semibold tabular-nums text-accent">
                        {storyboardSceneMetaBadgeKo(linkedCut.sceneMeta)}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="sr-only" htmlFor={`cut-aspect-${cut.id}`}>
                    {cut.title} 화면비
                  </label>
                  <select
                    id={`cut-aspect-${cut.id}`}
                    value={cut.aspectRatio}
                    disabled={disabled}
                    onChange={(event) =>
                      onUpdateCutAspect(cut.id, event.target.value as CutAspectRatio)
                    }
                    title={ui?.tooltipKo ?? ""}
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-raised px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {CUT_ASPECT_IDS.map((aspectId) => (
                      <option key={aspectId} value={aspectId}>
                        {getCutAspectRatioUi(aspectId)?.labelKo}
                      </option>
                    ))}
                  </select>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={disabled || index === 0}
                      onClick={() => onMoveCut(cut.id, "up")}
                      aria-label={`${cut.title} 위로 이동`}
                      className="grid size-11 place-items-center rounded-lg border border-line bg-raised text-fg-2 transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 motion-reduce:transition-none"
                    >
                      <ChevronUp size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      disabled={disabled || index === cuts.length - 1}
                      onClick={() => onMoveCut(cut.id, "down")}
                      aria-label={`${cut.title} 아래로 이동`}
                      className="grid size-11 place-items-center rounded-lg border border-line bg-raised text-fg-2 transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 motion-reduce:transition-none"
                    >
                      <ChevronDown size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onRemoveCut(cut.id)}
                      aria-label={`${cut.title} 삭제`}
                      className="grid size-11 place-items-center rounded-lg border border-line bg-raised text-fg-2 transition-colors hover:text-bad focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 motion-reduce:transition-none"
                    >
                      <Trash2 size={15} aria-hidden />
                    </button>
                    {linkedCut && onReturnToScene ? (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onReturnToScene(linkedCut)}
                        aria-label={`${cut.title} 3D 씬으로 복귀`}
                        title="저장된 카메라, 포즈, 조명으로 3D 씬을 다시 열어요"
                        className="grid size-11 place-items-center rounded-lg border border-accent/50 bg-accent/15 text-accent transition-colors hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 motion-reduce:transition-none"
                      >
                        <RotateCcw size={15} aria-hidden />
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <dl className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-card p-2.5 text-xs">
        <div>
          <dt className="text-fg-3">전체 컷 수</dt>
          <dd className="numeral mt-0.5 text-xs font-bold tabular-nums text-fg">
            {cuts.length}컷
          </dd>
        </div>
        <div>
          <dt className="text-fg-3">스트립 예상 높이</dt>
          <dd className="numeral mt-0.5 text-xs font-bold tabular-nums text-fg">
            {documentWidth} × {totalHeight}px
          </dd>
        </div>
      </dl>

      {cuts.length >= 2 ? (
        <div
          data-testid="bg3d-cut-strip-continuity"
          className="rounded-lg border border-line bg-card/60 px-2.5 py-1.5 text-xs tabular-nums text-fg-3"
        >
          연속 컷 일관성 점검 ({continuityReport.totalShots}컷):{" "}
          {continuityReport.totalIssues === 0 ? (
            <strong className="text-good">연속성 이상 없음</strong>
          ) : (
            <strong className="text-warn">
              불일치 {continuityReport.totalIssues}건 (경고 {continuityReport.warnings} / 정보{" "}
              {continuityReport.infos})
            </strong>
          )}
        </div>
      ) : null}

      <button
        type="button"
        disabled={disabled || cuts.length === 0}
        onClick={handleExportManifest}
        title="컷 구성·픽셀 치수·PSD 레이어 채널 명세를 JSON으로 내보내요"
        className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-bold text-on-accent shadow-sm transition-[background-color,border-color,color,transform,opacity] hover:bg-accent/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 motion-reduce:transition-none"
      >
        <FileDown className="size-3.5" aria-hidden />
        PSD 명세 내보내기
      </button>
    </div>
  );
}
