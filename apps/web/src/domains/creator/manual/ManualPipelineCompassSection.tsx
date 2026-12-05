import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  ExternalLink,
  Lightbulb,
  RotateCcw,
  Stethoscope,
  X,
} from "lucide-react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  MANUAL_PIPELINE_STAGES,
  MANUAL_SYMPTOM_ROUTES,
  MANUAL_THREE_SUBSTAGES,
  loadManualPipelineChecklist,
  manualPipelineWorkspaceHref,
  manualSymptomArticleHref,
  resolveManualStageForArticle,
  saveManualPipelineChecklist,
  subscribeManualPipelineChecklist,
  type ManualPipelineCheckState,
  type ManualPipelineStageId,
} from "./manual-pipeline-compass";
import { preserveManualReturnQuery } from "./manual-workbench-model";
import type { ManualArticle } from "./studio-manual-data";
import { findManualArticle, manualArticleHref } from "./studio-manual-search";

const PIPELINE_STAGE_DOMAIN: Readonly<Record<ManualPipelineStageId, "character" | "3d" | "draw" | "market" | "collab">> = {
  plan: "character",
  "stage-3d": "3d",
  "draw-color": "draw",
  "lettering-audio": "market",
  "preflight-publish": "collab",
};

/**
 * 매뉴얼 홈 상단의 "한눈에 보는 5단계 표준 창작 공정 나침반".
 * - 증상별 1초 진단 라우터, 단계별 시작 준비물 → 핵심 단축키 → 인계 산출물 흐름,
 *   3D 4단계(Build → Pose → Shot → Live Ink), 탭 간 실시간 동기화 점검표를 한 화면에서 제공한다.
 */
