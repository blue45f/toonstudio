import {
  BUBBLE_EMOTION_IDS,
  BUBBLE_EMOTION_LABELS,
  DRAWING_ASSIST_QUICK_PRESETS,
  PAPER_SUBSTRATE_LABELS,
  PAPER_SUBSTRATE_PRESET_IDS,
  QUICK_EFFECT_OVERLAY_IDS,
  QUICK_EFFECT_OVERLAY_LABELS,
  type BubbleEmotionId,
  type PaperSubstratePresetId,
  type QuickEffectOverlayId,
} from "./cut-editor-paper-bubble-context-engine";
import {
  MANNEQUIN_BODY_PRESET_IDS,
  MANNEQUIN_LENS_FOV_DEG,
  MANNEQUIN_LENS_IDS,
  type MannequinBodyPresetId,
  type MannequinCameraAnglePreset,
  type MannequinHandPresetId,
  type MannequinLensId,
  type MannequinLightType,
} from "./cut-inline-mannequin-3d-studio-engine";
import {
  PAGE_FORMAT_PRESETS,
  PAGE_FORMAT_PRESET_IDS,
  type DualModeCutPsdMode,
  type PageFormatPresetId,
} from "./cut-multiformat-export-and-drama-bridge";

import { StudioCutMannequinProToolsDrawer } from "./StudioCutMannequinProToolsDrawer";

import type { useStudioCutAllInOneStudioActions } from "./useStudioCutAllInOneStudioActions";
import type { useStudioCutGlobalProActions } from "./useStudioCutGlobalProActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const SELECT = "min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

const BODY_LABELS: Readonly<Record<MannequinBodyPresetId, string>> = {
  "standard-webtoon": "표준 7.5등신",
  "fist-foreshortening": "주먹 원근 과장",
  "slender-romance": "로맨스 슬림 8등신",
  "heroic-broad": "액션 장신·광배",
  "compact-youth": "소년·소녀 비율",
};
const LENS_LABELS: Readonly<Record<MannequinLensId, string>> = {
  "ultra-wide": "초광각", wide: "광각", standard: "표준", telephoto: "망원",
};
const HAND_PRESETS: readonly { id: MannequinHandPresetId; label: string }[] = [
  { id: "open", label: "편 손" }, { id: "fist", label: "주먹" }, { id: "point", label: "지목" }, { id: "grip", label: "소품 쥐기" },
];
const CAMERA_ANGLES: readonly MannequinCameraAnglePreset[] = ["low", "eye", "high"];
const LIGHT_TYPES: readonly MannequinLightType[] = ["directional", "spot", "ambient"];
const PSD_MODES: readonly DualModeCutPsdMode[] = ["scene-folder-separated", "merged-line-and-color"];

