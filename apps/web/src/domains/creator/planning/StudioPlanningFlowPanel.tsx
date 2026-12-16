/**
 * 기획 흐름 패널 — 템플릿·장면 카드·단계·구조 지도·격자·샷 경고를 한 화면에 잇는다.
 *
 * - 판정은 순수 모델이 맡고 이 표면은 상태 보관과 표시만 한다.
 * - 장면 카드와 단계 파이프라인은 props로 받고 변경은 콜백으로 올린다.
 *   라우트·메뉴 연결과 서버 저장은 호출자 몫이다.
 * - 잠긴 장면은 재생성·이동·격자 편집에서 바뀌지 않고, 막힌 이유를
 *   화면에 그대로 보여준다.
 * - 공개 5단계 중 1단계(기획·콘티) 안의 도구다.
 */
import { useMemo, useState } from "react";
import {
  applyStageDraftProposal,
  applyTemplateToSceneCards,
  planningFlowStatus,
  proposeStageDraftFromSceneCards,
  sceneCardsFromStructureMap,
  syncStructureMapFromSceneCards,
} from "./studio-planning-flow";
import {
  planningLockImpact,
  togglePlanningLock,
  type PlanningLocks,
} from "./studio-planning-locks";
import {
  buildPlotlineSceneGrid,
  gridSyncReport,
  moveSceneInGrid,
  sceneCardsToPlotlineCards,
} from "./studio-plotline-grid-sync";
import {
  MAIN_PLOTLINE_ID,
  STRUCTURE_TEMPLATES,
  type PlotlineTrack,
} from "./studio-plotline-timeline";
import {
  SHOT_FRAMING_LABELS,
  SHOT_SIZE_LABELS,
  checkSceneContinuity,
  planSceneShots,
  type SceneContinuityInput,
} from "./studio-scene-shot-wiring";
import type { StructureSceneCard } from "./studio-structure-scene-cards";
import type { StoryStagePipeline } from "./studio-story-stage-pipeline";
import type { StoryStructureMap } from "./story-structure-map-model";

export interface StudioPlanningFlowPanelProps {
  readonly workId: string;
  readonly workTitle?: string;
  readonly sceneCards: readonly StructureSceneCard[];
  readonly onSceneCardsChange: (cards: readonly StructureSceneCard[]) => void;
  readonly pipeline?: StoryStagePipeline | null;
  readonly onPipelineChange?: (pipeline: StoryStagePipeline) => void;
  readonly characters?: readonly { readonly id: string; readonly name: string }[];
  readonly episodeIds?: readonly string[];
  readonly continuityInputs?: readonly SceneContinuityInput[];
  readonly shotPromptsByCardId?: Readonly<Record<string, string>>;
}

const buttonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-40";
const chipClass =
  "min-h-11 rounded-full border border-line bg-panel px-3 text-sm text-fg aria-pressed:border-fg aria-pressed:font-semibold";

const STEP_DOT: Readonly<Record<string, string>> = {
  done: "bg-good",
  current: "bg-warn",
  blocked: "bg-bad",
  empty: "bg-line",
};

