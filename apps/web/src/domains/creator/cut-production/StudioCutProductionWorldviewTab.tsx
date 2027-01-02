import type { CutFlattenSubjectKind } from "./cut-3d-to-2d-flattener";
import {
  CUT_AGE_STAGE_IDS,
  CUT_AGE_STAGE_LABELS,
  type CutAgeStageId,
} from "./cut-character-aging-engine";
import {
  CUT_ART_STYLE_IDS,
  CUT_ART_STYLE_LABELS,
  CUT_ERA_IDS,
  CUT_ERA_LABELS,
  type CutArtStyleId,
  type CutEraId,
} from "./cut-era-style-transfer-engine";
import {
  CUT_DAY_PHASE_IDS,
  CUT_DAY_PHASE_LABELS,
  CUT_SEASON_IDS,
  CUT_SEASON_LABELS,
  type CutDayPhaseId,
  type CutSeasonId,
} from "./cut-season-environment-engine";

import { StudioCutMotionBookDrawer } from "./StudioCutMotionBookDrawer";

import type { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";
import { WORLDVIEW_RIGHTS_BADGE_LABELS, type useStudioCutWorldviewActions } from "./useStudioCutWorldviewActions";

const WIKI_TITLE_MAX_LENGTH = 120;
const EXTRA_SCRIPT_MAX_LENGTH = 20_000;

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const SELECT = "min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const FLATTEN_KINDS: readonly { id: CutFlattenSubjectKind; label: string }[] = [
  { id: "character", label: "3D 캐릭터" },
  { id: "object-prop", label: "3D 소품·오브젝트" },
  { id: "background-scene", label: "3D 배경 장면" },
];