export function StudioCutProductionMannequinEditorTab({
  pipe,
  studio,
  globalPro,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly studio: ReturnType<typeof useStudioCutAllInOneStudioActions>;
  readonly globalPro: ReturnType<typeof useStudioCutGlobalProActions>;
}) {
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">1. 선택 문맥 퀵 액션 · 원본/마네킹 포즈 분석 · 선화 연습</h3>
            <p className="text-xs text-fg-2">{studio.selectionContext.summaryKo}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {studio.selectionContext.actions.slice(0, 3).map((act) => (
              <span key={act.id} className="rounded-md border border-line bg-panel px-2 py-1 text-xs font-semibold text-fg">
                {act.labelKo} ({act.costLane === "local-free" ? "₩0 로컬" : act.costLane === "cloud-free" ? "무료 풀" : "BYOK"})
              </span>
            ))}
          </div>
        </div>
        {studio.paperGuardMessage ? (
          <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-fg">{studio.paperGuardMessage}</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN} onClick={studio.runRoughStoryboardAndPhotoPose}>{pipe.referenceRgba ? "손그림 콘티·사진 포즈 추정 (₩0)" : "마네킹 예시 포즈 분석 (₩0)"}</button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={studio.runLiveSketchAndRegionInsert}>마네킹 선화 보정({studio.assistSnapshot.stabilizerPercent}%) + 고정 영역 예시 삽입</button>
        </div>
        {studio.roughReport ? (
          <p role="status" className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2 tabular-nums">
            {studio.roughReport.summaryKo} · 긴장도 {studio.roughReport.tensionScore}점 · 수평선 {Math.round(studio.roughReport.horizonYRatio * 100)}%
          </p>
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">2. 인라인 3D 마네킹 (5종·21개 비례·19관절·5손가락·4렌즈) → 5슬라이더 2D 평면화</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
          <div className="space-y-2 text-center">
            {studio.mannequinPreviewUrl ? (
              <img src={studio.mannequinPreviewUrl} alt="컷 카메라 뷰어 3D 마네킹 미리보기" className="mx-auto h-48 w-36 rounded-lg border border-line bg-[#FAF8F3] object-contain" />
            ) : null}
            <p className="text-xs font-semibold text-fg-2 tabular-nums">컷 카메라 PiP · FOV {MANNEQUIN_LENS_FOV_DEG[studio.lensId]}°</p>
          </div>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>체형 프리셋 (5종 · 21개 비례)</span>
                <select aria-label="체형 프리셋 (5종 · 21개 비례)" value={studio.bodyPreset} className={SELECT}
                  onChange={(e) => { const v = MANNEQUIN_BODY_PRESET_IDS.find((id) => id === e.target.value); if (v) studio.selectBodyPreset(v); }}>
                  {MANNEQUIN_BODY_PRESET_IDS.map((id) => <option key={id} value={id}>{BODY_LABELS[id]}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>광학 렌즈</span>
                <select aria-label="광학 렌즈" value={studio.lensId} className={SELECT}
                  onChange={(e) => { const v = MANNEQUIN_LENS_IDS.find((id) => id === e.target.value); if (v) studio.setLensId(v); }}>
                  {MANNEQUIN_LENS_IDS.map((id) => <option key={id} value={id}>{LENS_LABELS[id]} ({MANNEQUIN_LENS_FOV_DEG[id]}°)</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>카메라 앵글</span>
                <select aria-label="카메라 앵글" value={studio.cameraAngle} className={SELECT}
                  onChange={(e) => { const v = CAMERA_ANGLES.find((a) => a === e.target.value); if (v) studio.setCameraAngle(v); }}>
                  <option value="low">로우 앵글</option><option value="eye">아이 레벨</option><option value="high">하이 앵글</option>
                </select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>3D 조명</span>
                <select aria-label="3D 조명 종류" value={studio.lightType} className={SELECT}
                  onChange={(e) => { const v = LIGHT_TYPES.find((l) => l === e.target.value); if (v) studio.setLightType(v); }}>
                  <option value="directional">직사 입체광</option><option value="spot">스팟 강조광</option><option value="ambient">은은한 환경광</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {HAND_PRESETS.map((h) => (
                <button key={h.id} type="button" aria-pressed={studio.handPreset === h.id} onClick={() => studio.applyHandPreset(h.id)}
                  className={studio.handPreset === h.id ? BTN_PRIMARY : BTN}>
                  5손가락: {h.label}
                </button>
              ))}
              <button type="button" className={BTN} onClick={studio.applyHairPartKeepColor}>헤어 파츠 변경(색 잠금)</button>
              <button type="button" className={BTN} onClick={studio.transferActionTemplatePose}>템플릿 포즈만 이식</button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-fg-2 tabular-nums sm:grid-cols-3">
              <label className="space-y-1">
                <span>윤곽선 추적 {Math.round(studio.sliders.lineStrength * 100)}%</span>
                <input type="range" min={0.2} max={1} step={0.05} value={studio.sliders.lineStrength} className="min-h-11 w-full accent-accent"
                  onChange={(e) => studio.setSliders((p) => ({ ...p, lineStrength: Number(e.target.value) }))} />
              </label>
              <label className="space-y-1">
                <span>자세 보존 {Math.round(studio.sliders.poseStrength * 100)}%</span>
                <input type="range" min={0.2} max={1} step={0.05} value={studio.sliders.poseStrength} className="min-h-11 w-full accent-accent"
                  onChange={(e) => studio.setSliders((p) => ({ ...p, poseStrength: Number(e.target.value) }))} />
              </label>
              <label className="space-y-1">
                <span>화풍 강도 {Math.round(studio.sliders.styleWeight * 100)}%</span>
                <input type="range" min={0.2} max={1} step={0.05} value={studio.sliders.styleWeight} className="min-h-11 w-full accent-accent"
                  onChange={(e) => studio.setSliders((p) => ({ ...p, styleWeight: Number(e.target.value) }))} />
              </label>
              <label className="space-y-1">
                <span>창의 변주 {Math.round(studio.sliders.variationStrength * 100)}%</span>
                <input type="range" min={0} max={1} step={0.05} value={studio.sliders.variationStrength} className="min-h-11 w-full accent-accent"
                  onChange={(e) => studio.setSliders((p) => ({ ...p, variationStrength: Number(e.target.value) }))} />
              </label>
              <label className="space-y-1">
                <span>얼굴 선명도 {Math.round(studio.sliders.faceClarity * 100)}%</span>
                <input type="range" min={0.2} max={1} step={0.05} value={studio.sliders.faceClarity} className="min-h-11 w-full accent-accent"
                  onChange={(e) => studio.setSliders((p) => ({ ...p, faceClarity: Number(e.target.value) }))} />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pipe.locked} className={BTN_PRIMARY} onClick={studio.convertMannequinTo2dAndCommit}>
                3D 마네킹 → 2D 선화·채색 삽입
              </button>
              <button type="button" disabled={pipe.locked} className={BTN} onClick={studio.pasteCompositionAcrossAllCuts}>전 컷 구도 복제 (180° 축)</button>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">3. 종이 깔기 · 그리기 보조 · 8감정 말풍선/병합/대본 역반영 · 컷선</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="flex gap-1.5">
            <select aria-label="종이 질감 선택" value={studio.paperPreset} className={SELECT}
              onChange={(e) => { const v = PAPER_SUBSTRATE_PRESET_IDS.find((id: PaperSubstratePresetId) => id === e.target.value); if (v) studio.setPaperPreset(v); }}>
              {PAPER_SUBSTRATE_PRESET_IDS.map((id) => <option key={id} value={id}>{PAPER_SUBSTRATE_LABELS[id]}</option>)}
            </select>
            <button type="button" disabled={pipe.locked} className={`${BTN} shrink-0`} onClick={studio.applyPaperSandwichToCanvas}>종이 깔기</button>
          </div>
          <div className="flex gap-1.5">
            <select aria-label="효과 오버레이 선택" value={studio.effectKind} className={SELECT}
              onChange={(e) => { const v = QUICK_EFFECT_OVERLAY_IDS.find((id: QuickEffectOverlayId) => id === e.target.value); if (v) studio.setEffectKind(v); }}>
              {QUICK_EFFECT_OVERLAY_IDS.map((id) => <option key={id} value={id}>{QUICK_EFFECT_OVERLAY_LABELS[id]}</option>)}
            </select>
            <button type="button" disabled={pipe.locked} className={`${BTN} shrink-0`} onClick={studio.applyQuickEffectToCanvas}>효과 넣기</button>
          </div>
          <div className="flex gap-1.5">
            <select aria-label="감정 말풍선 프리셋" value={studio.bubbleEmotion} className={SELECT}
              onChange={(e) => { const v = BUBBLE_EMOTION_IDS.find((id: BubbleEmotionId) => id === e.target.value); if (v) studio.setBubbleEmotion(v); }}>
              {BUBBLE_EMOTION_IDS.map((id) => <option key={id} value={id}>{BUBBLE_EMOTION_LABELS[id]}</option>)}
            </select>
            <button type="button" disabled={pipe.locked} className={`${BTN} shrink-0`} onClick={studio.applyEmotionBubbleAction}>말풍선 적용</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DRAWING_ASSIST_QUICK_PRESETS.map((preset) => (
            <button key={preset.id} type="button" aria-pressed={studio.assistIds.includes(preset.id)}
              onClick={() => studio.toggleAssistId(preset.id)} className={studio.assistIds.includes(preset.id) ? BTN_PRIMARY : BTN}>
              {preset.labelKo}
            </button>
          ))}
        </div>
        <p className="text-xs text-fg-2">{studio.assistSnapshot.summaryKo}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={pipe.locked} className={BTN} onClick={studio.mergeOrSplitBubblesAction}>말풍선 병합·분리</button>
          <button type="button" className={BTN} onClick={studio.syncBubblesBackAction}>말풍선 수정 → 대본 역반영</button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={() => studio.insertBubbleSfxAndRemoveDialogues("sfx")}>방울 효과음 삽입</button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={() => studio.insertBubbleSfxAndRemoveDialogues("clear-bubbles")}>대사 말풍선 일괄 지우기</button>
          <label className="inline-flex min-h-11 items-center gap-1.5 text-xs text-fg tabular-nums">
            <input type="checkbox" checked={studio.cutBorderEnabled} onChange={(e) => studio.setCutBorderEnabled(e.target.checked)} className="size-4 accent-accent" />
            컷선
          </label>
          <label className="inline-flex min-h-11 items-center gap-1.5 text-xs text-fg-2 tabular-nums">
            <span>{studio.cutBorderWidth}px</span>
            <input type="range" aria-label="컷선 굵기" min={1} max={6} step={1} value={studio.cutBorderWidth}
              onChange={(e) => studio.setCutBorderWidth(Number(e.target.value))} className="min-h-11 w-20 accent-accent" />
          </label>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={studio.toggleCutBordersAction}>전 컷 컷선 반영</button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">4. 스크롤 오토코치 · 전역 자막 · 출력 미리보기 · 작업 링크 QR</h3>
            <p className="text-xs text-fg-2 tabular-nums">
              초반 3스크롤 훅 {studio.scrollReport.firstThreeScrollHookScore}점 · 엔딩 여운 {studio.scrollReport.cliffhangerScore}점 · 위험 {studio.scrollReport.dropoffRisks.length}건
            </p>
          </div>
          <button type="button" disabled={pipe.locked} className={BTN_PRIMARY} onClick={studio.runScrollCoachAutofix}>스크롤 리듬 자동 조율</button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>출고 플랫폼 규격</span>
            <select aria-label="출고 플랫폼 규격" value={studio.pageFormatPreset} className={SELECT}
              onChange={(e) => { const v = PAGE_FORMAT_PRESET_IDS.find((id: PageFormatPresetId) => id === e.target.value); if (v) studio.setPageFormatPreset(v); }}>
              {PAGE_FORMAT_PRESET_IDS.map((id) => <option key={id} value={id}>{PAGE_FORMAT_PRESETS[id].labelKo} ({PAGE_FORMAT_PRESETS[id].aspectLabel})</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>PSD 저장 방식</span>
            <select aria-label="PSD 저장 방식" value={studio.psdMode} className={SELECT}
              onChange={(e) => { const v = PSD_MODES.find((m) => m === e.target.value); if (v) studio.setPsdMode(v); }}>
              <option value="scene-folder-separated">장면 폴더 분리 (선화·채색·명암)</option>
              <option value="merged-line-and-color">선화·채색 단일 병합</option>
            </select>
          </label>
          <label className="flex min-h-11 items-end gap-2 pb-1 text-xs font-semibold text-fg">
            <input type="checkbox" checked={studio.includePaperBg} onChange={(e) => studio.setIncludePaperBg(e.target.checked)} className="size-4 accent-accent" />
            PSD 용지 배경 포함 (해제 시 투명)
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN} onClick={() => studio.exportMultiformatArtifact("srt")}>전역 자막 SRT 내려받기</button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={() => studio.exportMultiformatArtifact("promo-clean")}>홍보숏폼 무말풍선 클린 판</button>
          <button type="button" className={BTN} onClick={() => studio.exportMultiformatArtifact("sheet2x2")}>현재 컷 2×2 배치 미리보기 PNG</button>
          <button type="button" className={BTN} onClick={() => studio.exportMultiformatArtifact("strip")}>현재 컷 반복 스트립 PNG</button>
          <button type="button" className={BTN} onClick={() => studio.exportMultiformatArtifact("dual-psd")}>듀얼 PSD 내려받기</button>
          <label className="block w-full text-xs text-fg-2">공유할 기존 링크 (선택, 비우면 현재 화면 주소만 담아요)
            <input aria-label="기존 작업 링크" type="url" value={studio.qrShareUrl} onChange={e => studio.setQrShareUrl(e.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent" />
          </label>
          <button type="button" className={BTN} onClick={() => studio.exportMultiformatArtifact("qr")}>작업 링크 QR SVG</button>
        </div>
        {studio.qrInvitePreviewUrl ? (
          <img src={studio.qrInvitePreviewUrl} alt="작업 링크 QR 카드 미리보기" className="mx-auto max-h-40 rounded-lg border border-line bg-[#FAF8F3] p-1" />
        ) : null}
      </section>
      <StudioCutMannequinProToolsDrawer pipe={pipe} pro={globalPro} />
    </div>
  );
}
