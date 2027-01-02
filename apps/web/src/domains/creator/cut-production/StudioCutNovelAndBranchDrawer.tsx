import type { useStudioCutNovelAndMotionBookActions } from "./useStudioCutNovelAndMotionBookActions";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const SELECT = "min-h-11 rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

export function StudioCutNovelAndBranchDrawer({
  storyFlow,
}: {
  readonly storyFlow: ReturnType<typeof useStudioCutNovelAndMotionBookActions>;
}) {
  const episodeCount = storyFlow.novelResult?.episodes.length ?? 0;
  const branchCount = storyFlow.branchOptions.length;

  return (
    <details className="group rounded-xl border border-line bg-card/60 p-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="inline-block shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none">▾</span>
          <span className="min-w-0">5. 소설 회차 웹툰화 · 멀티 분기 시나리오 제안</span>
        </span>
        <span className="shrink-0 rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
          회차 {episodeCount}화 · 분기 {branchCount}갈래
        </span>
      </summary>

      <div className="mt-3 space-y-4 border-t border-line pt-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-fg">소설 원고 → 연재 회차 단위 웹툰 콘티 분할 (₩0 로컬)</h4>
            <label className="flex items-center gap-2 text-xs font-semibold text-fg-2">
              <span className="shrink-0">회당 기준 컷</span>
              <select
                aria-label="회당 기준 컷 수"
                value={storyFlow.cutsPerEpisode}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v === 4 || v === 6 || v === 8 || v === 10) storyFlow.setCutsPerEpisode(v);
                }}
                className={`${SELECT} w-24`}
              >
                <option value={4}>4컷</option>
                <option value={6}>6컷</option>
                <option value={8}>8컷</option>
                <option value={10}>10컷</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1 text-xs font-semibold text-fg-2">
            <span>웹소설 본문 입력 (편집 가능한 예시)</span>
            <textarea
              rows={5}
              aria-label="소설 본문 입력"
              value={storyFlow.novelText}
              onChange={(e) => storyFlow.setNovelText(e.target.value)}
              className="w-full rounded-lg border border-line bg-card p-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_PRIMARY} onClick={storyFlow.runNovelEpisodeSplit}>
              소설 회차별 웹툰화 실행 (₩0)
            </button>
          </div>

          {storyFlow.novelResult && storyFlow.novelResult.episodes.length > 0 ? (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {storyFlow.novelResult.episodes.map((ep) => (
                <li key={ep.episodeNumber} className="space-y-2 rounded-lg border border-line bg-panel p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-fg">{ep.titleKo}</span>
                    <span className="rounded border border-line bg-card px-1.5 py-0.5 text-fg-2 tabular-nums">
                      {ep.cutCount}컷 · 훅 {ep.cliffhangerScore}점
                    </span>
                  </div>
                  <p className="text-fg-2 [word-break:keep-all]">{ep.cliffhangerHookKo}</p>
                  <p className="text-fg-2 tabular-nums">
                    등장: {ep.characters.length > 0 ? ep.characters.join(", ") : "내레이션 중심"} · 예상 스크롤 {ep.estimatedScrollSec}초
                  </p>
                  <button
                    type="button"
                    className={`${BTN} w-full`}
                    onClick={() => storyFlow.loadEpisodeIntoScript(ep.episodeNumber)}
                  >
                    이 회차 대본에 불러오기
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="space-y-2 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-fg">단방향 대본 → 3갈래 멀티 분기 시나리오 제안 (₩0 로컬)</h4>
            <button type="button" className={BTN} onClick={storyFlow.generateMultiBranches}>
              3갈래 분기 시나리오 제안 (₩0)
            </button>
          </div>

          {storyFlow.branchOptions.length > 0 ? (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {storyFlow.branchOptions.map((branch) => (
                <li key={branch.id} className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-panel p-2.5 text-xs">
                  <div className="space-y-1">
                    <p className="font-bold text-fg">{branch.toneLabelKo}</p>
                    <p className="font-semibold text-fg [word-break:keep-all]">선택: {branch.choiceLabelKo}</p>
                    <p className="text-fg-2 [word-break:keep-all]">{branch.summaryKo}</p>
                    <p className="text-fg-2 tabular-nums">컷 범위: [컷 {branch.startCutNumber}~{branch.endCutNumber}]</p>
                  </div>
                  <button
                    type="button"
                    className={`${BTN} w-full`}
                    onClick={() => storyFlow.applyBranchToScript(branch.id)}
                  >
                    이 분기 대본에 이어붙이기
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-fg-2">위 버튼을 누르면 현재 대본 마지막 컷 번호 다음부터 이어지는 3갈래 선택지가 생성돼요.</p>
          )}
        </div>
      </div>
    </details>
  );
}