export function StudioCutProductionWorldviewTab({
  pipe,
  worldview,
  storyFlow,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly worldview: ReturnType<typeof useStudioCutWorldviewActions>;
  readonly storyFlow: ReturnType<typeof useStudioCutNovelAndMotionBookActions>;
}) {
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">1. 캐릭터 성장·노화 타임라인 · 계절×시간대 배경</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>캐릭터 연령대</span>
              <select
                value={worldview.ageStage}
                onChange={(e) => {
                  const next = CUT_AGE_STAGE_IDS.find((id: CutAgeStageId) => id === e.target.value);
                  if (next) worldview.setAgeStage(next);
                }}
                className={SELECT}
              >
                {CUT_AGE_STAGE_IDS.map((id) => (
                  <option key={id} value={id}>{CUT_AGE_STAGE_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pipe.locked} className={BTN} onClick={worldview.insertAgeStageLayers}>연령 레이어 삽입</button>
              <button type="button" className={BTN} onClick={worldview.generateAgingStripPreview}>5단계 성장 스트립 보기</button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>계절</span>
                <select
                  value={worldview.season}
                  onChange={(e) => {
                    const next = CUT_SEASON_IDS.find((id: CutSeasonId) => id === e.target.value);
                    if (next) worldview.setSeason(next);
                  }}
                  className={SELECT}
                >
                  {CUT_SEASON_IDS.map((id) => (
                    <option key={id} value={id}>{CUT_SEASON_LABELS[id]}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-fg-2">
                <span>시간대</span>
                <select
                  value={worldview.dayPhase}
                  onChange={(e) => {
                    const next = CUT_DAY_PHASE_IDS.find((id: CutDayPhaseId) => id === e.target.value);
                    if (next) worldview.setDayPhase(next);
                  }}
                  className={SELECT}
                >
                  {CUT_DAY_PHASE_IDS.map((id) => (
                    <option key={id} value={id}>{CUT_DAY_PHASE_LABELS[id]}</option>
                  ))}
                </select>
              </label>
            </div>
            <button type="button" disabled={pipe.locked} className={BTN} onClick={worldview.insertSeasonEnvironmentLayers}>계절·시간대 배경 삽입</button>
          </div>
        </div>
        {worldview.agingStripUrl ? (
          <img src={worldview.agingStripUrl} alt="5단계 성장 타임라인 미리보기" className="mx-auto max-h-28 max-w-full rounded-lg border border-line bg-[#FAF8F3] object-contain p-1 outline-1 -outline-offset-1 outline-black/10" />
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">2. 시대 변환 · 화풍 일괄 변환</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>목표 시대·세계관</span>
              <select
                value={worldview.eraId}
                onChange={(e) => {
                  const next = CUT_ERA_IDS.find((id: CutEraId) => id === e.target.value);
                  if (next) worldview.setEraId(next);
                }}
                className={SELECT}
              >
                {CUT_ERA_IDS.map((id) => (
                  <option key={id} value={id}>{CUT_ERA_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <button type="button" disabled={pipe.locked || !pipe.output} className={BTN} onClick={worldview.applyEraTransfer}>현재 컷에 시대 변환 적용</button>
          </div>
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>화풍 프리셋</span>
              <select
                value={worldview.artStyleId}
                onChange={(e) => {
                  const next = CUT_ART_STYLE_IDS.find((id: CutArtStyleId) => id === e.target.value);
                  if (next) worldview.setArtStyleId(next);
                }}
                className={SELECT}
              >
                {CUT_ART_STYLE_IDS.map((id) => (
                  <option key={id} value={id}>{CUT_ART_STYLE_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={pipe.locked || !pipe.output} className={BTN} onClick={worldview.applyArtStyleTransfer}>화풍 일괄 변환</button>
              <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2 tabular-nums">
                <span>강도 {Math.round(worldview.styleStrength * 100)}%</span>
                <input type="range" min={0.2} max={1} step={0.05} value={worldview.styleStrength} className="min-h-11 w-24 accent-accent focus-visible:outline-2 focus-visible:outline-accent"
                  onChange={(e) => worldview.setStyleStrength(Number(e.target.value))} />
              </label>
            </div>
          </div>
        </div>
        {!pipe.output ? (
          <p className="text-xs text-fg-2">5단계 컷 작화 탭에서 컷을 먼저 실행하면 시대·화풍 변환이 활성화돼요.</p>
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">3. 3D 캐릭터·오브젝트 2D 웹툰 평면화</h3>
          <span
            data-rights-status={pipe.rightsStatus}
            className={`rounded-md border px-2 py-1 text-xs font-semibold [word-break:keep-all] ${
              pipe.rightsStatus === "unknown"
                ? "border-bad/40 bg-bad/10 text-fg"
                : "border-line bg-panel text-fg"
            }`}
          >
            권리: {WORLDVIEW_RIGHTS_BADGE_LABELS[pipe.rightsStatus]}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="평면화 대상"
            value={worldview.flattenKind}
            onChange={(e) => {
              const next = FLATTEN_KINDS.find((item) => item.id === e.target.value);
              if (next) worldview.setFlattenKind(next.id);
            }}
            className={`${SELECT} sm:w-48`}
          >
            {FLATTEN_KINDS.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
          <select
            aria-label="명암 단계"
            value={worldview.flattenBands}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (v === 3 || v === 4 || v === 5) worldview.setFlattenBands(v);
            }}
            className={`${SELECT} sm:w-32`}
          >
            <option value={3}>3단계 셀</option>
            <option value={4}>4단계 셀</option>
            <option value={5}>5단계 셀</option>
          </select>
          <button type="button" className={BTN_PRIMARY} onClick={worldview.runFlatten3dTo2d}>
            3D→2D 평면화 실행
          </button>
          <button type="button" disabled={pipe.locked || !worldview.flattenedLayers} className={BTN} onClick={worldview.insertFlattenedLayersToCut}>
            4층 컷에 삽입
          </button>
        </div>
        {worldview.flattenedPreviewUrl ? (
          <img src={worldview.flattenedPreviewUrl} alt="3D 2D 평면화 미리보기" className="mx-auto max-h-40 max-w-full rounded-lg border border-line bg-[#FAF8F3] object-contain p-1 outline-1 -outline-offset-1 outline-black/10" />
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">4. 원고 기반 작품 위키 · 숏폼·분기 제안</h3>
          <span className="rounded-md border border-line bg-panel px-2 py-1 text-xs font-semibold tabular-nums">
            시대: {worldview.wikiReport.inferredEraKo} · 인물 {worldview.wikiReport.characters.length}명
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            aria-label="작품 위키 제목"
            maxLength={WIKI_TITLE_MAX_LENGTH}
            value={worldview.wikiTitle}
            onChange={(e) => worldview.setWikiTitle(e.target.value)}
            className="min-h-11 rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
          <p className="flex items-center text-xs text-fg-2">사운드트랙: {worldview.wikiReport.soundtrackCueKo}</p>
        </div>
        <details className="rounded-lg border border-line bg-panel p-2.5 text-xs">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent">
            <span className="min-w-0">추가 원고·대사 붙여넣기 (화자: 대사)</span>
            <span className="shrink-0 tabular-nums text-fg-2">규칙 {worldview.wikiReport.worldRules.length}개</span>
          </summary>
          <textarea
            rows={3}
            aria-label="추가 원고 입력"
            maxLength={EXTRA_SCRIPT_MAX_LENGTH}
            value={worldview.extraScriptText}
            onChange={(e) => worldview.setExtraScriptText(e.target.value)}
            placeholder="도현: 궁궐의 비밀은 아직 끝나지 않았소."
            className="mt-2 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
        </details>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN} onClick={worldview.downloadWorldviewWikiMarkdown}>작품 위키 마크다운 내려받기</button>
          <button type="button" className={BTN} onClick={worldview.downloadShortformAndBranchesJson}>9:16 숏폼·분기 씨앗 내려받기</button>
        </div>
      </section>

      <StudioCutMotionBookDrawer storyFlow={storyFlow} />
    </div>
  );
}
