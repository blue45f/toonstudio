import {
  AUTO_TYPESET_LANGS,
  AUTO_TYPESET_LANG_LABELS,
  type AutoTypesetLang,
} from "./cut-regional-inpaint-and-auto-typeset-engine";
import {
  SLICE_PLATFORM_IDS,
  SLICE_PLATFORM_PRESETS,
  type SlicePlatformId,
} from "./cut-smart-slice-cloak-and-timelapse-engine";

import type { useStudioCutGlobalProActions } from "./useStudioCutGlobalProActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const INPUT = "min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

export function StudioCutGlobalPublishDrawer({
  pipe,
  pro,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly pro: ReturnType<typeof useStudioCutGlobalProActions>;
}) {
  return (
    <details className="group rounded-xl border border-line bg-card/60 p-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="inline-block shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none">▾</span>
          <span className="min-w-0">4. 언어별 식자 · 영역 복원/확장 · 스마트 세로 분할 · 시각 신호 필터 · 레이어 스냅샷</span>
        </span>
        <span className="shrink-0 rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
          {AUTO_TYPESET_LANG_LABELS[pro.typesetLang]} · {SLICE_PLATFORM_PRESETS[pro.slicePlatform].targetWidthPx}px
        </span>
      </summary>
      <div className="mt-3 space-y-4 border-t border-line pt-3">
        {pro.sourceError ? <p className="text-xs text-fg-2">{pro.sourceError}</p> : null}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-fg">고정 영역 로컬 복원/세로 확장 · 언어별 줄맞춤과 용어 치환 (번역하지 않음)</h4>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>목표 언어</span>
              <select
                aria-label="자동 식자 목표 언어"
                value={pro.typesetLang}
                className={INPUT}
                onChange={(e) => {
                  const v = AUTO_TYPESET_LANGS.find((id: AutoTypesetLang) => id === e.target.value);
                  if (v) pro.setTypesetLang(v);
                }}
              >
                {AUTO_TYPESET_LANGS.map((id) => (
                  <option key={id} value={id}>{AUTO_TYPESET_LANG_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2 sm:col-span-2">
              <span>고유명사 용어집 잠금 (원문=번역, 쉼표 구분)</span>
              <input
                type="text"
                aria-label="고유명사 용어집"
                value={pro.glossaryText}
                onChange={(e) => pro.setGlossaryText(e.target.value)}
                className={INPUT}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pipe.locked} className={BTN_PRIMARY} onClick={pro.runSmartTypesetCommit}>
              말풍선 스마트 자동 식자 적용 (₩0)
            </button>
            <button type="button" disabled={pipe.locked || Boolean(pro.sourceError)} className={BTN} onClick={pro.runRegionalInpaintCommit}>
              영역 마스크·로컬 복원 삽입 (₩0)
            </button>
            <button type="button" disabled={pipe.locked || Boolean(pro.sourceError)} className={BTN} onClick={pro.runOutpaintVerticalCommit}>
              세로 스크롤 아웃페인트 확장 (₩0)
            </button>
          </div>
          {pro.typesetReport ? (
            <p role="status" className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2 tabular-nums">{pro.typesetReport.summaryKo}</p>
          ) : null}
          {pro.regionalSummary ? (
            <p role="status" className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2">{pro.regionalSummary}</p>
          ) : null}
        </div>

        <div className="space-y-2 border-t border-line pt-3">
          <h4 className="text-xs font-bold text-fg">현재 작화 래스터 분할(말풍선 미합성) · 실험적 시각 신호 · 레이어 스냅샷</h4>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>세로 분할 플랫폼 규격</span>
              <select
                aria-label="세로 분할 플랫폼 규격"
                value={pro.slicePlatform}
                className={INPUT}
                onChange={(e) => {
                  const v = SLICE_PLATFORM_IDS.find((id: SlicePlatformId) => id === e.target.value);
                  if (v) pro.setSlicePlatform(v);
                }}
              >
                {SLICE_PLATFORM_IDS.map((id) => (
                  <option key={id} value={id}>{SLICE_PLATFORM_PRESETS[id].labelKo}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2 tabular-nums">
              <span>보호 필터 강도 {pro.cloakStrengthPct}%</span>
              <input
                type="range"
                aria-label="보호 필터 강도"
                min={10}
                max={80}
                step={5}
                value={pro.cloakStrengthPct}
                onChange={(e) => pro.setCloakStrengthPct(Number(e.target.value))}
                className="min-h-11 w-full accent-accent"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>보호 서명 문구</span>
              <input
                type="text"
                aria-label="보호 서명 문구"
                value={pro.creatorSignature}
                onChange={(e) => pro.setCreatorSignature(e.target.value)}
                className={INPUT}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={Boolean(pro.sourceError)} className={BTN} onClick={pro.runSmartVerticalSlice}>
              현재 작화 래스터 스마트 분할 PNG
            </button>
            <button type="button" disabled={pipe.locked || Boolean(pro.sourceError)} className={BTN} onClick={pro.runAntiScrapingCloakCommit}>
              실험적 시각 신호 필터 삽입 (₩0)
            </button>
            <button type="button" disabled={Boolean(pro.sourceError)} className={BTN_PRIMARY} onClick={pro.exportTimelapseProvenancePackage}>
              현재 레이어 스냅샷 · JSON
            </button>
          </div>
          {pro.sliceSummary ? <p role="status" className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2 tabular-nums">{pro.sliceSummary}</p> : null}
          {pro.cloakSummary ? <p role="status" className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2 tabular-nums">{pro.cloakSummary}</p> : null}
          {pro.timelapsePreviewUrl ? (
            <img src={pro.timelapsePreviewUrl} alt="현재 레이어 스냅샷 시트 미리보기" className="mx-auto max-h-36 max-w-full rounded-lg border border-line bg-[#FAF8F3] object-contain p-1" />
          ) : null}
        </div>
      </div>
    </details>
  );
}
