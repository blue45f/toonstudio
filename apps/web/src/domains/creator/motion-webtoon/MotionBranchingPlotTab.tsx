/**
 * 독자 참여형 분기 플롯 플래너 & 선택 시뮬레이터 탭.
 */

import { AlertTriangle, BookOpen, Check, CheckCircle2, Download, ExternalLink, Link2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type JSX } from "react";

import { copyText } from "@/shared/lib/copy-text";
import {
  fromMotionPlot,
  saveMotionPlotHandoff,
  toCuttoonGraph,
} from "../branching-cuttoon/branching-narrative-adapter";
import { serializeBranchingCuttoon } from "../branching-cuttoon/model";
import {
  sanitizeReaderGraphId,
  saveLocalBranchingPreviewDraft,
} from "../branching-reader/branching-reader-storage";

import {
  addCliffhangerChoice,
  bindCliffhangerCut,
  removeCliffhangerChoice,
  updateCliffhangerChoice,
  type BranchingGraphValidation,
  type BranchingPlotGraph,
} from "./motion-interactive-director";
import { MOTION_SCENE_MOOD_LABELS } from "./motion-webtoon-labels";
import { MOTION_SCENE_MOODS, type MotionEpisode, type MotionSceneMood } from "./motion-webtoon-model";

export interface MotionBranchingPlotTabProps {
  readonly isKo: boolean;
  readonly episode: MotionEpisode;
  readonly branchingGraph: BranchingPlotGraph;
  readonly dagValidation: BranchingGraphValidation;
  readonly simPath: readonly string[];
  readonly btnClass: string;
  readonly onUpdateGraph: (updater: (prev: BranchingPlotGraph) => BranchingPlotGraph) => void;
  readonly onResetGraph: () => void;
  readonly onSelectSimTarget: (targetNodeId: string) => void;
  readonly onRestartSim: () => void;
  readonly onDownloadFile: (content: string, fileName: string, mimeType: string, ko: string, en: string) => void;
}

