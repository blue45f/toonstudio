import {
  type ComfyWorkflowTemplateId,
  type ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";
import { Activity, CheckCircle2, Download, Lightbulb, RotateCcw, SlidersHorizontal, Thermometer } from "lucide-react";
import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { StudioDetailSection } from "../components/StudioDetailSection";
import { stageScenarioYieldPrescriptionToFreshIdeas } from "../editorial-remix/pacing/scenario-yield-prescription";

import { auditScenarioRetakeAndConfounders } from "./scenario-retake-confounder-audit";
import { useScenarioDeviceScope, type ScenarioDeviceGuard } from "./scenario-device-store";
import {
  clearScenarioRuntimeYieldEvents,
  computeScenarioRuntimeYieldSummary,
  evaluateHybridPipelineReadiness,
  inspectScenarioContinuityDiagnostics,
  importLegacyScenarioRuntimeYieldEvents,
  loadScenarioRuntimeYieldEvents,
  serializeScenarioRuntimeYieldCsv,
  subscribeScenarioRuntimeYield,
  type ScenarioRuntimeYieldEvent,
} from "./scenario-runtime-yield-telemetry";
import {
  splitLayeredRoundtripIntent,
  stageRuntimeTelemetryFeedbackToFreshIdeas,
} from "./scenario-yield-editorial-remix-feedback";

export interface ScenarioRuntimeYieldTelemetryPanelProps {
  readonly actorId: string | null;
  readonly graph: ScenarioNodeGraphDocument;
  readonly comfyTemplateId: ComfyWorkflowTemplateId;
  readonly comfyGuideImageName: string;
  readonly comfyFaceRefImageName: string;
  readonly hasStagedGuide: boolean;
  readonly hasStagedFace: boolean;
  readonly renderedCutCount: number;
}

const ACTION_BTN =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

function formatDuration(durationMs: number, unitSec: string): string {
  if (durationMs <= 0) return "0ms";
  if (durationMs < 1000) return `${durationMs}ms`;
  return `${(durationMs / 1000).toFixed(1)}${unitSec}`;
}

function downloadUtf8Csv(fileName: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ScenarioRuntimeYieldTelemetryPanel({
  actorId,
  graph,
  comfyTemplateId,
  comfyGuideImageName,
  comfyFaceRefImageName,
  hasStagedGuide,
  hasStagedFace,
  renderedCutCount,
}: ScenarioRuntimeYieldTelemetryPanelProps): JSX.Element {
  const bt = useBilingual("ScenarioRuntimeYieldTelemetryPanel");
  const { epoch: deviceEpoch, capture: captureDeviceScope } = useScenarioDeviceScope(actorId);
  const projectEpoch = useMemo(() => ({ projectId: graph.projectId }), [graph.projectId]);
  const latestProjectEpoch = useRef(projectEpoch);
  latestProjectEpoch.current = projectEpoch;
  const [events, setEvents] = useState<readonly ScenarioRuntimeYieldEvent[]>([]);
  const [storageError, setStorageError] = useState("");
  const [ready, setReady] = useState(false);
  const [changing, setChanging] = useState(false);
  const refresh = useRef<() => Promise<void>>(async () => undefined);
  const [feedbackNotice, setFeedbackNotice] = useState<string>("");

  useEffect(() => {
    const valid = captureDeviceScope();
    let active = true; let sequence = 0;
    const current = () => active && valid();
    setEvents([]); setReady(false); setChanging(false); setStorageError("");
    const reload = async () => {
      const issued = ++sequence;
      try {
        const loaded = await loadScenarioRuntimeYieldEvents(actorId, graph.projectId, current);
        if (current() && issued === sequence) { setEvents(loaded); setStorageError(""); }
      } catch { if (current() && issued === sequence) setStorageError("제작 기록을 읽지 못했어요. 기존 원문과 현재 표시는 보존했어요."); }
      finally { if (current() && issued === sequence) setReady(true); }
    };
    refresh.current = reload;
    void reload();
    const unsubscribe = subscribeScenarioRuntimeYield(actorId, graph.projectId, () => { void reload(); });
    return () => { active = false; unsubscribe(); };
  }, [actorId, graph.projectId, deviceEpoch, captureDeviceScope]);

  const changeRecords = async (action: (current: ScenarioDeviceGuard) => Promise<void>): Promise<void> => {
    const authCurrent = captureDeviceScope();
    const valid = () => authCurrent() && latestProjectEpoch.current === projectEpoch;
    if (!ready || changing || !valid()) return;
    setChanging(true); setStorageError("");
    try { await action(valid); if (valid()) await refresh.current(); }
    catch (cause) { if (valid()) setStorageError(cause instanceof Error ? cause.message : "제작 기록을 저장하지 못했어요. 기존 기록은 보존했어요."); }
    finally { if (valid()) setChanging(false); }
  };

  const summary = useMemo(
    () => computeScenarioRuntimeYieldSummary(events),
    [events],
  );
  const retouchBreakdown = useMemo(
    () => splitLayeredRoundtripIntent(events, summary.comfyAdoptions),
    [events, summary.comfyAdoptions],
  );
  const continuity = useMemo(
    () => inspectScenarioContinuityDiagnostics(graph),
    [graph],
  );
  const hasFaceAnchor = Boolean(comfyFaceRefImageName.trim()) || hasStagedFace;
  const confounderReport = useMemo(
    () =>
      auditScenarioRetakeAndConfounders({
        graph,
        events,
        activeTemplateId: comfyTemplateId,
        hasFaceAnchor,
      }),
    [graph, events, comfyTemplateId, hasFaceAnchor],
  );
  const readiness = useMemo(
    () =>
      evaluateHybridPipelineReadiness({
        graph,
        comfyTemplateId,
        comfyGuideImageName,
        comfyFaceRefImageName,
        hasStagedGuide,
        hasStagedFace,
        renderedCutCount,
        layeredRoundtripCount: summary.layeredRoundtripCount,
      }),
    [
      graph,
      comfyTemplateId,
      comfyGuideImageName,
      comfyFaceRefImageName,
      hasStagedGuide,
      hasStagedFace,
      renderedCutCount,
      summary.layeredRoundtripCount,
    ],
  );

  const secUnit = bt("초", "s");
  const secondaryWarningCount =
    confounderReport.evidenceRows.filter((row) => row.hasConfounderWarning).length
    + continuity.diagnostics.filter((diag) => diag.severity === "warn").length;
  const secondaryCheckCount =
    confounderReport.evidenceRows.length + continuity.diagnostics.length;

  return (
    <section
      aria-label={bt(
        "실행 수율·연속성 점검",
        "Execution yield telemetry and continuity diagnostics",
      )}
      data-testid="scenario-runtime-yield-panel"
      className="space-y-3 rounded-2xl border border-line bg-panel p-3.5 text-xs [word-break:keep-all]"
    >
      {storageError && <p role="alert" className="text-bad">{storageError}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity size={15} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="font-bold text-fg">
            {bt(
              "실행 수율 · 색온도 연속성 · 3단계 준비 점검",
              "Execution yield, color continuity and 3-step hybrid lock",
            )}
          </h3>
        </div>
        <span className="font-mono text-xs tabular-nums text-fg-2">
          {bt(`누적 기록 ${summary.totalEvents}건`, `Logged runs ${summary.totalEvents}`)} ·{" "}
          {bt("복합 준비", "Hybrid ready")} {readiness.completedSteps}/{readiness.totalSteps}
        </span>
      </div>

      <div
        data-testid="scenario-hybrid-readiness-bar"
        className="grid gap-2 sm:grid-cols-3"
      >
        {readiness.steps.map((step) => (
          <div
            key={step.stepCode}
            data-testid={`hybrid-readiness-step-${step.stepCode}`}
            data-ready={step.ready ? "true" : "false"}
            className={cn(
              "rounded-xl border px-3 py-2",
              step.ready
                ? "border-good/45 bg-card text-fg"
                : "border-line bg-card/65 text-fg-2",
            )}
          >
            <div className="flex items-center justify-between gap-1.5 font-semibold tabular-nums">
              <span>
                {step.stepCode} · {step.titleKo}
              </span>
              <CheckCircle2
                size={14}
                aria-hidden="true"
                className={step.ready ? "text-good" : "text-fg-2/45"}
              />
            </div>
            <p className="mt-0.5 text-xs leading-5 text-fg-2">
              {step.detailKo}
            </p>
          </div>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <dt className="text-xs text-fg-2">
            {bt("첫 시도 채택률 (ComfyUI)", "ComfyUI 1-pass rate")}
          </dt>
          <dd
            data-testid="yield-kpi-onepass-rate"
            className="mt-0.5 font-mono text-sm font-bold tabular-nums text-fg"
          >
            {summary.comfyOnePassRatePercent}% ({summary.comfyAdoptions}/
            {summary.comfyRuns})
          </dd>
        </div>
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <dt className="text-xs text-fg-2">
            {bt("평균 렌더 시간", "Avg render latency")}
          </dt>
          <dd
            data-testid="yield-kpi-avg-latency"
            className="mt-0.5 font-mono text-sm font-bold tabular-nums text-fg"
          >
            {formatDuration(summary.averageComfyDurationMs, secUnit)}
          </dd>
        </div>
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <dt className="text-xs text-fg-2">
            {bt("말풍선 안전영역 적용", "Balloon safe-zone runs")}
          </dt>
          <dd
            data-testid="yield-kpi-safezone-count"
            className="mt-0.5 font-mono text-sm font-bold tabular-nums text-fg"
          >
            {bt(`${summary.balloonSafeZoneRuns}회`, `${summary.balloonSafeZoneRuns} runs`)}
          </dd>
        </div>
        <div className="rounded-xl border border-line bg-card px-3 py-2">
          <dt className="text-xs text-fg-2">
            {bt("2D 보정 전송", "2D stage retouches")}
          </dt>
          <dd
            data-testid="yield-kpi-roundtrip-count"
            className="mt-0.5 font-mono text-sm font-bold tabular-nums text-fg"
          >
            {bt(
              `${summary.layeredRoundtripCount}회 (${summary.layeredRoundtripRatioPercent}%)`,
              `${summary.layeredRoundtripCount} (${summary.layeredRoundtripRatioPercent}%)`,
            )}
          </dd>
          <dd
            data-testid="yield-kpi-roundtrip-breakdown"
            className="mt-0.5 font-mono text-xs tabular-nums text-fg-2"
          >
            {bt(
              `선화 ${retouchBreakdown.structuralLineartReworkCount} · 채색 ${retouchBreakdown.coloringPolishCount}`,
              `Line ${retouchBreakdown.structuralLineartReworkCount} · Color ${retouchBreakdown.coloringPolishCount}`,
            )}
          </dd>
        </div>
        <div className="col-span-2 rounded-xl border border-line bg-card px-3 py-2 sm:col-span-1">
          <dt className="text-xs text-fg-2">
            {bt("씬 색온도·구도 연속성", "Scene continuity score")}
          </dt>
          <dd
            data-testid="yield-kpi-continuity-score"
            className="mt-0.5 font-mono text-sm font-bold tabular-nums text-fg"
          >
            {bt(`${continuity.continuityScore}점`, `${continuity.continuityScore} pts`)}
          </dd>
        </div>
      </dl>

      <details
        data-testid="scenario-secondary-telemetry-details"
        className="group rounded-xl border border-line bg-card"
      >
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>
              {bt(
                "재촬영 원인 · 씬 색온도 연속성 상세 진단",
                "Retake causes & scene color continuity diagnostics",
              )}
            </span>
          </span>
          <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums">
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold",
                secondaryWarningCount > 0 ? "bg-warn/12 text-warn" : "bg-panel text-fg-2",
              )}
            >
              {secondaryWarningCount > 0
                ? bt(
                  `주의 ${secondaryWarningCount}건 · 진단 ${secondaryCheckCount}건`,
                  `${secondaryWarningCount} warnings · ${secondaryCheckCount} checks`,
                )
                : bt(`진단 ${secondaryCheckCount}건`, `${secondaryCheckCount} checks`)}
            </span>
            <span className="text-xs font-semibold text-accent group-open:hidden">
              {bt("펼치기", "Expand")}
            </span>
            <span className="hidden text-xs font-semibold text-accent group-open:inline">
              {bt("접기", "Collapse")}
            </span>
          </span>
        </summary>

        <div className="space-y-3 border-t border-line p-3">
          <div
            data-testid="scenario-retake-confounder-card"
            className="space-y-2 rounded-xl border border-line bg-panel/60 p-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                <SlidersHorizontal size={13} className="shrink-0 text-accent" aria-hidden="true" />
                {bt(
                  "재촬영 비율 · 모션 원인 분리 진단",
                  "Director retake yield & motion confounder isolation",
                )}
              </span>
              <span
                data-testid="retake-overhead-badge"
                className="font-mono text-xs tabular-nums text-fg-2"
              >
                {bt(
                  `총 ${confounderReport.totalShots}샷 · 추가 리테이크 ${confounderReport.extraRetakeCount}회 (${confounderReport.retakeOverheadPercent}%)`,
                  `${confounderReport.totalShots} shots · ${confounderReport.extraRetakeCount} extra retakes (${confounderReport.retakeOverheadPercent}%)`,
                )}
              </span>
            </div>
            <p
              data-testid="retake-confounder-headline"
              className="text-xs font-semibold text-fg-2"
            >
              {confounderReport.headlinePrescriptionKo}
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              {confounderReport.evidenceRows.map((row) => (
                <div
                  key={row.templateId}
                  data-testid={`retake-confounder-row-${row.templateId}`}
                  className={cn(
                    "rounded-lg border px-2.5 py-2 text-xs",
                    row.hasConfounderWarning
                      ? "border-warn/50 bg-card"
                      : "border-line bg-card/75",
                  )}
                >
                  <div className="flex items-center justify-between gap-1 font-semibold text-fg">
                    <span>{row.templateLabelKo}</span>
                    <span className="font-mono text-xs tabular-nums text-accent">
                      {row.observedValueKo}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-fg-2">{row.confounderGuardKo}</p>
                  <p className="mt-0.5 text-xs leading-5 text-fg-3">{row.prescriptionKo}</p>
                </div>
              ))}
            </div>
          </div>

          <div
            data-testid="scenario-continuity-diagnostics"
            className="space-y-2 rounded-xl border border-line bg-panel/60 p-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Thermometer size={13} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="font-semibold text-fg">
                  {bt("씬별 목표 색온도 흐름", "Target Kelvin timeline")}
                </span>
                {continuity.kelvinTimeline.map((point) => (
                  <span
                    key={point.sceneNumber}
                    className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2"
                  >
                    #{point.sceneNumber} {point.timeLabelKo} {point.kelvin}K
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="runtime-yield-send-fresh-ideas-btn"
                  onClick={() => {
                    const { analysis } = stageRuntimeTelemetryFeedbackToFreshIdeas({
                      graph,
                      events,
                    });
                    setFeedbackNotice(analysis.prescriptionHeadlineKo);
                  }}
                  className={cn(ACTION_BTN, "border-accent/50 text-accent")}
                >
                  <Lightbulb size={13} aria-hidden="true" />
                  {bt(
                    "연속성 보정안을 Fresh Ideas로 보내기",
                    "Send yield & continuity fix to Fresh Ideas",
                  )}
                </button>
                <button
                  type="button"
                  data-testid="runtime-yield-stage-corrective-seed-btn"
                  disabled={!ready || changing}
                  onClick={() => {
                    void changeRecords(async (current) => {
                      const { prescription, handoffPacket } =
                        await stageScenarioYieldPrescriptionToFreshIdeas({
                          graph,
                          events,
                          actorId,
                          stageToScenarioNodeQueue: true,
                          current,
                        });
                      if (!current()) return;
                      setFeedbackNotice(
                        `${handoffPacket.prescriptionKo} (${prescription.correctiveStoryboardPacket.cuts.length}컷 교정 콘티 시드를 상단 노드 그래프 수신함에 올렸어요.)`,
                      );
                    });
                  }}
                  className={ACTION_BTN}
                >
                  <Lightbulb size={13} aria-hidden="true" />
                  {bt(
                    "보정 3컷 콘티 초안 만들기",
                    "Stage corrective 3-cut storyboard seed",
                  )}
                </button>
              </div>
            </div>
            {continuity.diagnostics.map((diag) => (
              <p
                key={diag.id}
                className={cn(
                  "text-xs leading-5",
                  diag.severity === "warn" ? "font-semibold text-bad" : "text-good",
                )}
              >
                {diag.titleKo} · <span className="font-normal text-fg-2">{diag.detailKo}</span>
              </p>
            ))}
            {feedbackNotice ? (
              <p
                role="status"
                data-testid="runtime-yield-feedback-status"
                className="text-xs font-semibold text-accent"
              >
                {feedbackNotice}
              </p>
            ) : null}
          </div>
        </div>
      </details>

      <StudioDetailSection
        title={bt(
          "템플릿별 실행 통계 · CSV 내보내기",
          "Per-template yield breakdown and UTF-8 CSV export",
        )}
        summary={bt(`${summary.comfyRuns}건`, `${summary.comfyRuns} runs`)}
      >
        <div className="overflow-x-auto overscroll-contain">
          <table
            data-testid="scenario-template-yield-table"
            className="w-full min-w-[34rem] border-collapse text-left text-xs tabular-nums"
          >
            <thead>
              <tr className="border-b border-line text-fg-2">
                <th className="py-1.5 pr-2 font-semibold">{bt("작업 템플릿", "Template")}</th>
                <th className="px-2 py-1.5 font-semibold">{bt("실행", "Runs")}</th>
                <th className="px-2 py-1.5 font-semibold">{bt("첫 시도 채택", "1-pass")}</th>
                <th className="px-2 py-1.5 font-semibold">{bt("평균 시간", "Avg latency")}</th>
                <th className="px-2 py-1.5 font-semibold">{bt("안전영역", "Safe-zone")}</th>
                <th className="pl-2 py-1.5 font-semibold">{bt("2D 보정", "2D retouch")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {summary.templateRows.map((row) => (
                <tr key={row.templateId} data-testid={`yield-row-${row.templateId}`}>
                  <td className="py-1.5 pr-2 font-semibold text-fg">{row.labelKo}</td>
                  <td className="px-2 py-1.5 font-mono">{row.runs}</td>
                  <td className="px-2 py-1.5 font-mono">
                    {row.adoptions} ({row.onePassRatePercent}%)
                  </td>
                  <td className="px-2 py-1.5 font-mono">
                    {formatDuration(row.averageDurationMs, secUnit)}
                  </td>
                  <td className="px-2 py-1.5 font-mono">{row.safeZoneMaskRuns}</td>
                  <td className="pl-2 py-1.5 font-mono">{row.roundtripRetouches}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-xs text-fg-2">
            {bt(
              "원고 대사·프롬프트·인증 토큰은 CSV에 포함하지 않고 수율·지연 수치만 기록해요.",
              "Manuscript prose, prompts and tokens are excluded from telemetry and CSV exports.",
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="runtime-yield-export-csv-btn"
              onClick={() => {
                const csv = serializeScenarioRuntimeYieldCsv({
                  projectId: graph.projectId,
                  events,
                });
                downloadUtf8Csv(`${graph.projectId}-runtime-yield.csv`, csv);
              }}
              className={ACTION_BTN}
            >
              <Download size={14} aria-hidden="true" />
              {bt("CSV 내보내기", "Export UTF-8 CSV")}
            </button>
            <button
              type="button"
              disabled={!ready || changing || events.length === 0}
              data-testid="runtime-yield-clear-btn"
              onClick={() => { void changeRecords((current) => clearScenarioRuntimeYieldEvents(actorId, graph.projectId, current)); }}
              className={ACTION_BTN}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {bt("기록 비우기", "Reset telemetry")}
            </button>
            <button type="button" className={ACTION_BTN} disabled={!ready || changing || !actorId} onClick={() => {
              void changeRecords(async (current) => {
                if (!await importLegacyScenarioRuntimeYieldEvents(actorId, graph.projectId, current)) throw new Error("이미 기기에 저장된 기록이 있거나 가져올 이전 기록이 없어요.");
              });
            }}>{bt("이전 기기 제작 기록 가져오기", "Import earlier device production records")}</button>
          </div>
        </div>
      </StudioDetailSection>
    </section>
  );
}
