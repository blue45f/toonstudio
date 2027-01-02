import { useMemo, useState } from "react";

import type { El } from "../studio-element-model";
import {
  flatten3dRenderTo2dLayers,
  type CutFlattenSubjectKind,
} from "./cut-3d-to-2d-flattener";
import {
  buildCharacterAgingTimelineStrip,
  CUT_AGE_STAGE_LABELS,
  generateCharacterAgeStageLayers,
  type CutAgeStageId,
} from "./cut-character-aging-engine";
import {
  applyArtStyleTransferToLayers,
  applyEraTransferToLayers,
  CUT_ART_STYLE_LABELS,
  CUT_ERA_PRESETS,
  type CutArtStyleId,
  type CutEraId,
} from "./cut-era-style-transfer-engine";
import { compositeLayersToDataUrl, triggerBinaryDownload } from "./cut-production-browser-io";
import { encodeRgbaToPngDataUrl, planCutProductionKonvaCommit } from "./cut-production-psd-and-canvas-plan";
import {
  CUT_DAY_PHASE_LABELS,
  CUT_SEASON_LABELS,
  generateSeasonEnvironmentLayers,
  type CutDayPhaseId,
  type CutSeasonId,
} from "./cut-season-environment-engine";
import { extractSerialWorldviewWiki } from "./serial-worldview-wiki-engine";