export function MotionBranchingPlotTab(props: MotionBranchingPlotTabProps): JSX.Element | null {
  const { isKo, episode, branchingGraph, dagValidation, simPath, btnClass } = props;
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const [readerLinkCopied, setReaderLinkCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);
  const cliffNode = branchingGraph.nodes.find((node) => node.id === branchingGraph.cliffhangerNodeId);
  if (!cliffNode) return null;

  const readerGraphId = sanitizeReaderGraphId(episode.id || branchingGraph.episodeId || "draft-main");
  const readerPreviewPath = `/read/branching/${encodeURIComponent(readerGraphId)}?preview=local`;

  const savePreviewAndOpenReader = (): void => {
    const unified = fromMotionPlot(branchingGraph);
    saveLocalBranchingPreviewDraft(
      typeof window !== "undefined" ? window.localStorage : null,
      readerGraphId,
      unified,
    );
    if (typeof window !== "undefined") {
      window.location.assign(readerPreviewPath);
    }
  };

  const savePreviewAndCopyReaderLink = async (): Promise<void> => {
    const unified = fromMotionPlot(branchingGraph);
    saveLocalBranchingPreviewDraft(
      typeof window !== "undefined" ? window.localStorage : null,
      readerGraphId,
      unified,
    );
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const ok = await copyText(`${origin}${readerPreviewPath}`);
    if (ok) {
      setReaderLinkCopied(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setReaderLinkCopied(false);
      }, 2200);
    }
  };

  const simCurrentId = simPath.at(-1) ?? branchingGraph.rootNodeId;
  const simCurrentNode =
    branchingGraph.nodes.find((node) => node.id === simCurrentId)
    ?? branchingGraph.nodes.find((node) => node.id === branchingGraph.rootNodeId)
    ?? branchingGraph.nodes[0];

  return (
    <div
      role="tabpanel"
      id="director-tabpanel-branching"
      aria-labelledby="director-tab-branching"
      data-testid="director-tabpanel-branching"
      className="space-y-3"
    >
      <div className="atelier-surface-card ink-frame flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="branching-dag-health-badge"
            className={
              dagValidation.valid
                ? "inline-flex items-center gap-1.5 rounded-lg bg-good-soft px-3 py-1.5 text-xs font-semibold text-good"
                : "inline-flex items-center gap-1.5 rounded-lg bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warn"
            }
          >
            {dagValidation.valid ? <CheckCircle2 size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
            {dagValidation.valid
              ? pick("순환·끊김 없음", "No cycles or dead ends")
              : pick(`DAG 점검 필요 (${dagValidation.issues.length}건)`, `DAG issues (${dagValidation.issues.length})`)}
          </span>
          <span className="font-mono text-xs text-fg-2 tabular-nums">
            {pick(
              `선택지 ${cliffNode.choices.length}개 · 도달 엔딩 ${dagValidation.reachableEndingIds.length}개`,
              `${cliffNode.choices.length} choices · ${dagValidation.reachableEndingIds.length} reachable endings`,
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
            <span>{pick("분기 컷", "Cliffhanger Cut")}</span>
            <select
              data-testid="branching-cut-select"
              value={cliffNode.cutId ?? ""}
              onChange={(event) =>
                props.onUpdateGraph((prev) => bindCliffhangerCut(prev, event.target.value || null))
              }
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {episode.cuts.map((cut, idx) => (
                <option key={cut.id} value={cut.id}>
                  {pick(`컷 ${idx + 1}: ${cut.altKo || cut.id}`, `Cut ${idx + 1}: ${cut.altEn || cut.id}`)}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            data-testid="branching-add-choice"
            disabled={cliffNode.choices.length >= 3}
            onClick={() => props.onUpdateGraph((prev) => addCliffhangerChoice(prev))}
            className={`${btnClass} border border-line bg-card text-fg disabled:opacity-45`}
          >
            <Plus size={14} aria-hidden="true" />
            {pick("선택지 추가", "Add Choice")}
          </button>
          <button
            type="button"
            data-testid="branching-reset"
            onClick={props.onResetGraph}
            className={`${btnClass} border border-line bg-card text-fg-2 hover:text-fg`}
          >
            <RotateCcw size={14} aria-hidden="true" />
            {pick("기본 복원", "Reset")}
          </button>
        </div>
      </div>

      {!dagValidation.valid && (
        <ul
          role="alert"
          data-testid="branching-dag-issues"
          className="space-y-1 rounded-xl border border-warn/35 bg-warning-soft p-3 text-xs text-warn [word-break:keep-all]"
        >
          {dagValidation.issues.map((issue, idx) => (
            <li key={`${issue.code}-${issue.nodeId}-${idx}`}>• {pick(issue.messageKo, issue.messageEn)}</li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 lg:grid-cols-2" data-ink-stagger="panel">
        <div className="atelier-surface-card ink-frame space-y-2 rounded-xl border border-line bg-card p-3.5">
          <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
            {pick("클리프행어 선택지 편집 (2~3개)", "Edit Cliffhanger Choices (2–3)")}
          </h3>
          {cliffNode.choices.map((choice, idx) => (
            <div key={choice.id} className="ink-frame space-y-2 rounded-lg border border-line bg-panel p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-fg-2 tabular-nums">#{idx + 1}</span>
                <input
                  type="text"
                  aria-label={pick(`선택지 ${idx + 1} 문구`, `Choice ${idx + 1} label`)}
                  data-testid={`branching-choice-input-${idx}`}
                  value={isKo ? choice.labelKo : choice.labelEn}
                  onChange={(event) => {
                    const value = event.target.value;
                    props.onUpdateGraph((prev) =>
                      updateCliffhangerChoice(
                        prev,
                        choice.id,
                        isKo ? { labelKo: value } : { labelEn: value },
                      ),
                    );
                  }}
                  className="min-h-11 flex-1 rounded-lg border border-line bg-card px-3 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                {cliffNode.choices.length > 2 && (
                  <button
                    type="button"
                    data-testid={`branching-remove-choice-${idx}`}
                    aria-label={pick(`선택지 ${idx + 1} 삭제`, `Remove choice ${idx + 1}`)}
                    onClick={() => {
                      props.onUpdateGraph((prev) => removeCliffhangerChoice(prev, choice.id));
                      props.onRestartSim();
                    }}
                    className={`${btnClass} border border-line bg-card text-fg-2 hover:text-fg`}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <label className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-fg-2">
                  <span className="shrink-0 whitespace-nowrap">{pick("연결 노드", "Target")}</span>
                  <select
                    data-testid={`branching-choice-target-${idx}`}
                    value={choice.targetNodeId}
                    onChange={(event) =>
                      props.onUpdateGraph((prev) =>
                        updateCliffhangerChoice(prev, choice.id, { targetNodeId: event.target.value }),
                      )
                    }
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-xs text-fg"
                  >
                    {branchingGraph.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {pick(node.titleKo, node.titleEn)}
                      </option>
                    ))}
                  </select>
                </label>
                <select
                  aria-label={pick(`선택지 ${idx + 1} 분위기`, `Choice ${idx + 1} mood`)}
                  value={choice.moodTag}
                  onChange={(event) =>
                    props.onUpdateGraph((prev) =>
                      updateCliffhangerChoice(prev, choice.id, {
                        moodTag: event.target.value as MotionSceneMood,
                      }),
                    )
                  }
                  className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs text-fg sm:w-auto"
                >
                  {MOTION_SCENE_MOODS.map((mood) => (
                    <option key={mood} value={mood}>
                      {pick(MOTION_SCENE_MOOD_LABELS[mood].titleKo, MOTION_SCENE_MOOD_LABELS[mood].titleEn)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </div>

        <div
          data-testid="branching-simulator-card"
          className="atelier-surface-card ink-frame flex flex-col justify-between rounded-xl border border-line bg-card p-3.5"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
                {pick("독자 선택 시뮬레이터", "Interactive Choice Simulator")}
              </h3>
              <span className="rounded-lg bg-raised px-2 py-1 font-mono text-[11px] text-fg-2 tabular-nums">
                {simCurrentNode.kind === "ending"
                  ? pick(simCurrentNode.endingTagKo ?? "엔딩 도달", simCurrentNode.endingTagEn ?? "Ending Reached")
                  : pick(`단계 ${simPath.length}`, `Step ${simPath.length}`)}
              </span>
            </div>
            <div className="mt-3 rounded-xl border border-line bg-panel p-3.5">
              <p data-testid="branching-simulator-title" className="text-sm font-semibold text-fg [word-break:keep-all]">
                {pick(simCurrentNode.titleKo, simCurrentNode.titleEn)}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                {pick(simCurrentNode.summaryKo, simCurrentNode.summaryEn)}
              </p>

              {simCurrentNode.choices.length > 0 ? (
                <div className="mt-3 flex flex-col gap-2">
                  {simCurrentNode.choices.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      data-testid={`simulator-choice-${choice.id}`}
                      onClick={() => props.onSelectSimTarget(choice.targetNodeId)}
                      className={`${btnClass} justify-between border border-accent/40 bg-card text-left text-fg hover:border-accent hover:bg-accent-soft`}
                    >
                      <span className="[word-break:keep-all]">{pick(choice.labelKo, choice.labelEn)}</span>
                      <span className="rounded bg-raised px-1.5 py-0.5 text-[11px] text-fg-2">
                        {pick(
                          MOTION_SCENE_MOOD_LABELS[choice.moodTag].titleKo,
                          MOTION_SCENE_MOOD_LABELS[choice.moodTag].titleEn,
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-good-soft px-3 py-2 text-xs font-semibold text-good">
                  <span className="inline-flex items-center gap-1.5">
                    <Check size={14} aria-hidden="true" />
                    {pick("독자 루트 완주 확인", "Reader route verified")}
                  </span>
                  <button
                    type="button"
                    data-testid="simulator-restart"
                    onClick={props.onRestartSim}
                    className={`${btnClass} bg-card text-fg`}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    {pick("다시 선택하기", "Pick Again")}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-fg-2 tabular-nums">
              {simPath.slice(-6).join(" → ")}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="branching-export-cuttoon-json"
                onClick={() =>
                  props.onDownloadFile(
                    serializeBranchingCuttoon(toCuttoonGraph(fromMotionPlot(branchingGraph))),
                    `cuttoon-branching-${episode.id}.json`,
                    "application/json;charset=utf-8",
                    "분기 컷툰 형식으로 내려받았어요.",
                    "Exported in branching cuttoon format.",
                  )
                }
                className={`${btnClass} border border-line bg-card text-fg hover:border-accent/50`}
              >
                <Download size={14} aria-hidden="true" />
                {pick("컷툰 형식 내보내기", "Export Cuttoon JSON")}
              </button>
              <button
                type="button"
                data-testid="branching-open-public-reader"
                onClick={savePreviewAndOpenReader}
                className={`${btnClass} border border-accent/45 bg-accent-soft text-fg hover:border-accent`}
              >
                <BookOpen size={14} aria-hidden="true" />
                {pick("공개 독자 리더 미리보기", "Preview in Reader")}
              </button>
              <button
                type="button"
                data-testid="branching-copy-reader-link"
                onClick={() => void savePreviewAndCopyReaderLink()}
                className={`${btnClass} border border-line bg-card text-fg hover:border-accent/50`}
              >
                <Link2 size={14} aria-hidden="true" />
                {readerLinkCopied
                  ? pick("리더 링크 복사됨", "Reader Link Copied")
                  : pick("리더 링크 복사", "Copy Reader Link")}
              </button>
              <button
                type="button"
                data-testid="branching-open-cuttoon-editor"
                onClick={() => {
                  const ok = saveMotionPlotHandoff(
                    branchingGraph,
                    typeof window !== "undefined" ? window.localStorage : null,
                  );
                  if (ok && typeof window !== "undefined") {
                    window.location.assign("/studio/branching-cuttoon?handoff=motion-plot");
                  }
                }}
                className={`${btnClass} border border-accent/45 bg-accent-soft text-fg hover:border-accent`}
              >
                <ExternalLink size={14} aria-hidden="true" />
                {pick("컷툰 편집기에서 열기", "Open in Cuttoon Editor")}
              </button>
              <button
                type="button"
                data-testid="branching-download-json"
                onClick={() =>
                  props.onDownloadFile(
                    JSON.stringify({ graph: branchingGraph, validation: dagValidation }, null, 2),
                    `motion-branching-plot-${episode.id}.json`,
                    "application/json;charset=utf-8",
                    "분기 플롯 DAG JSON을 내려받았어요.",
                    "Downloaded branching plot JSON.",
                  )
                }
                className={`${btnClass} border border-line bg-card text-fg hover:border-accent/50`}
              >
                <Download size={14} aria-hidden="true" />
                {pick("분기 JSON", "Export Plot JSON")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