export function ManualPipelineCompassSection({
  onNavigate,
  currentSearch = "",
}: {
  readonly onNavigate: () => void;
  readonly currentSearch?: string;
}) {
  const bt = useBilingual("StudioManualPage.pipeline");
  const [activeStageId, setActiveStageId] = useState<ManualPipelineStageId>("plan");
  const [activeSymptomId, setActiveSymptomId] = useState<string | null>(null);
  const [checkedMap, setCheckedMap] = useState<ManualPipelineCheckState>(() =>
    loadManualPipelineChecklist(),
  );

  useEffect(() => subscribeManualPipelineChecklist(setCheckedMap), []);

  const activeIndex = Math.max(
    0,
    MANUAL_PIPELINE_STAGES.findIndex((stage) => stage.id === activeStageId),
  );
  const activeStage = MANUAL_PIPELINE_STAGES[activeIndex] ?? MANUAL_PIPELINE_STAGES[0]!;
  const nextStage = MANUAL_PIPELINE_STAGES[activeIndex + 1];
  const primaryArticle = findManualArticle(activeStage.primaryArticleId);
  const selectedSymptom = activeSymptomId
    ? MANUAL_SYMPTOM_ROUTES.find((entry) => entry.id === activeSymptomId) ?? null
    : null;

  const completedInStage = activeStage.checks.filter((item) => checkedMap[item.id]).length;
  const totalChecks = MANUAL_PIPELINE_STAGES.reduce((sum, stage) => sum + stage.checks.length, 0);
  const totalCompleted = MANUAL_PIPELINE_STAGES.reduce(
    (sum, stage) => sum + stage.checks.filter((item) => checkedMap[item.id]).length,
    0,
  );

  function toggleCheck(checkId: string) {
    setCheckedMap((prev) => {
      const next = { ...prev, [checkId]: !prev[checkId] };
      if (!next[checkId]) delete next[checkId];
      saveManualPipelineChecklist(next);
      return next;
    });
  }

  function resetStageChecks() {
    setCheckedMap((prev) => {
      const next = { ...prev };
      for (const item of activeStage.checks) {
        delete next[item.id];
      }
      saveManualPipelineChecklist(next);
      return next;
    });
  }

  function selectSymptom(symptomId: string) {
    if (activeSymptomId === symptomId) {
      setActiveSymptomId(null);
      return;
    }
    const found = MANUAL_SYMPTOM_ROUTES.find((entry) => entry.id === symptomId);
    if (!found) return;
    setActiveSymptomId(found.id);
    setActiveStageId(found.stageId);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let targetIndex: number | null = null;
    if (event.key === "ArrowRight") {
      targetIndex = (index + 1) % MANUAL_PIPELINE_STAGES.length;
    } else if (event.key === "ArrowLeft") {
      targetIndex = (index - 1 + MANUAL_PIPELINE_STAGES.length) % MANUAL_PIPELINE_STAGES.length;
    } else if (event.key === "Home") {
      targetIndex = 0;
    } else if (event.key === "End") {
      targetIndex = MANUAL_PIPELINE_STAGES.length - 1;
    }
    if (targetIndex === null) return;
    event.preventDefault();
    const next = MANUAL_PIPELINE_STAGES[targetIndex]!;
    setActiveStageId(next.id);
    requestAnimationFrame(() => {
      document.getElementById(`manual-pipeline-tab-${next.id}`)?.focus();
    });
  }

  return (
    <section
      className="manual-pipeline manual-no-print"
      aria-labelledby="manual-pipeline-title"
      data-testid="manual-pipeline-compass"
    >
      <div className="manual-pipeline-head">
        <div className="manual-section-heading">
          <h2 id="manual-pipeline-title">
            {bt("한눈에 따라가는 5단계 웹툰 완성 공정", "5-stage webtoon production compass")}
          </h2>
          <p>
            {bt(
              "지금 맡은 공정을 고르거나 막힌 증상을 누르면 완료 기준, 핵심 단축키, 바로 열 수 있는 작업 공간을 안내해 드려요.",
              "Pick your stage or tap a blocker symptom to see readiness checks, key shortcuts, and the matching workspace.",
            )}
          </p>
        </div>
        <span className="manual-pipeline-progress" role="status">
          <Compass size={14} aria-hidden="true" />
          {bt(
            `전체 점검 ${totalCompleted}/${totalChecks}`,
            `${totalCompleted}/${totalChecks} checks done`,
          )}
        </span>
      </div>

      <div
        className="manual-symptom-bar"
        data-testid="manual-symptom-resolver"
        role="group"
        aria-label={bt("막힌 증상으로 해당 공정 바로 찾기", "Find stage by common blocker")}
      >
        <span className="manual-symptom-label">
          <Stethoscope size={14} aria-hidden="true" />
          {bt("자주 막히는 상황", "Quick unblock")}:
        </span>
        <div className="manual-symptom-chips">
          {MANUAL_SYMPTOM_ROUTES.map((item) => {
            const pressed = activeSymptomId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={pressed}
                onClick={() => selectSymptom(item.id)}
                className="manual-symptom-chip"
              >
                {bt(item.symptom.ko, item.symptom.en)}
              </button>
            );
          })}
        </div>
      </div>

      {selectedSymptom ? (
        <div className="manual-symptom-diagnosis" role="region" aria-label={bt("선택한 증상 해결 안내", "Selected blocker resolution")}>
          <div className="manual-symptom-diagnosis-copy">
            <strong>{bt(selectedSymptom.symptom.ko, selectedSymptom.symptom.en)}</strong>
            <p>{bt(selectedSymptom.diagnosis.ko, selectedSymptom.diagnosis.en)}</p>
          </div>
          <div className="manual-symptom-diagnosis-actions">
            <Link
              to={preserveManualReturnQuery(manualSymptomArticleHref(selectedSymptom), currentSearch)}
              onClick={onNavigate}
              className="manual-secondary"
            >
              <BookOpen size={14} aria-hidden="true" />
              {bt("해결 순서 보기", "Read fix steps")}
            </Link>
            <a
              href={selectedSymptom.workspacePath}
              target="_blank"
              rel="noopener noreferrer"
              className="manual-primary"
            >
              {bt("해당 작업 공간 열기", "Open workspace")}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <button
              type="button"
              aria-label={bt("증상 안내 닫기", "Dismiss symptom guide")}
              onClick={() => setActiveSymptomId(null)}
              className="manual-pipeline-reset"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      <div
        className="manual-pipeline-tabs"
        role="tablist"
        aria-label={bt("5단계 제작 공정 선택", "Choose production stage")}
      >
        {MANUAL_PIPELINE_STAGES.map((stage, index) => {
          const selected = stage.id === activeStage.id;
          const stageDoneCount = stage.checks.filter((item) => checkedMap[item.id]).length;
          return (
            <button
              key={stage.id}
              id={`manual-pipeline-tab-${stage.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`manual-pipeline-panel-${stage.id}`}
              tabIndex={selected ? 0 : -1}
              data-manual-domain={PIPELINE_STAGE_DOMAIN[stage.id]}
              className="manual-pipeline-tab"
              onClick={() => setActiveStageId(stage.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              <span className="manual-pipeline-tab-step" aria-hidden="true">
                {stage.stepNumber}
              </span>
              <span className="manual-pipeline-tab-label">
                {bt(stage.shortLabel.ko, stage.shortLabel.en)}
              </span>
              <span className="manual-pipeline-tab-count" aria-hidden="true">
                {stageDoneCount}/{stage.checks.length}
              </span>
            </button>
          );
        })}
      </div>

      <div
        id={`manual-pipeline-panel-${activeStage.id}`}
        role="tabpanel"
        aria-labelledby={`manual-pipeline-tab-${activeStage.id}`}
        data-manual-domain={PIPELINE_STAGE_DOMAIN[activeStage.id]}
        className="manual-pipeline-panel"
      >
        <div className="manual-pipeline-panel-top">
          <div className="manual-pipeline-copy">
            <span className="manual-pipeline-stage-pill">
              {bt(
                `${activeStage.stepNumber}단계 · ${activeStage.shortLabel.ko}`,
                `Stage ${activeStage.stepNumber} · ${activeStage.shortLabel.en}`,
              )}
            </span>
            <h3>{bt(activeStage.title.ko, activeStage.title.en)}</h3>
            <p>{bt(activeStage.summary.ko, activeStage.summary.en)}</p>
            <p className="manual-pipeline-goal">
              <strong>{bt("완료 기준", "Target state")}:</strong>{" "}
              {bt(activeStage.goal.ko, activeStage.goal.en)}
            </p>
          </div>
          <div className="manual-pipeline-ctas">
            <a
              className="manual-primary"
              href={manualPipelineWorkspaceHref(activeStage)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {bt(activeStage.primaryWorkspaceLabel.ko, activeStage.primaryWorkspaceLabel.en)}
              <span className="manual-sr-only">{bt(" (새 탭)", " (new tab)")}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <Link
              className="manual-secondary"
              to={preserveManualReturnQuery(manualArticleHref(activeStage.primaryArticleId), currentSearch)}
              onClick={onNavigate}
            >
              <BookOpen size={15} aria-hidden="true" />
              {primaryArticle
                ? bt(`${primaryArticle.title} 읽기`, `Read: ${primaryArticle.title}`)
                : bt("핵심 매뉴얼 읽기", "Read core guide")}
            </Link>
          </div>
        </div>

        <dl
          className="manual-pipeline-blueprint"
          aria-label={bt("단계 시작 준비물·단축키·산출물 요약", "Stage input, shortcuts, and deliverable")}
        >
          <div>
            <dt>{bt("시작 준비물", "Input")}</dt>
            <dd>{bt(activeStage.inputState.ko, activeStage.inputState.en)}</dd>
          </div>
          <div>
            <dt>{bt("핵심 단축키", "Key shortcuts")}</dt>
            <dd className="manual-pipeline-shortcuts">
              {activeStage.shortcuts.map((sc) => (
                <span key={`${activeStage.id}-${sc.keys}`} className="manual-pipeline-kbd-item">
                  <kbd>{sc.keys}</kbd>
                  <span>{bt(sc.label.ko, sc.label.en)}</span>
                </span>
              ))}
            </dd>
          </div>
          <div>
            <dt>{bt("다음 공정 인계물", "Deliverable")}</dt>
            <dd>{bt(activeStage.deliverableState.ko, activeStage.deliverableState.en)}</dd>
          </div>
        </dl>

        {activeStage.id === "stage-3d" ? (
          <div
            className="manual-pipeline-3d-strip"
            aria-label={bt("3D 스테이지 4단계 순서", "4-step 3D stage sequence")}
          >
            {MANUAL_THREE_SUBSTAGES.map((substage) => {
              const rawHref = substage.sectionAnchor
                ? `${manualArticleHref(substage.articleId)}#${substage.sectionAnchor}`
                : manualArticleHref(substage.articleId);
              const targetHref = preserveManualReturnQuery(rawHref, currentSearch);
              return (
                <Link
                  key={substage.badge}
                  to={targetHref}
                  onClick={onNavigate}
                  className="manual-pipeline-3d-card"
                >
                  <span className="manual-pipeline-3d-badge">{substage.badge}</span>
                  <strong>{bt(substage.title.ko, substage.title.en)}</strong>
                  <span>{bt(substage.detail.ko, substage.detail.en)}</span>
                </Link>
              );
            })}
          </div>
        ) : null}

        <div className="manual-pipeline-grid">
          <div className="manual-pipeline-checklist">
            <div className="manual-pipeline-checklist-head">
              <h4>
                {bt(
                  `다음 단계로 넘어가기 전 체크리스트 (${completedInStage}/${activeStage.checks.length})`,
                  `Readiness checklist before next stage (${completedInStage}/${activeStage.checks.length})`,
                )}
              </h4>
              {completedInStage > 0 ? (
                <button
                  type="button"
                  onClick={resetStageChecks}
                  className="manual-pipeline-reset"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  {bt("단계 체크 초기화", "Reset stage")}
                </button>
              ) : null}
            </div>
            <ul>
              {activeStage.checks.map((item) => {
                const checked = Boolean(checkedMap[item.id]);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleCheck(item.id)}
                      className="manual-pipeline-check-btn"
                    >
                      <span
                        className="manual-pipeline-check-box"
                        data-checked={checked ? "true" : "false"}
                        aria-hidden="true"
                      >
                        {checked ? <Check size={13} /> : null}
                      </span>
                      <span>{bt(item.label.ko, item.label.en)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="manual-pipeline-side">
            <div className="manual-pipeline-tip">
              <div className="manual-pipeline-tip-head">
                <Lightbulb size={15} aria-hidden="true" />
                <strong>{bt("이 공정에서 자주 막히는 지점", "Stage tip")}</strong>
              </div>
              <p>{bt(activeStage.blockerTip.ko, activeStage.blockerTip.en)}</p>
            </div>

            <div className="manual-pipeline-links">
              <span className="manual-pipeline-links-label">
                {bt("함께 이어지는 사이트 공정 · 문서", "Connected surfaces & guides")}
              </span>
              <div className="manual-pipeline-chip-row">
                {activeStage.companionArticleIds.map((id) => {
                  const doc = findManualArticle(id);
                  if (!doc) return null;
                  return (
                    <Link
                      key={id}
                      to={preserveManualReturnQuery(manualArticleHref(id), currentSearch)}
                      onClick={onNavigate}
                      className="manual-pipeline-doc-chip"
                      lang="ko"
                    >
                      {doc.title}
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  );
                })}
                {activeStage.ecosystemLinks.map((bridge) => (
                  <Link
                    key={bridge.id}
                    to={bridge.href}
                    onClick={onNavigate}
                    className="manual-pipeline-doc-chip manual-pipeline-eco-chip"
                  >
                    {bt(bridge.label.ko, bridge.label.en)}
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>

        {nextStage ? (
          <div className="manual-pipeline-footer">
            <span>
              {bt(
                `이 단계 준비가 끝났다면 다음은 ${nextStage.shortLabel.ko} 단계예요.`,
                `Once ready, continue to ${nextStage.shortLabel.en}.`,
              )}
            </span>
            <button
              type="button"
              className="manual-secondary"
              onClick={() => setActiveStageId(nextStage.id)}
            >
              {bt(`${nextStage.shortLabel.ko} 안내 보기`, `View ${nextStage.shortLabel.en}`)}
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * 개별 매뉴얼 문서 상단에 놓이는 "현재 공정 위치 · 이전/다음 공정 브리지".
 */
export function ManualArticleStageBridge({
  article,
  currentSearch = "",
}: {
  readonly article: Pick<ManualArticle, "id">;
  readonly currentSearch?: string;
}) {
  const bt = useBilingual("StudioManualPage.stageBridge");
  const resolved = resolveManualStageForArticle(article.id);
  if (!resolved) return null;
  const { stage, previousStage, nextStage } = resolved;

  return (
    <nav
      className="manual-stage-bridge manual-no-print"
      aria-label={bt("5단계 제작 공정 위치", "Position in 5-stage workflow")}
      data-testid="manual-article-stage-bridge"
    >
      <div className="manual-stage-bridge-top">
        <span className="manual-stage-bridge-label">
          <Compass size={14} aria-hidden="true" />
          {bt(
            `전체 5단계 공정 중 ${stage.stepNumber}단계 · ${stage.shortLabel.ko}`,
            `Stage ${stage.stepNumber} of 5 · ${stage.shortLabel.en}`,
          )}
        </span>
        <div className="manual-stage-bridge-neighbors">
          {previousStage ? (
            <Link
              to={preserveManualReturnQuery(manualArticleHref(previousStage.primaryArticleId), currentSearch)}
              className="manual-stage-bridge-jump"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              {bt(`이전 공정: ${previousStage.shortLabel.ko}`, `Prev: ${previousStage.shortLabel.en}`)}
            </Link>
          ) : null}
          {nextStage ? (
            <Link
              to={preserveManualReturnQuery(manualArticleHref(nextStage.primaryArticleId), currentSearch)}
              className="manual-stage-bridge-jump"
            >
              {bt(`다음 공정: ${nextStage.shortLabel.ko}`, `Next: ${nextStage.shortLabel.en}`)}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </div>

      <ol className="manual-stage-bridge-track">
        {MANUAL_PIPELINE_STAGES.map((candidate) => {
          const current = candidate.id === stage.id;
          return (
            <li key={candidate.id} data-current={current ? "true" : "false"} data-manual-domain={PIPELINE_STAGE_DOMAIN[candidate.id]}>
              <Link
                to={preserveManualReturnQuery(manualArticleHref(candidate.primaryArticleId), currentSearch)}
                aria-current={current ? "step" : undefined}
              >
                <span aria-hidden="true">{candidate.stepNumber}</span>
                <span>{bt(candidate.shortLabel.ko, candidate.shortLabel.en)}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** 스튜디오 통합 도움말 홈 하단에 배치되는 5단계 공정 매뉴얼 빠른 이동 스트립. */
export function HelpHubPipelineQuickGuide() {
  const bt = useBilingual("StudioHelpHubDialog.pipeline");
  const studioOriginPath =
    typeof window !== "undefined" &&
    (window.location.pathname === "/studio" || window.location.pathname.startsWith("/studio/")) &&
    window.location.pathname !== "/studio/manual" &&
    !window.location.pathname.startsWith("/studio/manual/")
      ? `${window.location.pathname}${window.location.search}`
      : null;

  return (
    <section aria-label={bt("5단계 제작 공정 빠른 안내", "5-stage workflow quick guide")}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold tracking-wide text-fg-3">
          {bt("5단계 제작 공정 매뉴얼", "5-stage workflow guides")}
        </h3>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {MANUAL_PIPELINE_STAGES.map((stage) => {
          const baseHref = manualArticleHref(stage.primaryArticleId);
          const stageHref = studioOriginPath
            ? `${baseHref}?returnTo=${encodeURIComponent(studioOriginPath)}&intent=manual-deep-link`
            : baseHref;
          return (
            <a
              key={stage.id}
              href={stageHref}
              target="_blank"
              rel="noopener noreferrer"
              data-manual-domain={PIPELINE_STAGE_DOMAIN[stage.id]}
              className="flex min-h-16 flex-col justify-between rounded-xl border border-line bg-card p-2.5 text-left transition hover:border-accent/45 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]"
            >
              <span className="flex items-center justify-between gap-1 font-mono text-xs font-semibold tabular-nums text-accent">
                <span>{stage.stepNumber}</span>
                <ExternalLink className="size-3 text-fg-3" aria-hidden="true" />
              </span>
              <span className="mt-1 block text-xs font-semibold text-fg">
                {bt(stage.shortLabel.ko, stage.shortLabel.en)}
              </span>
            </a>
          );
        })}
      </div>
    </section>
  );
}
