import { CUT_STAMP_KIND_LABELS, type CutStampKind } from "./cut-gesture-region-tools";
import {
  CUT_PARALLAX_PRESET_LABELS,
  CUT_TARGET_LOCALE_LABELS,
  type CutParallaxCameraPreset,
  type CutTargetLocale,
} from "./cut-localization-motion-bridge";

import type { useStudioCutDirectorActions } from "./useStudioCutDirectorActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const BTN = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const STAMP_KINDS: readonly CutStampKind[] = ["korean-crowd", "cafe-props", "street-props", "school-props"];
const TARGET_LOCALES: readonly CutTargetLocale[] = ["en", "ja", "zh", "es"];
const PARALLAX_PRESETS: readonly CutParallaxCameraPreset[] = ["push-in", "pan-reveal", "dramatic-tilt", "float-idle"];

export function StudioCutProductionAssetDrawerSection({
  pipe,
  director,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly director: ReturnType<typeof useStudioCutDirectorActions>;
}) {
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">3. 내 작품 에셋 서랍 (이 기기에 저장)</h3>
            <p className="text-xs text-fg-2 [word-break:keep-all]">화풍 DNA와 대표 팔레트를 이 기기의 SQLite 저장소에 최대 24개까지 저장해요. 팀과 공유되지 않으며, 서랍에서 복원한 항목은 원화 권리 확인 필요 상태로 적용돼요.</p>
          </div>
          <button type="button" disabled={!pipe.extractedDna || director.drawerBusy} className={BTN} onClick={director.saveCurrentDnaToDrawer}>
            현재 DNA 서랍에 저장
          </button>
        </div>
        {director.drawerError ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
            <p role="alert">{director.drawerError}</p>
            <button type="button" className={BTN} disabled={director.drawerBusy} onClick={director.retryDrawerLoad}>서랍 다시 읽기</button>
          </div>
        ) : null}
        {director.drawerBusy ? <p role="status" className="text-xs text-fg-2">에셋 서랍 처리 중…</p> : null}
        {director.drawerEntries.length === 0 ? (!director.drawerError && !director.drawerBusy ? (
          <p className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2">
            아직 저장된 항목이 없어요. 위에서 샘플 컷이나 연재 컷을 분석한 뒤 저장해 보세요.
          </p>
        ) : null) : (
          <ul className="space-y-2">
            {director.drawerEntries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2.5 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold text-fg">{entry.labelKo}</p>
                  <div className="flex flex-wrap items-center gap-1">
                    {entry.paletteHexes.slice(0, 5).map((hex, idx) => (
                      <span key={`${entry.id}-${hex}-${idx}`} className="size-3.5 rounded-sm border border-line" style={{ backgroundColor: hex }} title={hex} />
                    ))}
                    <span className="ml-1 text-fg-2 tabular-nums">선 {entry.lineWeightPx.toFixed(1)}px</span>
                    <span className="ml-1 rounded-md border border-bad/40 bg-bad/10 px-1.5 py-0.5 text-xs font-semibold text-fg [word-break:keep-all]">원화 권리 확인 필요</span>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" aria-label={`${entry.labelKo} 적용`} className={BTN} onClick={() => director.applyDrawerEntry(entry)}>적용</button>
                  <button type="button" aria-label={`${entry.labelKo} 삭제`} disabled={director.drawerBusy} className={BTN} onClick={() => director.removeDrawerEntry(entry.id)}>삭제</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">4. 지정 영역 부분 선화 정리 · 원근 군중·소품 스탬프</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>스탬프 종류</span>
            <select
              value={director.stampKind}
              onChange={(e) => {
                const next = STAMP_KINDS.find((k) => k === e.target.value);
                if (next) director.setStampKind(next);
              }}
              className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
            >
              {STAMP_KINDS.map((kind) => (
                <option key={kind} value={kind}>{CUT_STAMP_KIND_LABELS[kind]}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2 text-xs text-fg-2 tabular-nums">
            <label className="space-y-1">
              <span>상단 {Math.round(director.region.y0 * 100)}%</span>
              <input type="range" min={0} max={0.9} step={0.02} value={director.region.y0} className="min-h-11 w-full accent-accent"
                onChange={(e) => {
                  const nextY0 = Number(e.target.value);
                  director.setRegion((prev) => ({ ...prev, y0: Math.min(nextY0, prev.y1 - 0.08) }));
                }} />
            </label>
            <label className="space-y-1">
              <span>하단 {Math.round(director.region.y1 * 100)}%</span>
              <input type="range" min={0.1} max={1} step={0.02} value={director.region.y1} className="min-h-11 w-full accent-accent"
                onChange={(e) => {
                  const nextY1 = Number(e.target.value);
                  director.setRegion((prev) => ({ ...prev, y1: Math.max(nextY1, prev.y0 + 0.08) }));
                }} />
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pipe.locked} className={BTN} onClick={director.runPartialRegionCleanInk}>
            영역 부분 선화 정리
          </button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={director.runRegionCrowdPropStamp}>
            원근 군중·소품 배치
          </button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">5. 다국어 말풍선 보정 · 2.5D 패럴랙스 모션 명세</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>목표 언어</span>
              <select
                value={director.targetLocale}
                onChange={(e) => {
                  const next = TARGET_LOCALES.find((l) => l === e.target.value);
                  if (next) director.setTargetLocale(next);
                }}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                {TARGET_LOCALES.map((loc) => (
                  <option key={loc} value={loc}>{CUT_TARGET_LOCALE_LABELS[loc]}</option>
                ))}
              </select>
            </label>
            <p className="text-xs text-fg-2 tabular-nums">
              점검 말풍선 {director.localizationPlan.items.length}개 · 넘침 위험 {director.localizationPlan.overflowRiskCount}개
            </p>
            <button type="button" disabled={pipe.locked} className={BTN} onClick={director.runBalloonLocalizationApply}>
              말풍선 안전 글자 크기 보정
            </button>
          </div>
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-semibold text-fg-2">
              <span>패럴랙스 카메라 무브</span>
              <select
                value={director.parallaxPreset}
                onChange={(e) => {
                  const next = PARALLAX_PRESETS.find((p) => p === e.target.value);
                  if (next) director.setParallaxPreset(next);
                }}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                {PARALLAX_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>{CUT_PARALLAX_PRESET_LABELS[preset]}</option>
                ))}
              </select>
            </label>
            <button type="button" className={BTN} onClick={director.downloadParallaxMotionRig}>
              2.5D 모션 JSON 내려받기
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