export function StudioPlanningFlowPanel(props: StudioPlanningFlowPanelProps) {
  const [locks, setLocks] = useState<PlanningLocks>({});
  const [map, setMap] = useState<StoryStructureMap | null>(null);
  const [templateId, setTemplateId] = useState(
    STRUCTURE_TEMPLATES[0]?.id ?? "three-act",
  );
  const [notice, setNotice] = useState("");

  const cards = props.sceneCards;
  const characters = useMemo(
    () => props.characters ?? [],
    [props.characters],
  );
  const tracks = useMemo<readonly PlotlineTrack[]>(
    () => [
      { id: MAIN_PLOTLINE_ID, label: "메인 플롯", kind: "main", characterId: null },
      ...characters.map((character) => ({
        id: `plotline-char:${character.id}`,
        label: `${character.name} 아크`,
        kind: "character-arc" as const,
        characterId: character.id,
      })),
    ],
    [characters],
  );
  const steps = useMemo(
    () =>
      planningFlowStatus({
        cards,
        pipeline: props.pipeline ?? null,
        map,
      }),
    [cards, props.pipeline, map],
  );
  const shotPlans = useMemo(
    () =>
      planSceneShots({
        cards,
        promptsByCardId: props.shotPromptsByCardId ?? {},
      }),
    [cards, props.shotPromptsByCardId],
  );
  const continuity = useMemo(
    () => checkSceneContinuity(cards, props.continuityInputs ?? [], shotPlans),
    [cards, props.continuityInputs, shotPlans],
  );
  const continuityByCardId = useMemo(
    () => new Map(continuity.byCard.map((entry) => [entry.cardId, entry])),
    [continuity],
  );
  const grid = useMemo(
    () => buildPlotlineSceneGrid({ tracks, sceneCards: cards, locks }),
    [tracks, cards, locks],
  );
  const syncReport = useMemo(
    () =>
      gridSyncReport({
        sceneCards: cards,
        plotlineCards: sceneCardsToPlotlineCards(cards, tracks),
        map,
      }),
    [cards, tracks, map],
  );
  const impact = planningLockImpact(
    locks,
    cards.map((card) => card.id),
  );
  const proposal = props.pipeline
    ? proposeStageDraftFromSceneCards(props.pipeline, cards, "treatment", locks)
    : null;

  const applyTemplate = () => {
    const result = applyTemplateToSceneCards({
      templateId,
      existingCards: cards,
      episodeIds: props.episodeIds ?? [],
      characterIds: characters.map((character) => character.id),
      locks,
    });
    props.onSceneCardsChange(result.cards);
    setNotice(
      result.addedIds.length > 0
        ? `장면 카드 ${result.addedIds.length}개를 만들었어요.`
        : "이미 있는 비트라 새로 만들 카드가 없어요.",
    );
  };

  const moveCard = (cardId: string, targetIndex: number) => {
    const result = moveSceneInGrid(cards, cardId, targetIndex, locks);
    if (result.ok) {
      props.onSceneCardsChange(result.cards);
      setNotice("");
    } else {
      setNotice("잠긴 장면의 자리가 바뀌어 옮기지 않았어요.");
    }
  };

  const syncMap = () => {
    const result = syncStructureMapFromSceneCards(map, cards, {
      workTitle: props.workTitle ?? props.workId,
      characterNames: Object.fromEntries(
        characters.map((character) => [character.id, character.name]),
      ),
      locks,
      pruneRemovedScenes: true,
    });
    setMap(result.map);
    setNotice(
      `구조 지도 노드 ${result.map.nodes.length}개 · 새로 ${result.addedNodeIds.length}개 · 고침 ${result.updatedNodeIds.length}개`,
    );
  };

  const pullFromMap = () => {
    if (!map) return;
    const result = sceneCardsFromStructureMap(map, cards, locks);
    props.onSceneCardsChange(result.cards);
    setNotice(
      result.retitledIds.length > 0
        ? `지도 제목 ${result.retitledIds.length}개를 카드에 반영했어요.`
        : "지도와 카드 제목이 같아요.",
    );
  };

  return (
    <section className="space-y-5 text-fg [word-break:keep-all]">
      <header className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-base font-semibold">기획 흐름</h2>
          <p className="text-xs text-fg-2">
            잠금 {impact.lockedCount}개 · 재생성 대상 {impact.regenerationTargetCount}개
          </p>
        </div>
        <ol className="flex flex-wrap items-center gap-1.5" aria-label="기획 흐름 단계">
          {steps.map((step, index) => (
            <li key={step.id} className="flex items-center gap-1.5">
              {index > 0 ? (
                <span aria-hidden="true" className="text-fg-2">→</span>
              ) : null}
              <span className="inline-flex min-h-11 items-center rounded-full border border-line bg-panel px-3 text-sm">
                <span
                  aria-hidden="true"
                  className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full ${STEP_DOT[step.state]}`}
                />
                {step.label}
                <span className="ml-1 text-xs text-fg-2">
                  {step.count}/{step.total}
                </span>
              </span>
            </li>
          ))}
        </ol>
        {notice ? (
          <p className="text-sm text-fg-2" role="status">
            {notice}
          </p>
        ) : null}
      </header>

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
              {template.label}
            </button>
          ))}
          <button type="button" className={buttonClass} onClick={applyTemplate}>
            장면 카드 만들기
          </button>
        </div>

        {cards.length === 0 ? (
          <p className="text-xs text-fg-2">
            템플릿을 고르면 장면 카드가 만들어지고, 샷 제안과 격자가 함께 열려요.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {cards.map((card, index) => {
              const plan = shotPlans.find((entry) => entry.cardId === card.id);
              const warning = continuityByCardId.get(card.id);
              const locked = locks[card.id] !== undefined;
              return (
                <li
                  key={card.id}
                  className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2"
                >
                  <span className="text-sm">
                    <span className="font-semibold">S#{card.sceneNumber}</span>{" "}
                    {card.title}
                  </span>
                  {plan ? (
                    <span className="rounded-full border border-line px-2 py-1 text-xs text-fg-2">
                      {SHOT_SIZE_LABELS[plan.shotSize]} ·{" "}
                      {SHOT_FRAMING_LABELS[plan.framingStyle]} · {plan.focalLengthMm}mm
                    </span>
                  ) : null}
                  {plan?.axisWarning ? (
                    <span className="rounded-full bg-bad px-2 py-1 text-xs font-semibold text-fg">
                      180도 경고
                    </span>
                  ) : null}
                  {warning && warning.errorCount > 0 ? (
                    <span className="rounded-full bg-bad px-2 py-1 text-xs font-semibold text-fg">
                      연속성 오류 {warning.errorCount}
                    </span>
                  ) : null}
                  {warning && warning.warningCount > 0 ? (
                    <span className="rounded-full bg-warn px-2 py-1 text-xs font-semibold text-fg">
                      연속성 주의 {warning.warningCount}
                    </span>
                  ) : null}
                  {warning?.transitionNotes.map((note) => (
                    <span
                      key={note}
                      className="rounded-full border border-line px-2 py-1 text-xs text-fg-2"
                    >
                      {note}
                    </span>
                  ))}
                  <span className="ml-auto flex gap-1.5">
                    <button
                      type="button"
                      className={buttonClass}
                      aria-label={`S#${card.sceneNumber} 앞으로`}
                      disabled={index === 0}
                      onClick={() => moveCard(card.id, index - 1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      aria-label={`S#${card.sceneNumber} 뒤로`}
                      disabled={index === cards.length - 1}
                      onClick={() => moveCard(card.id, index + 1)}
                    >
                      →
                    </button>
                    <button
                      type="button"
                      className={chipClass}
                      aria-pressed={locked}
                      aria-label={`S#${card.sceneNumber} ${locked ? "잠금 해제" : "잠그기"}`}
                      onClick={() =>
                        setLocks(
                          togglePlanningLock(locks, {
                            itemId: card.id,
                            kind: "scene",
                            label: card.title,
                          }),
                        )
                      }
                    >
                      {locked ? "잠김" : "잠그기"}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-fg-2">
          180도 경고 {continuity.axisWarningCount}개 · 연속성 오류{" "}
          {continuity.totalErrors}개 · 주의 {continuity.totalWarnings}개
        </p>
      </div>

      {proposal ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">트리트먼트 초안 제안</h3>
          {proposal.text ? (
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-panel p-3 text-sm">
              {proposal.text}
            </pre>
          ) : (
            <p className="text-xs text-fg-2">
              장면 카드의 목표·갈등·전환을 채우면 제안이 만들어져요.
            </p>
          )}
          <button
            type="button"
            className={buttonClass}
            disabled={!proposal.canApply}
            onClick={() => {
              if (!props.pipeline) return;
              const result = applyStageDraftProposal(props.pipeline, proposal, locks);
              if (result.ok) {
                props.onPipelineChange?.(result.pipeline);
                setNotice("트리트먼트 초안으로 넣었어요. 승인은 단계 화면에서 해 주세요.");
              } else {
                setNotice("지금은 넣을 수 없어요. 앞 단계 승인과 잠금을 확인해 주세요.");
              }
            }}
          >
            제안 적용
          </button>
          {proposal.blockedReason === "previous-not-approved" ? (
            <span className="ml-2 text-xs text-fg-2">시놉시스 승인 뒤에 넣을 수 있어요.</span>
          ) : null}
          {proposal.blockedReason === "locked" ? (
            <span className="ml-2 text-xs text-fg-2">트리트먼트 단계가 잠겨 있어요.</span>
          ) : null}
        </div>
      ) : null}

      {cards.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">
            플롯라인 격자{" "}
            <span className="text-xs font-normal text-fg-2">
              채움 {grid.filledCells}/{grid.totalCells}칸
            </span>
          </h3>
          <div className="overflow-x-auto">
            <table className="border-collapse text-sm">
              <thead>
                <tr>
                  <th className="border border-line bg-panel px-2 py-2 text-left text-xs">
                    플롯라인
                  </th>
                  {grid.columns.map((column) => (
                    <th
                      key={column.id}
                      className="min-w-20 border border-line bg-panel px-2 py-2 text-left text-xs"
                    >
                      S#{column.sceneNumber}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((row) => (
                  <tr key={row.track.id}>
                    <th className="border border-line px-2 py-2 text-left text-xs">
                      {row.track.label}
                    </th>
                    {row.cells.map((cell) => (
                      <td
                        key={`${cell.trackId}-${cell.sceneCardId}`}
                        className="border border-line px-2 py-2 text-xs"
                      >
                        {cell.card ? (
                          <span>
                            ● {cell.card.title}
                            {cell.locked ? " · 잠김" : ""}
                          </span>
                        ) : (
                          <span className="text-fg-2">·</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">구조 지도</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={buttonClass}
            disabled={cards.length === 0}
            onClick={syncMap}
          >
            구조 지도 동기화
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!map}
            onClick={pullFromMap}
          >
            지도 제목 되돌리기
          </button>
          <span className="text-xs text-fg-2">
            {map
              ? `노드 ${map.nodes.length}개 · 연결 ${map.relations.length}개 · ${
                  syncReport.inSync ? "격자와 같아요" : "어긋난 항목이 있어요"
                }`
              : "아직 동기화하지 않았어요."}
          </span>
        </div>
      </div>
    </section>
  );
}