import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";
import type { StudioCutProductionModel, useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

export const WORLDVIEW_RIGHTS_BADGE_LABELS: Readonly<Record<StudioLift3dLibraryRights, string>> = Object.freeze({
  owned: "직접 제작",
  "public-domain": "퍼블릭 도메인",
  unknown: "미확인 — 상업 내보내기 전 확인 필요",
});

export function formatWorldviewRightsNotice(status: StudioLift3dLibraryRights): string {
  const label = WORLDVIEW_RIGHTS_BADGE_LABELS[status];
  return status === "unknown" ? `권리 경고: ${label}` : `권리 상태: ${label}`;
}

let worldviewStampSeq = 0;
const nextWorldviewStamp = (): string => {
  worldviewStampSeq += 1;
  return `${Date.now().toString(36)}-${worldviewStampSeq.toString(36)}`;
};

export function useStudioCutWorldviewActions(
  model: StudioCutProductionModel,
  pipe: ReturnType<typeof useStudioCutProductionPipeline>,
) {
  const [ageStage, setAgeStage] = useState<CutAgeStageId>("young-adult");
  const [agingStripUrl, setAgingStripUrl] = useState<string | null>(null);
  const [season, setSeason] = useState<CutSeasonId>("spring-blossom");
  const [dayPhase, setDayPhase] = useState<CutDayPhaseId>("dusk");
  const [eraId, setEraId] = useState<CutEraId>("joseon");
  const [artStyleId, setArtStyleId] = useState<CutArtStyleId>("ink-wash");
  const [styleStrength, setStyleStrength] = useState(0.85);
  const [flattenKind, setFlattenKind] = useState<CutFlattenSubjectKind>("character");
  const [flattenBands, setFlattenBands] = useState<3 | 4 | 5>(4);
  const [flattenedPreviewUrl, setFlattenedPreviewUrl] = useState<string | null>(null);
  const [flattenedLayers, setFlattenedLayers] = useState<ReturnType<typeof flatten3dRenderTo2dLayers> | null>(null);
  const [wikiTitle, setWikiTitle] = useState("연재 작품 설정 위키");
  const [extraScriptText, setExtraScriptText] = useState("");

  const wikiReport = useMemo(
    () => extractSerialWorldviewWiki({ titleKo: wikiTitle, elements: model.elements, extraScriptText }),
    [extraScriptText, model.elements, wikiTitle],
  );

  const guardCommit = (nextElements: readonly El[], okMessage: string): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 반영을 중단했어요."); return false; }
    pipe.setErrorMessage(null);
    model.commit([...nextElements]);
    pipe.setStatusMessage(okMessage);
    return true;
  };

  const guardOutputMutation = (): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 컷 레이어를 바꿀 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 작업을 중단했어요."); return false; }
    pipe.setErrorMessage(null);
    return true;
  };

  const commitLayersToCut = (layers: Parameters<typeof planCutProductionKonvaCommit>[0]["layers"], prefix: string, okMessage: string): boolean => {
    const plan = planCutProductionKonvaCommit({
      existingElements: model.elements,
      layers,
      canvasWidth: pipe.cutContext.width,
      canvasHeight: pipe.cutContext.height,
      x: pipe.cutContext.originX,
      y: pipe.cutContext.originY,
      idPrefix: `${prefix}-${nextWorldviewStamp()}`,
      ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}),
    });
    return guardCommit(plan.elements, okMessage);
  };

  const resolveWorkRasterSize = (maxSide = 320): { readonly width: number; readonly height: number } => {
    const w = Math.max(32, pipe.cutContext.width);
    const h = Math.max(32, pipe.cutContext.height);
    const scale = Math.min(1, maxSide / Math.max(w, h));
    return { width: Math.max(32, Math.round(w * scale)), height: Math.max(32, Math.round(h * scale)) };
  };

  const insertAgeStageLayers = () => {
    if (!guardOutputMutation()) return;
    const size = resolveWorkRasterSize();
    const res = generateCharacterAgeStageLayers({
      width: size.width,
      height: size.height,
      ageStage,
      ...(pipe.lockedDna?.paletteHexes[0] ? { palette: { primaryOutfit: pipe.lockedDna.paletteHexes[0] } } : {}),
    });
    commitLayersToCut([res.baseColorLayer, res.lineartLayer], "age-stage", `'${CUT_AGE_STAGE_LABELS[ageStage]}' 성장 단계 밑색·선화 레이어를 삽입했어요.`);
  };

  const generateAgingStripPreview = () => {
    const strip = buildCharacterAgingTimelineStrip({
      cellWidth: 64,
      cellHeight: 96,
      ...(pipe.lockedDna?.paletteHexes[0] ? { palette: { primaryOutfit: pipe.lockedDna.paletteHexes[0] } } : {}),
    });
    setAgingStripUrl(encodeRgbaToPngDataUrl(strip.rgba));
    pipe.setStatusMessage("유년기부터 노년까지 5단계 성장 스트립 미리보기를 만들었어요.");
  };

  const insertSeasonEnvironmentLayers = () => {
    if (!guardOutputMutation()) return;
    const size = resolveWorkRasterSize();
    const res = generateSeasonEnvironmentLayers({
      width: size.width,
      height: size.height,
      season,
      dayPhase,
    });
    if (commitLayersToCut(
      [res.backdropLayer, res.weatherFxLayer],
      "season-env",
      `'${CUT_SEASON_LABELS[season]} · ${CUT_DAY_PHASE_LABELS[dayPhase]}' 배경과 날씨 효과를 삽입했어요.`,
    )) {
      pipe.setMood(res.linkedMood);
    }
  };

  const applyEraTransfer = () => {
    if (!guardOutputMutation()) return;
    if (!pipe.output || pipe.output.layers.length === 0) { pipe.setErrorMessage("먼저 5단계 컷 작화 탭에서 컷을 생성해 주세요."); return; }
    const res = applyEraTransferToLayers({ layers: pipe.output.layers, eraId });
    pipe.setMood(res.era.linkedMood);
    const nextLayers = [...res.layers.filter((l) => !l.id.startsWith("cut-era-prop-overlay-")), res.propOverlayLayer];
    pipe.replaceOutputLayers(nextLayers, `${pipe.output.usedModelLabel} + 시대 ${CUT_ERA_PRESETS[eraId].labelKo}`, res.era.linkedMood);
    pipe.setStatusMessage(res.summaryKo);
  };

  const applyArtStyleTransfer = () => {
    if (!guardOutputMutation()) return;
    if (!pipe.output || pipe.output.layers.length === 0) { pipe.setErrorMessage("먼저 5단계 컷 작화 탭에서 컷을 생성해 주세요."); return; }
    const res = applyArtStyleTransferToLayers({ layers: pipe.output.layers, styleId: artStyleId, strength: styleStrength });
    pipe.replaceOutputLayers(res.layers, `${pipe.output.usedModelLabel} + 화풍 ${CUT_ART_STYLE_LABELS[artStyleId]}`);
    pipe.setStatusMessage(res.summaryKo);
  };

  const runFlatten3dTo2d = () => {
    const frame = pipe.bundle3d?.frames.find((f) => f.id === pipe.selectedAngleId) ?? pipe.bundle3d?.frames[0];
    const sourceRgba = frame
      ? { width: frame.width, height: frame.height, data: frame.shadedRgba }
      : pipe.referenceRgba;
    if (!sourceRgba) {
      pipe.setErrorMessage("먼저 역자산화 탭에서 샘플 컷을 불러오거나 3D 재촬영을 실행해 주세요.");
      return;
    }
    const res = flatten3dRenderTo2dLayers({
      sourceRgba,
      subjectKind: flattenKind,
      bandCount: flattenBands,
      inkColor: pipe.lockedDna?.styleDna.lineColorHex,
      sourceMeta: { isServerAi: false },
    });
    const layers = [res.baseColorLayer, res.celShadowLayer, res.highlightLayer, res.lineartLayer];
    setFlattenedLayers(res);
    setFlattenedPreviewUrl(compositeLayersToDataUrl(sourceRgba.width, sourceRgba.height, layers));
    pipe.setErrorMessage(null);
    pipe.setStatusMessage(`${res.summaryKo} · ${formatWorldviewRightsNotice(pipe.rightsStatus)}`);
  };

  const insertFlattenedLayersToCut = () => {
    if (!flattenedLayers) { pipe.setErrorMessage("먼저 3D→2D 평면화를 실행해 주세요."); return; }
    commitLayersToCut(
      [flattenedLayers.baseColorLayer, flattenedLayers.celShadowLayer, flattenedLayers.highlightLayer, flattenedLayers.lineartLayer],
      "flat-2d",
      `평면화한 4층 웹툰 2D 레이어를 말풍선 아래에 삽입했어요. (${formatWorldviewRightsNotice(pipe.rightsStatus)})`,
    );
  };

  const downloadWorldviewWikiMarkdown = () => {
    const bytes = new TextEncoder().encode(wikiReport.markdown);
    triggerBinaryDownload(bytes, "text/markdown;charset=utf-8", `toonstudio-worldview-wiki-${nextWorldviewStamp()}.md`);
    pipe.setStatusMessage("작품 위키 마크다운 문서를 내려받았어요.");
  };

  const downloadShortformAndBranchesJson = () => {
    const payload = {
      titleKo: wikiReport.titleKo,
      inferredEraKo: wikiReport.inferredEraKo,
      soundtrackCueKo: wikiReport.soundtrackCueKo,
      shortformCrops: wikiReport.shortformCrops,
      interactiveBranches: wikiReport.interactiveBranches,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
    triggerBinaryDownload(bytes, "application/json", `toonstudio-shortform-branches-${nextWorldviewStamp()}.json`);
    pipe.setStatusMessage("9:16 숏폼 크롭·분기 씨앗 JSON 파일을 내려받았어요.");
  };

  return {
    ageStage, setAgeStage, agingStripUrl, season, setSeason, dayPhase, setDayPhase,
    eraId, setEraId, artStyleId, setArtStyleId, styleStrength, setStyleStrength,
    flattenKind, setFlattenKind, flattenBands, setFlattenBands,
    flattenedPreviewUrl, flattenedLayers, wikiTitle, setWikiTitle, extraScriptText, setExtraScriptText, wikiReport,
    insertAgeStageLayers, generateAgingStripPreview, insertSeasonEnvironmentLayers,
    applyEraTransfer, applyArtStyleTransfer, runFlatten3dTo2d, insertFlattenedLayersToCut,
    downloadWorldviewWikiMarkdown, downloadShortformAndBranchesJson,
  };
}
