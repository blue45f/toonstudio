/**
 * 기획 상세 패널 — 단계 파이프라인, 구조 템플릿 장면 카드, 손그림 콘티,
 * 대본 편집 보조.
 *
 * - 판정은 전부 순수 모델(studio-story-stage-pipeline,
 *   studio-structure-scene-cards, studio-sketch-storyboard,
 *   studio-script-edit-assist)이 맡고 이 표면은 상태 보관과 표시만 한다.
 * - 데이터는 props로 받고 변경은 콜백으로 올린다. ownerId를 주면 단계
 *   파이프라인과 장면 카드를 서버 문서에 연결하고, 충돌하면 보관할
 *   버전을 고르게 한다. 검토 역할은 본문을 고치지 못하고 결정만 저장한다.
 * - 공개 5단계 중 1단계(기획·콘티) 안의 도구다. 단계 이름은
 *   키워드→로그라인→시놉시스→트리트먼트→시나리오로 고정한다.
 */
import { useMemo, useState } from "react";
import { StudioProjectDocumentSyncBar } from "../project/StudioProjectDocumentSyncBar";
import { useStudioProjectDocumentSync } from "../project/use-studio-project-document-sync";
import { StudioPlanningFlowPanel } from "./StudioPlanningFlowPanel";
import { StudioSceneTaggingRhythmPanel } from "./StudioSceneTaggingRhythmPanel";
import type {
  BatchGenerationPlan,
  TaggedScene,
} from "./studio-scene-tagging";
import { StudioSketchStoryboardPanel } from "./StudioSketchStoryboardPanel";
import { StudioCutVideoPanel } from "./StudioCutVideoPanel";
import { StudioStyleColoringHelperPanel } from "./StudioStyleColoringHelperPanel";
import { storyStructureMapStorageKey } from "./story-structure-map-storage";
import { STRUCTURE_TEMPLATES } from "./studio-plotline-timeline";
import {
  analyzeScriptForEditing,
  dialoguesBySpeaker,
  type ScriptCharacterRef,
} from "./studio-script-edit-assist";
import {
  STORY_STAGE_IDS,
  STORY_STAGE_LABELS,
  STORY_STAGE_STATUS_LABELS,
  approveStoryStage,
  canWriteStoryStage,
  createStoryStagePipeline,
  requestStoryStageChanges,
  storyStagePipelineProgress,
  submitStoryStageForReview,
  writeStoryStageDraft,
  type StoryStageId,
  type StoryStagePipeline,
  type StoryStageStatus,
} from "./studio-story-stage-pipeline";
import {
  buildSceneCardsFromTemplate,
  groupSceneCardsByPhase,
  mergeSceneCards,
  sceneCardCompleteness,
  structureTemplateSummary,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";

export interface StudioPlanningDetailPanelProps {
  readonly workId: string;
  /** 문서 이름공간 소유자. 주면 서버 저장에 연결한다. */
  readonly ownerId?: string;
  readonly characters?: readonly ScriptCharacterRef[];
  readonly episodeIds?: readonly string[];
  readonly initialScript?: string;
  /** 승인·수정 요청 결정자 이름. 없으면 "작가"로 기록한다. */
  readonly deciderName?: string;
  readonly onPipelineChange?: (pipeline: StoryStagePipeline) => void;
  readonly onSceneCardsChange?: (cards: readonly StructureSceneCard[]) => void;
  /** 켜면 같은 장면 카드·단계 상태를 공유하는 흐름 패널을 아래에 붙인다. */
  readonly showFlowPanel?: boolean;
  readonly workTitle?: string;
  /** 일괄 생성 단위당 크레딧. 없으면 씬 태그 패널이 단위만 집계한다. */
  readonly batchUnitCredit?: number | null;
  readonly onSceneTagsChange?: (tagged: readonly TaggedScene[]) => void;
  readonly onBatchPlanChange?: (plan: BatchGenerationPlan) => void;
  readonly onOpenStoryAtelierConti?: () => void;
}

const STATUS_DOT: Readonly<Record<StoryStageStatus, string>> = {
  empty: "bg-line",
  draft: "bg-warn",
  "in-review": "bg-cool",
  approved: "bg-good",
  "changes-requested": "bg-bad",
};

const buttonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-40";
const chipClass =
  "min-h-11 rounded-full border border-line bg-panel px-3 text-sm text-fg aria-pressed:border-fg aria-pressed:font-semibold";

export function StudioPlanningDetailPanel(
  props: StudioPlanningDetailPanelProps,
) {
  const [pipeline, setPipeline] = useState<StoryStagePipeline | null>(() => {
    const created = createStoryStagePipeline({ workId: props.workId });
    return created.ok ? created.pipeline : null;
  });
  const [stageId, setStageId] = useState<StoryStageId>("keywords");
  const [stageText, setStageText] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [templateId, setTemplateId] = useState(
    STRUCTURE_TEMPLATES[0]?.id ?? "three-act",
  );
  const [sceneCards, setSceneCards] = useState<readonly StructureSceneCard[]>([]);
  const pipelineSync = useStudioProjectDocumentSync({
    kind: "story-stage-pipeline",
    ownerId: props.ownerId ?? null,
    projectId: props.workId,
    document: {
      version: 1,
      workId: props.workId,
      stages: pipeline?.stages ?? {
        keywords: { stageId: "keywords", status: "empty", text: "", revision: 0, stale: false, updatedAt: 0, decisions: [] },
        logline: { stageId: "logline", status: "empty", text: "", revision: 0, stale: false, updatedAt: 0, decisions: [] },
        synopsis: { stageId: "synopsis", status: "empty", text: "", revision: 0, stale: false, updatedAt: 0, decisions: [] },
        treatment: { stageId: "treatment", status: "empty", text: "", revision: 0, stale: false, updatedAt: 0, decisions: [] },
        scenario: { stageId: "scenario", status: "empty", text: "", revision: 0, stale: false, updatedAt: 0, decisions: [] },
      },
    },
    onRemoteDocument: (document) => {
      setPipeline({ workId: document.workId, stages: document.stages });
      props.onPipelineChange?.({ workId: document.workId, stages: document.stages });
    },
  });
  const sceneCardSync = useStudioProjectDocumentSync({
    kind: "scene-cards",
    ownerId: props.ownerId ?? null,
    projectId: props.workId,
    document: { version: 1, cards: sceneCards },
    onRemoteDocument: (document) => {
      setSceneCards(document.cards);
      props.onSceneCardsChange?.(document.cards);
    },
  });
  const [script, setScript] = useState(props.initialScript ?? "");
  const [speaker, setSpeaker] = useState<string | null>(null);

  const progress = useMemo(
    () => (pipeline ? storyStagePipelineProgress(pipeline) : null),
    [pipeline],
  );
  const completeness = useMemo(
    () => sceneCardCompleteness(sceneCards),
    [sceneCards],
  );
  const report = useMemo(
    () =>
      analyzeScriptForEditing({
        script,
        characters: props.characters ?? [],
      }),
    [script, props.characters],
  );
  const trackedDialogues = speaker ? dialoguesBySpeaker(report, speaker) : [];

  if (!pipeline || !progress) {
    return (
      <section className="space-y-3 text-fg [word-break:keep-all]">
        <p className="text-sm text-fg-2">작품이 정해지면 기획 단계를 열 수 있어요.</p>
      </section>
    );
  }

  const applyPipeline = (result: ReturnType<typeof writeStoryStageDraft>) => {
    if (!result.ok) return;
    setPipeline(result.pipeline);
    props.onPipelineChange?.(result.pipeline);
  };
  const stage = pipeline.stages[stageId];
  const canEditDocuments =
    !props.ownerId ||
    pipelineSync.permissions === null ||
    pipelineSync.permissions.writeDocuments;
  const canDecide =
    !props.ownerId ||
    pipelineSync.permissions === null ||
    pipelineSync.permissions.decideReview;
  const writable = canWriteStoryStage(pipeline, stageId) && canEditDocuments;
  const decider = props.deciderName?.trim() || "작가";

  const applyTemplate = () => {
    const next = mergeSceneCards(
      sceneCards,
      buildSceneCardsFromTemplate({
        templateId,
        episodeIds: props.episodeIds ?? [],
        characterIds: (props.characters ?? []).map((character) => character.id),
      }),
    );
    setSceneCards(next);
    props.onSceneCardsChange?.(next);
  };

  const applySketchCards = (cards: readonly StructureSceneCard[]) => {
    const next = mergeSceneCards(sceneCards, cards);
    setSceneCards(next);
    props.onSceneCardsChange?.(next);
  };

  return (
    <section className="space-y-5 text-fg [word-break:keep-all]">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-base font-semibold">기획 상세</h2>
        <p className="text-xs text-fg-2">
          승인 {progress.approvedCount}/{progress.totalStages}단계
        </p>
      </header>

      {props.ownerId ? (
        <div className="space-y-1">
          <StudioProjectDocumentSyncBar kind="story-stage-pipeline" sync={pipelineSync} />
          <StudioProjectDocumentSyncBar kind="scene-cards" sync={sceneCardSync} />
        </div>
      ) : null}

      {/* 단계 파이프라인 */}
      <div className="space-y-3">
        <ol className="flex flex-wrap items-center gap-1.5" aria-label="기획 단계">
          {STORY_STAGE_IDS.map((id, index) => {
            const state = pipeline.stages[id];
            return (
              <li key={id} className="flex items-center gap-1.5">
                {index > 0 ? <span aria-hidden="true" className="text-fg-2">→</span> : null}
                <button
                  type="button"
                  className={chipClass}
                  aria-pressed={stageId === id}
                  onClick={() => {
                    setStageId(id);
                    setStageText(state.text);
                  }}
                >
                  <span
                    aria-hidden="true"
                    className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full ${STATUS_DOT[state.status]}`}
                  />
                  {STORY_STAGE_LABELS[id]}
                  <span className="ml-1 text-xs text-fg-2">
                    {STORY_STAGE_STATUS_LABELS[state.status]}
                    {state.stale ? " · 다시 확인" : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <label className="block space-y-1">
          <span className="text-sm font-medium">{STORY_STAGE_LABELS[stageId]}</span>
          <textarea
            className="min-h-24 w-full rounded-lg border border-line bg-panel p-3 text-sm text-fg"
            value={stageText}
            disabled={!writable || stage.status === "in-review"}
            placeholder={
              writable
                ? `${STORY_STAGE_LABELS[stageId]} 초안을 적어 주세요.`
                : "앞 단계를 승인하면 쓸 수 있어요."
            }
            onChange={(event) => setStageText(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className={buttonClass}
            disabled={!writable || stage.status === "in-review" || !stageText.trim()}
            onClick={() =>
              applyPipeline(writeStoryStageDraft(pipeline, stageId, stageText))
            }
          >
            {stage.status === "approved" ? "다시 쓰기" : "초안 저장"}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={stage.status !== "draft" && stage.status !== "changes-requested"}
            onClick={() =>
              applyPipeline(submitStoryStageForReview(pipeline, stageId))
            }
          >
            검토 올리기
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={stage.status !== "in-review" || !canDecide}
            onClick={() =>
              applyPipeline(
                approveStoryStage(pipeline, stageId, { decidedBy: decider }),
              )
            }
          >
            승인
          </button>
          <input
            className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-3 text-sm text-fg"
            value={reviewNote}
            placeholder="수정 요청 사유"
            aria-label="수정 요청 사유"
            onChange={(event) => setReviewNote(event.target.value)}
          />
          <button
            type="button"
            className={buttonClass}
            disabled={stage.status !== "in-review" || !reviewNote.trim() || !canDecide}
            onClick={() => {
              applyPipeline(
                requestStoryStageChanges(pipeline, stageId, {
                  decidedBy: decider,
                  note: reviewNote,
                }),
              );
              setReviewNote("");
            }}
          >
            수정 요청
          </button>
        </div>
      </div>

      {/* 구조 템플릿 → 장면 카드 */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-sm font-semibold">구조 템플릿</h3>
          {STRUCTURE_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className={chipClass}
              aria-pressed={templateId === template.id}
              onClick={() => setTemplateId(template.id)}
            >
              {template.label} · {structureTemplateSummary(template).beatCount}비트
            </button>
          ))}
          <button type="button" className={buttonClass} onClick={applyTemplate} disabled={Boolean(props.ownerId) && sceneCardSync.permissions !== null && !sceneCardSync.canWrite}>
            장면 카드 만들기
          </button>
        </div>
        {sceneCards.length > 0 ? (
          <>
            <div
              className="h-2 overflow-hidden rounded-full bg-line"
              role="progressbar"
              aria-valuenow={Math.round(completeness.ratio * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="장면 카드 채움"
            >
              <div
                className="h-full bg-good"
                style={{ width: `${Math.round(completeness.ratio * 100)}%` }}
              />
            </div>
            <p className="text-xs text-fg-2">
              장면 {completeness.cardCount}개 · 목표·갈등·전환{" "}
              {completeness.filledSlots}/{completeness.totalSlots}칸
            </p>
            {groupSceneCardsByPhase(sceneCards)
              .filter((group) => group.cards.length > 0)
              .map((group) => (
                <div key={group.phase} className="space-y-1.5">
                  <h4 className="text-xs font-semibold text-fg-2">{group.label}</h4>
                  <ul className="flex flex-wrap gap-1.5">
                    {group.cards.map((card) => (
                      <li
                        key={card.id}
                        className="rounded-lg border border-line bg-panel px-3 py-2 text-sm"
                      >
                        <span className="font-semibold">S#{card.sceneNumber}</span>{" "}
                        {card.title}
                        {card.episodeId ? (
                          <span className="ml-1 text-xs text-fg-2">{card.episodeId}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </>
        ) : (
          <p className="text-xs text-fg-2">
            템플릿을 고르면 장면 카드 골격이 만들어져요.
          </p>
        )}
      </div>

      {/* 손그림 콘티 → 컷 후보 → 장면 카드·구조 지도 */}
      <StudioSketchStoryboardPanel
        onSceneCards={applySketchCards}
        structureMapStorageKey={storyStructureMapStorageKey(props.workId)}
        workTitle={props.workTitle}
        onOpenStoryAtelierConti={props.onOpenStoryAtelierConti}
      />

      {/* 대본 편집 보조 */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold">대본 번호·대사·등장</h3>
        <label className="block space-y-1">
          <span className="text-sm font-medium">대본</span>
          <textarea
            className="min-h-32 w-full rounded-lg border border-line bg-panel p-3 text-sm text-fg"
            value={script}
            placeholder={"장면 1 교실\n[컷 1]\n민서: 왔어?"}
            onChange={(event) => setScript(event.target.value)}
          />
        </label>
        <dl className="flex flex-wrap gap-4 text-center">
          {(
            [
              ["페이지", report.pageCount],
              ["장면", report.sceneCount],
              ["컷", report.cuts.length],
              ["대사", report.dialogues.length],
              ["번호 어긋남", report.renumberedCutCount],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dd className="text-2xl font-bold">{value}</dd>
              <dt className="text-xs text-fg-2">{label}</dt>
            </div>
          ))}
        </dl>
        {report.speakers.length > 0 ? (
          <div className="flex flex-wrap gap-1.5" aria-label="화자별 대사">
            {report.speakers.map((summary) => (
              <button
                key={summary.speaker}
                type="button"
                className={chipClass}
                aria-pressed={speaker === summary.speaker}
                onClick={() =>
                  setSpeaker(speaker === summary.speaker ? null : summary.speaker)
                }
              >
                {summary.speaker} · 대사 {summary.dialogueCount}
                {summary.characterId === null ? " · 미등록" : ""}
              </button>
            ))}
          </div>
        ) : null}
        {speaker && trackedDialogues.length > 0 ? (
          <ol className="space-y-1 text-sm">
            {trackedDialogues.map((dialogue, index) => (
              <li key={`${dialogue.cutNumber}-${index}`}>
                <span className="text-xs text-fg-2">
                  {dialogue.pageNumber}쪽 · 컷 {dialogue.cutNumber}
                </span>{" "}
                {dialogue.text}
              </li>
            ))}
          </ol>
        ) : null}
        {report.appearances.some((entry) => entry.cutNumbers.length > 0) ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="캐릭터 등장">
            {report.appearances
              .filter((entry) => entry.cutNumbers.length > 0)
              .map((entry) => (
                <li
                  key={entry.characterId}
                  className="rounded-full border border-line bg-panel px-3 py-2 text-sm"
                >
                  {entry.name} · 장면 {entry.sceneNumbers.join(", ")} · 컷{" "}
                  {entry.cutNumbers.length}개
                </li>
              ))}
          </ul>
        ) : null}
      </div>

      {/* 씬 태그·리듬: 대본 장면 우선, 없으면 장면 카드 기준 */}
      <StudioSceneTaggingRhythmPanel
        script={script}
        sceneCards={sceneCards}
        characters={props.characters ?? []}
        batchUnitCredit={props.batchUnitCredit ?? null}
        onTagsChange={props.onSceneTagsChange}
        onBatchPlanChange={props.onBatchPlanChange}
      />

      {/* 컷 영상 타임라인 골격: 장면 카드를 클립으로 이어 붙인다 */}
      <StudioCutVideoPanel sceneCards={sceneCards} />

      {/* 커스텀 화풍·자동 채색 층·화면 맥락 도우미 */}
      <StudioStyleColoringHelperPanel
        sceneCards={sceneCards}
        hasScript={script.trim().length > 0}
      />

      {props.showFlowPanel ? (
        <StudioPlanningFlowPanel
          workId={props.workId}
          workTitle={props.workTitle}
          sceneCards={sceneCards}
          pipeline={pipeline}
          characters={props.characters ?? []}
          episodeIds={props.episodeIds ?? []}
          onSceneCardsChange={(next) => {
            setSceneCards(next);
            props.onSceneCardsChange?.(next);
          }}
          onPipelineChange={(next) => {
            setPipeline(next);
            props.onPipelineChange?.(next);
          }}
        />
      ) : null}
    </section>
  );
}
