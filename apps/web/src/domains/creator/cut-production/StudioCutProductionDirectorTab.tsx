import {
  CUT_TIME_OF_DAY_IDS,
  CUT_TIME_OF_DAY_PRESETS,
  GENRE_FX_PRESET_IDS,
  GENRE_FX_PRESETS,
  KOREAN_SFX_SUGGESTIONS,
} from "./cut-genre-fx-and-gesture-engine";

import type { useStudioCutDirectorActions } from "./useStudioCutDirectorActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;

export function StudioCutProductionDirectorTab({
  pipe,
  director,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly director: ReturnType<typeof useStudioCutDirectorActions>;
}) {
  const killerCount = director.killerCandidates.filter((c) => c.isKiller).length;
  const activeOptionCount = (director.applyBounceLight ? 1 : 0) + (director.colorDots.length > 0 ? 1 : 0);

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">1. 한 줄 상황 → 5컷 연출 구성 · 다음 컷 3갈래 제안</h3>
          {director.speechSupported ? (
            <button type="button" className={BTN} aria-pressed={director.listening} onClick={director.toggleVoiceBrief}>
              {director.listening ? "음성 인식 중지" : "음성으로 상황 입력"}
            </button>
          ) : null}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            aria-label="한 줄 장면 설명"
            value={director.sceneBrief}
            onChange={(e) => director.setSceneBrief(e.target.value)}
            className="min-h-11 flex-1 rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
          <button
            type="button"
            disabled={pipe.locked}
            className={BTN_PRIMARY}
            onClick={director.runFiveCutComposer}
          >
            5컷 장면 구성 삽입
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {director.nextCutBranches.map((branch) => (
            <button
              key={branch.id}
              type="button"
              disabled={pipe.locked}
              onClick={() => director.applyNextCutBranch(branch)}
              className="flex min-h-11 flex-col items-start gap-1 rounded-xl border border-line bg-panel p-2.5 text-left transition-[border-color,background-color] duration-150 hover:bg-raised motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            >
              <span className="text-xs font-bold text-fg">{branch.kindLabelKo}</span>
              <span className="text-xs text-fg-2 [word-break:keep-all]">{branch.cameraHintKo}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">2. 대화 핑퐁 분할 · 3연속 액션 · 킬러 컷 리듬</h3>
        <label className="block space-y-1 text-xs font-semibold text-fg-2">
          <span>대사 목록 (화자: 대사)</span>
          <textarea
            rows={3}
            value={director.dialogueScript}
            onChange={(e) => director.setDialogueScript(e.target.value)}
            className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pipe.locked} className={BTN} onClick={director.runDialoguePingPong}>
            180° 대화 핑퐁 삽입
          </button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={director.runActionSequenceSplit}>
            3연속 액션 시퀀스 분할
          </button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={director.runKillerCutScrollRhythm}>
            킬러 컷 스크롤 리듬 ({killerCount}개)
          </button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <h3 className="text-sm font-bold text-fg">3. 장르별 특수효과 · 한국어 효과음 · 시간대 스냅</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>장르 특수효과 팩</span>
            <select
              value={director.selectedGenreFx}
              onChange={(e) => {
                const next = GENRE_FX_PRESET_IDS.find((id) => id === e.target.value);
                if (next) director.setSelectedGenreFx(next);
              }}
              className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
            >
              {GENRE_FX_PRESET_IDS.map((id) => (
                <option key={id} value={id}>{GENRE_FX_PRESETS[id].labelKo} ({GENRE_FX_PRESETS[id].defaultSfxText})</option>
              ))}
            </select>
          </label>
          <div className="space-y-1 text-xs font-semibold text-fg-2">
            <span>시간대 광원 1클릭 스냅</span>
            <div className="grid grid-cols-2 gap-1.5">
              {CUT_TIME_OF_DAY_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={pipe.locked}
                  aria-pressed={director.timeOfDay === id}
                  onClick={() => director.applyTimeOfDaySnap(id)}
                  className={`${BTN} text-xs ${director.timeOfDay === id ? "border-accent bg-accent/10" : ""}`}
                >
                  {CUT_TIME_OF_DAY_PRESETS[id].labelKo}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pipe.locked}
            className={BTN_PRIMARY}
            onClick={director.applyGenreVfxAndSfx}
          >
            효과 · 반사광 · 효과음 삽입
          </button>
          <button type="button" disabled={pipe.locked} className={BTN} onClick={director.applyColorDotsHint}>
            3-점 색 지정 자동 채색
          </button>
        </div>

        <details className="rounded-lg border border-line bg-panel p-2.5">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent">
            <span>반사광·바람·3-점 색상 세부 조절</span>
            <span className="rounded-md border border-line bg-card px-2 py-0.5 tabular-nums">활성 {activeOptionCount}</span>
          </summary>
          <div className="mt-2 space-y-3 pt-2 text-xs">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-fg">
              <input
                type="checkbox"
                checked={director.applyBounceLight}
                onChange={(e) => director.setApplyBounceLight(e.target.checked)}
                className="size-4 accent-accent"
              />
              발광 반사광과 림라이트를 인물 명암에 함께 굽기
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-fg-2 tabular-nums">
                <span>효과 강도 {Math.round(director.fxIntensity * 100)}%</span>
                <input type="range" min={0.2} max={1.4} step={0.05} value={director.fxIntensity} className="min-h-11 w-full accent-accent"
                  onChange={(e) => director.setFxIntensity(Number(e.target.value))} />
              </label>
              <label className="space-y-1 text-fg-2 tabular-nums">
                <span>바람·광원 방향 {director.windDeg}°</span>
                <input type="range" min={-180} max={180} step={2} value={director.windDeg} className="min-h-11 w-full accent-accent"
                  onChange={(e) => director.setWindDeg(Number(e.target.value))} />
              </label>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {director.colorDots.map((dot, idx) => (
                <label key={`${idx}-${dot.xRatio}-${dot.yRatio}`} className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-fg">
                  <span>{idx === 0 ? "머리" : idx === 1 ? "상의" : "하의"}</span>
                  <input
                    type="color"
                    aria-label={`${idx === 0 ? "머리" : idx === 1 ? "상의" : "하의"} 색 점`}
                    value={dot.hex}
                    onChange={(e) => {
                      const hex = e.target.value;
                      director.setColorDots((prev) => prev.map((item, i) => (i === idx ? { ...item, hex } : item)));
                    }}
                    className="h-11 w-11 cursor-pointer rounded border border-line focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </label>
              ))}
            </div>
            <p className="text-fg-2">효과음 프리셋: {KOREAN_SFX_SUGGESTIONS.map((s) => s.text).join(" · ")}</p>
          </div>
        </details>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">4. 저장 전 빨간 핀 점검 · 회차 호흡 분석</h3>
          <span className="rounded-md border border-line bg-panel px-2 py-1 text-xs font-semibold tabular-nums">
            호흡 {director.pacingReport.pacingScore}점 · 엔딩 훅 {director.pacingReport.cliffhangerScore}점
          </span>
        </div>
        {director.pacingReport.recommendationsKo.length > 0 ? (
          <p className="text-xs text-fg-2">{director.pacingReport.recommendationsKo[0]}</p>
        ) : null}
        {director.redPinIssues.length === 0 ? (
          <p className="rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg">
            발견된 빨간 핀 문제가 없어요.
          </p>
        ) : (
          <ul className="space-y-2">
            {director.redPinIssues.map((issue) => (
              <li key={issue.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2.5 text-xs">
                <span className="min-w-0 flex-1 text-fg">
                  <strong className={issue.severity === "critical" ? "text-bad" : "text-fg"}>
                    {issue.severity === "critical" ? "[필수] " : "[권장] "}
                  </strong>
                  {issue.messageKo}
                </span>
                <button type="button" disabled={pipe.locked} className={BTN} onClick={() => director.fixRedPinIssue(issue)}>
                  {issue.fixActionLabelKo}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
