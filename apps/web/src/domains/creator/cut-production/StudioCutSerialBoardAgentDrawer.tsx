import { useState } from "react";

import {
  PRODUCTION_TRACK_IDS,
  PRODUCTION_TRACK_LABELS,
  SERIAL_EPISODE_STAGE_LABELS,
  type ProductionTrackId,
} from "./serial-production-agent-and-qa-engine";

import type { useStudioCutSerialBoardAndAgentActions } from "./useStudioCutSerialBoardAndAgentActions";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const INPUT = "min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function StudioCutSerialBoardAgentDrawer({
  serialAgent,
}: {
  readonly serialAgent: ReturnType<typeof useStudioCutSerialBoardAndAgentActions>;
}) {
  const [episodeDraft, setEpisodeDraft] = useState<string | null>(null);
  const result = serialAgent.agentResult;
  const imported = serialAgent.importedWorldview;
  const displayedEpisodeNumber = episodeDraft ?? String(serialAgent.episodeNumber);

  return (
    <details className="group rounded-xl border border-line bg-card/60 p-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="inline-block shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none">▾</span>
          <span className="min-w-0 [word-break:keep-all]">6. 연재 회차 관리 · 기업 공정 검수 &amp; 자율 에이전트</span>
        </span>
        <span className="shrink-0 rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
          {PRODUCTION_TRACK_LABELS[serialAgent.trackId]} · {serialAgent.episodes.length}화
        </span>
      </summary>

      <div className="mt-3 space-y-4 border-t border-line pt-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold text-fg-2 sm:col-span-2">
            <span>제작 공정 트랙</span>
            <select
              aria-label="제작 공정 트랙 선택"
              value={serialAgent.trackId}
              onChange={(event) => {
                const next = PRODUCTION_TRACK_IDS.find((id: ProductionTrackId) => id === event.target.value);
                if (next) serialAgent.setTrackId(next);
              }}
              className={INPUT}
            >
              {PRODUCTION_TRACK_IDS.map((id) => (
                <option key={id} value={id}>
                  {PRODUCTION_TRACK_LABELS[id]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              disabled={serialAgent.boardBusy}
              className={`${BTN_PRIMARY} w-full`}
              onClick={() => void serialAgent.runAutonomousAgent()}
            >
              {serialAgent.boardBusy ? "처리 중…" : "자율 제작 에이전트 일괄 실행 (₩0)"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN} onClick={() => void serialAgent.downloadDeliverableMarkdown()}>
            납품 시트 마크다운 내려받기
          </button>
          <button type="button" className={BTN} onClick={() => void serialAgent.downloadDeliverableJson()}>
            납품 시트 JSON 내려받기
          </button>
          <button type="button" className={BTN} onClick={serialAgent.downloadSharedWorldviewJson}>
            세계관 JSON 내보내기
          </button>
          <label className={`${BTN} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent`}>
            세계관 JSON 가져오기
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.currentTarget.value = "";
                if (file) void serialAgent.importSharedWorldviewFile(file);
              }}
            />
          </label>
        </div>

        {imported ? (
          <div className="space-y-1.5 rounded-xl border border-line bg-panel p-3 text-xs" aria-label="불러온 세계관 바이블 요약">
            <p className="font-bold text-fg [word-break:keep-all]">
              공유 세계관 적용됨: {imported.titleKo} ({imported.inferredEraKo})
            </p>
            <p className="text-fg-2 [word-break:keep-all] tabular-nums">
              인물 {imported.characters.length}명 · 규칙 {imported.worldRules.length}건
              {imported.soundtrackCueKo ? ` · 음향 큐: ${imported.soundtrackCueKo}` : ""}
            </p>
            {imported.stylePaletteHexes.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5" aria-label="불러온 세계관 팔레트">
                {imported.stylePaletteHexes.slice(0, 8).map((hex) => (
                  <span key={hex} className="inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-0.5 tabular-nums">
                    <span className="size-3 rounded-sm border border-line" style={{ backgroundColor: hex }} />
                    {hex}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div aria-live="polite">
          <p className="text-xs text-fg-2 [word-break:keep-all]">자동 원고·제작안 검수이며 실제 작화·납품 완료를 뜻하지 않아요.</p>
          {result ? (
            <div className="space-y-2 rounded-xl border border-line bg-panel p-3">
              {serialAgent.isAgentResultStale ? (
                <p className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                  입력이 바뀌어 이전 검수 결과예요. 다시 실행하면 최신 기준으로 갱신돼요.
                </p>
              ) : null}
              <p className="text-xs font-bold text-fg [word-break:keep-all] tabular-nums">{result.summaryKo}</p>
              <ul className="space-y-1 text-xs text-fg-2">
                {result.steps.map((step) => (
                  <li key={step.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5">
                    <span className="font-semibold text-fg [word-break:keep-all]">{step.labelKo}</span>
                    <span className="[word-break:keep-all] tabular-nums">{step.status === "done" ? "완료" : "점검 필요"} · {step.detailKo}</span>
                  </li>
                ))}
              </ul>
              {result.qaReport.findings.length > 0 ? (
                <div className="space-y-1 pt-1 text-xs">
                  <p className="font-semibold text-fg">검수 지적 사항</p>
                  {result.qaReport.findings.map((finding) => (
                    <p key={finding.code} className="text-fg-2 [word-break:keep-all]">
                      · [{finding.severity === "blocker" ? "차단" : finding.severity === "warn" ? "주의" : "안내"}] {finding.messageKo}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-fg">연재 회차 보드 (이 기기에 자동 보관)</h4>
            <span className="text-xs text-fg-2 tabular-nums">총 {serialAgent.episodes.length}화</span>
          </div>
          {serialAgent.boardLoadError ? (
            <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-2 text-xs text-fg [word-break:keep-all]">
              {serialAgent.boardLoadError}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>회차 번호</span>
              <input
                type="number"
                min={1}
                max={9999}
                aria-label="회차 번호"
                value={displayedEpisodeNumber}
                onChange={(e) => {
                  const raw = e.target.value;
                  serialAgent.markFormDirty();
                  setEpisodeDraft(raw);
                  if (raw.trim() !== "") {
                    const parsed = Math.round(Number(raw));
                    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 9999) {
                      serialAgent.setEpisodeNumber(parsed);
                    }
                  }
                }}
                onBlur={() => {
                  if (episodeDraft === null) return;
                  const raw = episodeDraft.trim();
                  const parsed = raw === "" ? NaN : Math.round(Number(raw));
                  const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(9999, parsed)) : 1;
                  serialAgent.setEpisodeNumber(clamped);
                  setEpisodeDraft(null);
                }}
                className={`${INPUT} tabular-nums`}
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>회차 제목</span>
              <input
                type="text"
                aria-label="회차 제목"
                value={serialAgent.episodeTitle}
                onChange={(e) => serialAgent.setEpisodeTitle(e.target.value)}
                className={INPUT}
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>마감일</span>
              <input
                type="date"
                aria-label="회차 마감일"
                value={serialAgent.dueDateIso}
                onChange={(e) => serialAgent.setDueDateIso(e.target.value)}
                className={`${INPUT} tabular-nums`}
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-fg-2">
              <span>담당 역할</span>
              <input
                type="text"
                aria-label="담당 역할"
                value={serialAgent.assignedRoleKo}
                onChange={(e) => serialAgent.setAssignedRoleKo(e.target.value)}
                className={INPUT}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={serialAgent.boardBusy}
              className={`${BTN} w-full sm:w-auto`}
              onClick={() => void serialAgent.saveCurrentEpisodeToBoard()}
            >
              {serialAgent.isDuplicateEpisode ? "회차 정보 덮어쓰기" : "회차 보드에 추가"}
            </button>
            {serialAgent.matchingEpisode ? (
              <button
                type="button"
                disabled={serialAgent.boardBusy}
                className={`${BTN} w-full sm:w-auto`}
                onClick={() => {
                  setEpisodeDraft(null);
                  serialAgent.loadEpisodeIntoForm(serialAgent.matchingEpisode!);
                }}
              >
                기존 회차 불러오기
              </button>
            ) : null}
          </div>

          {serialAgent.episodes.length === 0 ? (
            <p className="text-xs text-fg-2 [word-break:keep-all]">아직 등록된 연재 회차가 없어요. 자율 제작 에이전트를 실행하거나 회차를 추가해 보세요.</p>
          ) : (
            <ul className="space-y-2" aria-label="저장된 연재 회차 목록">
              {serialAgent.episodes.map((ep) => (
                <li key={ep.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card p-2.5 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-bold text-fg [word-break:keep-all] tabular-nums">
                      {ep.episodeNumber}화 · {ep.titleKo}
                    </p>
                    <p className="text-fg-2 [word-break:keep-all] tabular-nums">
                      {PRODUCTION_TRACK_LABELS[ep.trackId]} · {SERIAL_EPISODE_STAGE_LABELS[ep.stage]} · {ep.cutCount}컷 · 자동 검수 {ep.qaScore}점
                      {ep.dueDateIso ? ` · 마감 ${ep.dueDateIso}` : ""} · {ep.assignedRoleKo}
                    </p>
                    <p className="text-fg-2 [word-break:keep-all]">
                      {ep.qaStatus === "ready" ? "자동 제작안 검수 통과" : ep.qaStatus === "blocked" ? "자동 검수 보완 필요" : "자동 검수 미확인"}
                      {" · 실제 제작 완료와 별개"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-label={`${ep.episodeNumber}화 ${ep.titleKo} 불러오기`}
                      disabled={serialAgent.boardBusy}
                      className={BTN}
                      onClick={() => {
                        setEpisodeDraft(null);
                        serialAgent.loadEpisodeIntoForm(ep);
                      }}
                    >
                      불러오기
                    </button>
                    <button
                      type="button"
                      aria-label={`${ep.episodeNumber}화 ${ep.titleKo} 다음 단계`}
                      disabled={serialAgent.boardBusy || ep.stage === "qa-ready"}
                      className={BTN}
                      onClick={() => void serialAgent.advanceEpisodeStage(ep.id)}
                    >
                      다음 단계
                    </button>
                    <button
                      type="button"
                      aria-label={`${ep.episodeNumber}화 ${ep.titleKo} 삭제`}
                      disabled={serialAgent.boardBusy}
                      className={BTN}
                      onClick={() => void serialAgent.deleteEpisode(ep.id)}
                    >
                      삭제
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </details>
  );
}
