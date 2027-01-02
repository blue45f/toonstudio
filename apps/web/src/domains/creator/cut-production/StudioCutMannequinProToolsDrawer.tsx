import {
  DUO_INTERACTION_LABELS,
  DUO_INTERACTION_PRESET_IDS,
  type DuoInteractionPresetId,
} from "./cut-duo-3d-pose-and-surface-paint-engine";
import {
  SCREENTONE_PATTERN_IDS,
  SCREENTONE_PATTERN_LABELS,
  type ScreentonePatternId,
} from "./cut-puppet-warp-smart-fill-lt-engine";
import {
  PUPPET_QUICK_BEND_LABELS,
  type PuppetQuickBendId,
  type useStudioCutGlobalProActions,
} from "./useStudioCutGlobalProActions";

import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const SELECT = "min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const PUPPET_BENDS: readonly PuppetQuickBendId[] = ["tilt-head", "raise-arm", "sway-hair"];

export function StudioCutMannequinProToolsDrawer({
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
          <span className="min-w-0">5. 프로 작화 도구 · 2인 3D 상호작용 · 퍼펫 변형 · 틈새 채우기 · 명암 톤 (LT 스크린톤)</span>
        </span>
        <span className="shrink-0 rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
          {DUO_INTERACTION_LABELS[pro.duoPreset]} · {SCREENTONE_PATTERN_LABELS[pro.ltPattern]}
        </span>
      </summary>
      <div className="mt-3 space-y-4 border-t border-line pt-3">
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-fg">2인 3D 상호작용 구도 · 3D 표면 직접 가이드 · 상호 그림자</h4>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>2인 상호작용 프리셋</span>
              <select
                aria-label="2인 상호작용 프리셋"
                value={pro.duoPreset}
                className={SELECT}
                onChange={(e) => {
                  const v = DUO_INTERACTION_PRESET_IDS.find((id: DuoInteractionPresetId) => id === e.target.value);
                  if (v) pro.setDuoPreset(v);
                }}
              >
                {DUO_INTERACTION_PRESET_IDS.map((id) => (
                  <option key={id} value={id}>{DUO_INTERACTION_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2 tabular-nums">
              <span>신장 차이 {pro.duoHeightDiffCm >= 0 ? `+${pro.duoHeightDiffCm}` : pro.duoHeightDiffCm}cm</span>
              <input
                type="range"
                aria-label="2인 신장 차이"
                min={-30}
                max={30}
                step={2}
                value={pro.duoHeightDiffCm}
                onChange={(e) => pro.setDuoHeightDiffCm(Number(e.target.value))}
                className="min-h-11 w-full accent-accent"
              />
            </label>
            <label className="flex min-h-11 items-end gap-2 pb-1 text-xs font-semibold text-fg">
              <input
                type="checkbox"
                checked={pro.duoShowGuides}
                onChange={(e) => pro.setDuoShowGuides(e.target.checked)}
                className="size-4 accent-accent"
              />
              3D 얼굴·상체 표면 가이드 표시
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={() => pro.renderAndOptionallyCommitDuo(false)}>
              2인 구도·상호 그림자 미리보기 (₩0)
            </button>
            <button type="button" disabled={pipe.locked} className={BTN_PRIMARY} onClick={() => pro.renderAndOptionallyCommitDuo(true)}>
              2인 3D → 2D 레이어 삽입
            </button>
          </div>
          {pro.duoPreviewUrl ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel p-2">
              <img src={pro.duoPreviewUrl} alt="2인 3D 상호작용 및 상호 그림자 미리보기" className="h-36 w-28 rounded border border-line bg-[#FAF8F3] object-contain" />
              {pro.duoSummary ? <p role="status" className="text-xs text-fg-2">{pro.duoSummary}</p> : null}
            </div>
          ) : null}
        </div>

        <div className="space-y-2 border-t border-line pt-3">
          <h4 className="text-xs font-bold text-fg">2D 퍼펫 변형 · 틈새 채우기 · 선화·명암 톤 변환 (LT 스크린톤)</h4>
          {pro.sourceError ? <p className="text-xs text-fg-2">{pro.sourceError}</p> : null}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>퍼펫 동작 프리셋</span>
              <select
                aria-label="퍼펫 동작 프리셋"
                value={pro.puppetBend}
                className={SELECT}
                onChange={(e) => {
                  const v = PUPPET_BENDS.find((id) => id === e.target.value);
                  if (v) pro.setPuppetBend(v);
                }}
              >
                {PUPPET_BENDS.map((id) => (
                  <option key={id} value={id}>{PUPPET_QUICK_BEND_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2 tabular-nums">
              <span>선 틈새 닫기 {pro.gapClosePx}px · 트랩 {pro.expandTrapPx}px</span>
              <input
                type="range"
                aria-label="선 틈새 닫기"
                min={0}
                max={8}
                step={1}
                value={pro.gapClosePx}
                onChange={(e) => pro.setGapClosePx(Number(e.target.value))}
                className="min-h-11 w-full accent-accent"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>명암 톤 패턴 · LT 스크린톤 (망점 밀도 {pro.ltLpi} LPI)</span>
              <select
                aria-label="스크린톤 패턴"
                value={pro.ltPattern}
                className={SELECT}
                onChange={(e) => {
                  const v = SCREENTONE_PATTERN_IDS.find((id: ScreentonePatternId) => id === e.target.value);
                  if (v) pro.setLtPattern(v);
                }}
              >
                {SCREENTONE_PATTERN_IDS.map((id) => (
                  <option key={id} value={id}>{SCREENTONE_PATTERN_LABELS[id]}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pipe.locked || Boolean(pro.sourceError)} className={BTN} onClick={pro.runPuppetWarpCommit}>
              2D 퍼펫 변형 삽입 (₩0)
            </button>
            <button type="button" disabled={pipe.locked || Boolean(pro.sourceError)} className={BTN} onClick={pro.runGapCloseFillCommit}>
              참조 선화 틈새 채우기 삽입 (₩0)
            </button>
            <button type="button" disabled={pipe.locked || Boolean(pro.sourceError)} className={BTN_PRIMARY} onClick={pro.runLtScreentoneCommit}>
              선화·명암 톤 — LT 선화·스크린톤 {pro.ltLevels}층 삽입 (₩0)
            </button>
          </div>
          {pro.ltPreviewUrl ? (
            <img src={pro.ltPreviewUrl} alt="LT 스크린톤 명암 미리보기" className="h-32 w-24 rounded-lg border border-line bg-[#FAF8F3] object-contain p-1" />
          ) : null}
        </div>
      </div>
    </details>
  );
}
