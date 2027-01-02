import {
  MULTI_COLOR_OUTPUT_MODES,
  MULTI_COLOR_OUTPUT_MODE_LABELS,
  type MultiColorOutputMode,
} from "./cut-multicolor-pin-and-style-preset-engine";
import {
  SCRIPT_WORKBENCH_FORMATS,
  SCRIPT_WORKBENCH_FORMAT_IDS,
  type ConsistencyAssetCategory,
  type ScriptWorkbenchFormatId,
} from "./cut-script-consistency-workbench-engine";

import { StudioCutGlobalPublishDrawer } from "./StudioCutGlobalPublishDrawer";
import { StudioCutNovelAndBranchDrawer } from "./StudioCutNovelAndBranchDrawer";

import type { useStudioCutAllInOneStudioActions } from "./useStudioCutAllInOneStudioActions";
import type { useStudioCutGlobalProActions } from "./useStudioCutGlobalProActions";
import type { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const INPUT = "min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

const CATEGORY_LABELS: Readonly<Record<ConsistencyAssetCategory, string>> = {
  character: "인물",
  background: "배경",
  prop: "소품",
};

export function StudioCutProductionScriptStyleTab({
  pipe,
  studio,
  globalPro,
  storyFlow,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly studio: ReturnType<typeof useStudioCutAllInOneStudioActions>;
  readonly globalPro: ReturnType<typeof useStudioCutGlobalProActions>;
  readonly storyFlow: ReturnType<typeof useStudioCutNovelAndMotionBookActions>;
}) {
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">1. 3분류 일관성 소재 바 (인물 · 배경 · 소품) · 5구도 10장 페어 시트</h3>
            <p className="text-xs text-fg-2">채워진 슬롯의 ✕는 이미지만 비우고, 빈 슬롯의 ✕는 슬롯을 삭제해요.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className={`${BTN} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-accent`}>
              타 작품 소재 JSON 가져오기
              <input type="file" accept="application/json,.json" className="sr-only" onChange={e => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file) void studio.fillOrImportCrossProjectSlots(file);
              }} />
            </label>
            <button type="button" className={BTN} onClick={studio.exportConsistencySlots}>소재 JSON 내보내기</button>
            <button type="button" className={BTN_PRIMARY} onClick={studio.generateCharacterTenPack}>5구도 10장 페어 시트 생성</button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {studio.slots.slice(0, 6).map((slot) => (
            <div key={slot.id} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                {slot.imageDataUrl ? (
                  <img src={slot.imageDataUrl} alt={`${slot.name} 소재`} className="size-10 shrink-0 rounded border border-line bg-[#FAF8F3] object-contain" />
                ) : (
                  <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded border border-dashed border-line bg-card font-bold text-fg-2">＋</span>
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{slot.name}</p>
                  <p className="text-fg-2 tabular-nums">{CATEGORY_LABELS[slot.category]} · 참조 {slot.referencedCutIds.length}컷</p>
                </div>
              </div>
              <button
                type="button"
                aria-label={slot.imageDataUrl ? `${slot.name} 이미지 비우기` : `${slot.name} 슬롯 삭제`}
                className="min-h-11 min-w-11 shrink-0 rounded-lg border border-line bg-card text-xs font-bold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => studio.handleClearOrRemoveSlot(slot.id)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        {studio.slots.length > 6 ? (
          <p className="text-xs text-fg-2 tabular-nums">외 {studio.slots.length - 6}개 소재 슬롯이 대본과 연결되어 있어요.</p>
        ) : null}
        {studio.tenPackPreviewUrl ? (
          <img src={studio.tenPackPreviewUrl} alt="5구도 선화 및 무선화 채색 10장 페어 시트" className="mx-auto max-h-44 max-w-full rounded-lg border border-line bg-[#FAF8F3] object-contain p-1" />
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">2. 7포맷 대본 도우미 · 1:1 그대로 넣기 · 빈 컷 일괄 큐</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>제작 포맷</span>
            <select
              aria-label="제작 포맷 선택"
              value={studio.format}
              onChange={(e) => {
                const next = SCRIPT_WORKBENCH_FORMAT_IDS.find((id: ScriptWorkbenchFormatId) => id === e.target.value);
                if (next) studio.setFormat(next);
              }}
              className={INPUT}
            >
              {SCRIPT_WORKBENCH_FORMAT_IDS.map((id) => (
                <option key={id} value={id}>{SCRIPT_WORKBENCH_FORMATS[id].labelKo} ({SCRIPT_WORKBENCH_FORMATS[id].aspectRatio})</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>장르</span>
            <input type="text" value={studio.genreKo} onChange={(e) => studio.setGenreKo(e.target.value)} className={INPUT} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>분위기</span>
            <input type="text" value={studio.moodKo} onChange={(e) => studio.setMoodKo(e.target.value)} className={INPUT} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>한 줄 소재 (로그라인)</span>
            <input type="text" value={studio.logline} onChange={(e) => studio.setLogline(e.target.value)} className={INPUT} />
          </label>
        </div>
        <label className="block space-y-1 text-xs font-semibold text-fg-2">
          <span>대본 · 글콘티 입력 ([컷 1] 마커 지원 · 처음 표시된 내용은 편집 가능한 예시)</span>
          <textarea rows={4} value={studio.scriptText} onChange={(e) => studio.setScriptText(e.target.value)} className="w-full rounded-lg border border-line bg-card p-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN_PRIMARY} onClick={studio.generateTagDraft}>태그로 대본 초안 작성</button>
          <button type="button" className={BTN} onClick={() => studio.runScriptAnalysis(false)}>대본 분석 ({studio.cuts.length}컷)</button>
          <button type="button" className={BTN} onClick={() => studio.runScriptAnalysis(true)}>대본 1:1 그대로 넣기 (₩0)</button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={studio.runEmptyCutBatchCommit}>
            빈 컷 마네킹 초안 배치 ({studio.queuePlan.queuedEmptyFrameIds.length}컷)
          </button>
          <button type="button" className={BTN} onClick={() => studio.exportMultiformatArtifact("txt")}>글콘티 .txt</button>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input type="text" aria-label="대본 수정 방향" value={studio.rewriteDirection} onChange={(e) => studio.setRewriteDirection(e.target.value)} className={INPUT} />
          <button type="button" className={`${BTN} shrink-0`} onClick={studio.applyRewriteDirection}>방향대로 고쳐 쓰기</button>
        </div>
        {studio.followUpQuestions.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 text-xs text-fg-2">
            {studio.followUpQuestions.map((q) => (
              <span key={q} className="rounded-md border border-line bg-panel px-2 py-1">{q}</span>
            ))}
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {studio.bridgeProposals.map((item) => (
            <div key={item.id} className="rounded-lg border border-line bg-panel p-2 text-xs">
              <p className="font-bold text-fg">추천 사이 컷 · {item.titleKo}</p>
              <p className="mt-0.5 text-fg-2">{item.actionSummaryKo}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">3. 고정 A·B 예시 핀 분리 채색 · 이 기기 보관함 커스텀 화풍 · 작품 바이블</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>채색 층 분리 모드</span>
              <select
                aria-label="채색 층 분리 모드"
                value={studio.multiOutputMode}
                onChange={(e) => {
                  const next = MULTI_COLOR_OUTPUT_MODES.find((m: MultiColorOutputMode) => m === e.target.value);
                  if (next) studio.setMultiOutputMode(next);
                }}
                className={INPUT}
              >
                {MULTI_COLOR_OUTPUT_MODES.map((mode) => (
                  <option key={mode} value={mode}>{MULTI_COLOR_OUTPUT_MODE_LABELS[mode]}</option>
                ))}
              </select>
            </label>
            <button type="button" disabled={pipe.locked} className={BTN_PRIMARY} onClick={studio.runMultiCharacterPinColoring}>
              인물 A·B 예시 핀 분리 채색 (₩0)
            </button>
          </div>
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>현재 참고 이미지·채색 결과에서 화풍 추출 (이 기기 보관함 저장)</span>
              <input type="text" value={studio.styleLabel} onChange={(e) => studio.setStyleLabel(e.target.value)} className={INPUT} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BTN} onClick={() => void studio.learnAndSaveStylePreset()}>화풍 학습·저장</button>
              <button type="button" disabled={pipe.locked} className={BTN} onClick={studio.propagateStyleToAllFrames}>전 컷 화풍 동기화</button>
              <button type="button" className={BTN} onClick={() => studio.exportMultiformatArtifact("bible")}>작품 바이블 JSON</button>
            </div>
          </div>
        </div>
        {studio.styleDbError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-fg">
            <span>{studio.styleDbError}</span>
            <button type="button" className={BTN} onClick={() => void studio.refreshStylePresets()}>다시 읽기</button>
          </div>
        ) : null}
        {studio.stylePresets.length > 0 ? (
          <ul className="space-y-1.5">
            {studio.stylePresets.map((preset) => (
              <li key={preset.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-fg">{preset.labelKo}</span>
                  <span className="text-fg-2 tabular-nums">선 {preset.lineWeightPx.toFixed(1)}px</span>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" className={BTN} onClick={() => studio.applySavedStyle(preset)}>구도 유지 교체</button>
                  <button type="button" className={BTN} onClick={() => void studio.removeSavedStyle(preset.id)}>삭제</button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <StudioCutGlobalPublishDrawer pipe={pipe} pro={globalPro} />
      <StudioCutNovelAndBranchDrawer storyFlow={storyFlow} />
    </div>
  );
}
