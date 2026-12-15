/**
 * 확장 전문 도구 서랍 내부의 인터랙티브 실행 스테이지(React.lazy 전용).
 *
 * - UI 준비 완료 모듈(24종): 동적 로드된 실제 React 컴포넌트를 마운트한다.
 * - 엔진 준비 완료 모듈(56종): 실제 로드된 모듈의 export를 검사하고 예시 데이터로 실행해 결과를 이 화면에만 보인다.
 *   엔진 15종은 값을 조절해 [예시로 실행해 보기]를 할 수 있다. 어느 쪽도 사용자 문서·작업 사본에 쓰지 않는다(REA 14회차).
 *   예전 "작업공간에 적용"이 남긴 기록은 "이전 기록(문서에는 반영되지 않았어요)"으로만 보이고 지울 수 있다.
 *   같은 일을 실제 원고에 하는 도구가 있으면(PatchMatch → 그림 레이어 AI 지우기, 음성 → 모션 웹툰 '음성 켜기') 맨 위
 *   카드(StudioExpandedEngineRealToolCard)로 잇는다.
 * - 초기 정적 그래프(`studio-eager-graph`)를 0바이트도 늘리지 않는다.
 */
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Play,
  RotateCcw,
  Compass,
  Wrench,
  X,
} from "lucide-react";
import {
  Component,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactElement,
  type ReactNode,
} from "react";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import type { StudioExpandedEcosystemCommand } from "../shortcuts/studio-expanded-ecosystem-commands";
import type { PageState } from "../project/page-state";
import { StudioExpandedEngineRealToolCard } from "./StudioExpandedEngineRealToolCard";
import { StudioExpandedToolUiStage } from "./StudioExpandedToolUiStage";
import {
  getEcosystemLazyEntry,
  isDeferredEcosystemModule,
  type StudioEcosystemLoadedModule,
} from "./studio-ecosystem-lazy-registry";
import {
  executeLiveEngineSample,
  executeNamedModuleExport,
  inspectLoadedEcosystemModule,
  type LiveEngineExecutionReport,
} from "./studio-expanded-tool-engine-runner";
import {
  clearLegacyEngineSampleRecords,
  hasLegacyEngineSampleRecord,
  resolveActiveExpandedProjectId,
} from "./studio-expanded-tool-live-adapters";
import {
  getExpandedEngineSampleAdapter,
  runExpandedEngineSampleAdapter,
  type ExpandedSampleParamValue,
  type ExpandedSampleRunReport,
} from "./studio-expanded-tool-sample-adapters";
import type { StudioExpandedToolCardModel } from "./studio-expanded-tools-catalog";
import { useStudioExpandedToolLiveNotice } from "./use-studio-expanded-tool-live-notice";

import "./studio-expanded-tool-sample-i18n";

export interface StudioExpandedToolRunnerHostProps {
  readonly command: StudioExpandedEcosystemCommand;
  readonly card: StudioExpandedToolCardModel;
  readonly loadedModule: StudioEcosystemLoadedModule;
  readonly projectId?: string;
  readonly onBack: () => void;
  readonly onCloseDrawer?: () => void;
  readonly onCommitSeededCanvasPages?: (pages: readonly PageState[], summary: string) => void;
}

interface ErrorBoundaryProps {
  readonly toolLabel: string;
  readonly onBack: () => void;
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

class ToolRunnerErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 오류 상태는 getDerivedStateFromError에서 포착해 복구 UI로 안내한다.
  }

  private readonly handleRetry = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        data-testid="expanded-tool-runner-error"
        className="space-y-3 rounded-xl border border-bad/40 bg-bad/10 p-4 text-fg [word-break:keep-all]"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-bad" aria-hidden />
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold text-fg">
              {this.props.toolLabel} 화면을 표시하는 중 문제가 생겼어요
            </h3>
            <p className="text-xs leading-relaxed text-fg-2">
              {this.state.error.message || "예상하지 못한 렌더링 오류가 발생했어요."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="expanded-tool-runner-retry"
            onClick={this.handleRetry}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            다시 불러오기
          </button>
          <button
            type="button"
            onClick={this.props.onBack}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent/10 px-3 text-xs font-medium text-accent transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            도구 목록으로 돌아가기
          </button>
        </div>
      </div>
    );
  }
}

interface EngineToolStageProps {
  readonly command: StudioExpandedEcosystemCommand;
  readonly loadedModule: Record<string, unknown>;
  readonly primaryExportName?: string;
  readonly projectId: string;
  readonly onActivity: (message: string) => void;
  readonly onCloseDrawer?: () => void;
}

type Translate = ReturnType<typeof useT>;

/** 예시 실행 결과를 화면 보고서로 옮긴다(요약 문구는 화면 언어로). */
function toEngineReport(run: ExpandedSampleRunReport, t: Translate): LiveEngineExecutionReport {
  if (run.status === "error") {
    const message = run.errorMessage ?? run.jsonPreview;
    return {
      status: "error", input: "sample", invokedExportName: run.invokedExportName, elapsedMs: run.elapsedMs, resultType: run.resultType,
      summaryLines: [t("studio.expandedToolSample.result.errorDetail", { message }, "오류 내용: {message}")],
      jsonPreview: run.jsonPreview, errorMessage: run.errorMessage,
    };
  }
  const lines: string[] = run.invokedExportName ? [t("studio.expandedToolSample.result.invoked", { name: run.invokedExportName }, "실행한 함수: {name}")] : [];
  if (run.summary) lines.push(t(run.summary[0], run.summaryValues, run.summary[1]));
  return { status: "ok", input: "sample", invokedExportName: run.invokedExportName, elapsedMs: run.elapsedMs, resultType: run.resultType, summaryLines: lines, jsonPreview: run.jsonPreview };
}

/** 결과 머리말. 무엇을 넣어 실행했든 문서에는 반영하지 않았다고 함께 밝힌다. */
function resultHeading(report: LiveEngineExecutionReport, t: Translate): string {
  if (report.status === "error") return t("studio.expandedToolSample.result.error", "예시 실행 중 오류가 났어요. 오류 내용을 확인해 주세요.");
  if (report.status === "inspect-only") return t("studio.expandedToolSample.result.inspect", "모듈 구조만 확인했어요 · 문서에는 반영하지 않아요");
  if (report.input === "no-args") return t("studio.expandedToolSample.result.export", "함수를 인자 없이 실행했어요 · 문서에는 반영하지 않아요");
  return t("studio.expandedToolSample.result.sample", "예시 데이터로 모듈을 실행했어요 · 문서에는 반영하지 않아요");
}

const CHIP_BTN = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const RUN_BTN = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent px-4 text-xs font-semibold text-on-accent transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function EngineToolStage({
  command,
  loadedModule,
  primaryExportName,
  projectId,
  onActivity,
  onCloseDrawer,
}: EngineToolStageProps): ReactElement {
  const t = useT();
  const inspection = useMemo(() => inspectLoadedEcosystemModule(loadedModule), [loadedModule]);
  const sampleAdapter = getExpandedEngineSampleAdapter(command.panelLoaderId);
  const [report, setReport] = useState<LiveEngineExecutionReport | null>(null);
  const [params, setParams] = useState<Record<string, ExpandedSampleParamValue>>(() => ({ ...(sampleAdapter?.defaultParams ?? {}) }));
  const [hasLegacyRecord, setHasLegacyRecord] = useState(() => hasLegacyEngineSampleRecord(projectId, command.panelLoaderId));
  const runSampleButtonRef = useRef<HTMLButtonElement | null>(null);

  const handleRunSample = () => {
    setReport(
      sampleAdapter
        ? toEngineReport(runExpandedEngineSampleAdapter(command.panelLoaderId, loadedModule, params), t)
        : executeLiveEngineSample(command.panelLoaderId, loadedModule, primaryExportName),
    );
  };

  const handleClearLegacy = () => {
    clearLegacyEngineSampleRecords(projectId, [command.panelLoaderId]);
    // 저장이 거절되면 저장소가 그대로라서, 다시 읽어 실제로 지워졌는지 확인한다.
    const remaining = hasLegacyEngineSampleRecord(projectId, command.panelLoaderId);
    // 지워지면 누른 단추가 상자째 사라져 초점이 문서 끝으로 빠진다. 같은 패널의 [예시로 실행해 보기]로 옮겨 둔다.
    if (!remaining) runSampleButtonRef.current?.focus();
    setHasLegacyRecord(remaining);
    onActivity(remaining
      ? t("studio.expandedToolSample.legacy.clearFailed", "이전 기록을 지우지 못했어요. 잠시 뒤 다시 시도해 주세요.")
      : t("studio.expandedToolSample.legacy.cleared", "이전 기록을 지웠어요. 원고는 그대로예요."));
  };

  return (
    <div data-testid="expanded-tool-engine-stage" className="space-y-4 [word-break:keep-all]">
      {/* 실제 원고에 같은 일을 하는 도구가 있으면 그리로 잇는다(없으면 아무것도 그리지 않는다) */}
      <StudioExpandedEngineRealToolCard loaderId={command.panelLoaderId} onCloseDrawer={onCloseDrawer} />
      {/* 엔진 15종: 값을 조절해 예시 데이터로 실행한다(문서에는 반영하지 않는다) */}
      {sampleAdapter ? (
        <section
          data-testid="expanded-tool-live-adapter-panel"
          className="space-y-3 rounded-xl border border-accent/40 bg-card p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-accent">
                <Compass className="h-4 w-4 shrink-0" aria-hidden />
                <span>{t(sampleAdapter.title[0], sampleAdapter.title[1])}</span>
              </div>
              <p className="text-xs leading-relaxed text-fg-2">{t(sampleAdapter.description[0], sampleAdapter.description[1])}</p>
              <p className="text-xs leading-relaxed text-fg-3">
                {t("studio.expandedToolSample.intro", "실제 엔진 모듈을 예시 데이터로 실행해 봐요. 결과는 여기에만 보이고 원고에는 들어가지 않아요.")}
              </p>
            </div>
            <span
              data-testid="expanded-tool-document-apply-status"
              className="shrink-0 rounded-md border border-line bg-panel px-2 py-1 text-xs font-medium text-fg-2"
            >
              {t("studio.expandedToolSample.badge", "문서 반영: 아직 지원하지 않아요")}
            </span>
          </div>

          {hasLegacyRecord ? (
            <div
              data-testid="expanded-tool-legacy-record"
              className="space-y-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs"
            >
              <p className="font-semibold text-fg-2">{t("studio.expandedToolSample.legacy.title", "이전 기록(문서에는 반영되지 않았어요)")}</p>
              <p className="leading-relaxed text-fg-3">
                {t("studio.expandedToolSample.legacy.body", "예전 '작업공간에 적용'은 예시 데이터로만 실행하고 이 기록만 남겼어요. 원고는 바뀌지 않았어요.")}
              </p>
              <button type="button" data-testid="expanded-tool-legacy-record-clear" onClick={handleClearLegacy} className={CHIP_BTN}>
                {t("studio.expandedToolSample.legacy.clear", "이전 기록 지우기")}
              </button>
            </div>
          ) : null}

          <div className="grid gap-2.5 sm:grid-cols-2">
            {sampleAdapter.controls.map((control) => {
              const currentValue = params[control.key] ?? sampleAdapter.defaultParams[control.key];
              if (control.kind === "select") {
                return (
                  <label key={control.key} className="block space-y-1 text-xs">
                    <span className="font-semibold text-fg-2">{control.labelKo}</span>
                    <select
                      aria-label={control.labelKo}
                      data-testid={`live-param-${control.key}`}
                      value={String(currentValue ?? "")}
                      onChange={(event) => {
                        const val = event.currentTarget.value;
                        setParams((prev) => ({ ...prev, [control.key]: val }));
                      }}
                      className="min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {control.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.labelKo}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              }
              if (control.kind === "range") {
                const numericVal = typeof currentValue === "number" ? currentValue : control.min;
                return (
                  <label key={control.key} className="block space-y-1 rounded-lg border border-line bg-panel px-2.5 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-fg-2">{control.labelKo}</span>
                      <span className="font-mono font-semibold tabular-nums text-fg">
                        {numericVal}
                        {control.unitKo ?? ""}
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label={control.labelKo}
                      data-testid={`live-param-${control.key}`}
                      min={control.min}
                      max={control.max}
                      step={control.step}
                      value={numericVal}
                      onChange={(event) => {
                        const nextNum = event.currentTarget.valueAsNumber;
                        setParams((prev) => ({ ...prev, [control.key]: nextNum }));
                      }}
                      className="h-6 w-full cursor-pointer accent-accent"
                    />
                  </label>
                );
              }
              if (control.kind === "toggle") {
                const checked = Boolean(currentValue);
                return (
                  <label
                    key={control.key}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg"
                  >
                    <input
                      type="checkbox"
                      data-testid={`live-param-${control.key}`}
                      checked={checked}
                      onChange={(event) => {
                        const nextChecked = event.currentTarget.checked;
                        setParams((prev) => ({ ...prev, [control.key]: nextChecked }));
                      }}
                      className="size-4 accent-accent"
                    />
                    <span>{control.labelKo}</span>
                  </label>
                );
              }
              return (
                <label key={control.key} className="block space-y-1 text-xs sm:col-span-2">
                  <span className="font-semibold text-fg-2">{control.labelKo}</span>
                  <input
                    type="text"
                    aria-label={control.labelKo}
                    data-testid={`live-param-${control.key}`}
                    value={String(currentValue ?? "")}
                    placeholder={control.placeholderKo}
                    onChange={(event) => {
                      const nextText = event.currentTarget.value;
                      setParams((prev) => ({ ...prev, [control.key]: nextText }));
                    }}
                    className="min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  />
                </label>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={runSampleButtonRef}
              type="button"
              data-testid="expanded-tool-engine-run-sample"
              onClick={handleRunSample}
              className={RUN_BTN}
            >
              <Play className="h-3.5 w-3.5" aria-hidden />
              {t("studio.expandedToolSample.run", "예시로 실행해 보기")}
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-3 rounded-xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                <Cpu className="h-4 w-4 shrink-0" aria-hidden />
                <span>{t("studio.expandedToolSample.engine.loaded", "엔진 모듈을 불러왔어요")}</span>
              </div>
              <p className="text-xs leading-relaxed text-fg-2">
                {command.competitorAliases[0]?.conceptNote ?? "동적 로드된 엔진 모듈을 바로 점검하고 실행할 수 있어요."}
              </p>
              <p className="text-xs leading-relaxed text-fg-3">
                {t("studio.expandedToolSample.intro", "실제 엔진 모듈을 예시 데이터로 실행해 봐요. 결과는 여기에만 보이고 원고에는 들어가지 않아요.")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                data-testid="expanded-tool-document-apply-status"
                className="shrink-0 rounded-md border border-line bg-panel px-2 py-1 text-xs font-medium text-fg-2"
              >
                {t("studio.expandedToolSample.badge", "문서 반영: 아직 지원하지 않아요")}
              </span>
              <span className="shrink-0 rounded-md border border-line bg-panel px-2 py-1 text-xs font-medium tabular-nums text-fg-2">
                내보내기 {inspection.totalExports}건
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-testid="expanded-tool-engine-run-sample" onClick={handleRunSample} className={RUN_BTN}>
              <Play className="h-3.5 w-3.5" aria-hidden />
              {t("studio.expandedToolSample.run", "예시로 실행해 보기")}
            </button>
            <span className="text-xs tabular-nums text-fg-3">
              함수 {inspection.functions.length}개 · 상수 {inspection.constants.length}개
            </span>
          </div>
        </section>
      )}

      {report ? (
        <section
          aria-live="polite"
          data-testid="expanded-tool-engine-result"
          data-execution-status={report.status}
          className={cn(
            "space-y-2.5 rounded-xl border p-4",
            report.status === "error" ? "border-bad/40 bg-bad/10" : "border-accent/40 bg-card",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
              {report.status === "error" ? (
                <AlertTriangle className="h-4 w-4 text-bad" aria-hidden />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-accent" aria-hidden />
              )}
              <span>{resultHeading(report, t)}</span>
            </div>
            <span className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">
              {report.elapsedMs.toFixed(2)} ms
            </span>
          </div>

          <ul className="space-y-1 text-xs text-fg-2">
            {report.summaryLines.map((line, idx) => (
              <li key={`${idx}-${line}`} className="break-words">
                {line}
              </li>
            ))}
          </ul>

          <details className="rounded-lg border border-line bg-panel">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between px-3 text-xs font-medium text-fg">
              <span>{t("studio.expandedToolSample.result.details", { type: report.resultType }, "상세 결과 보기 ({type})")}</span>
            </summary>
            <pre className="max-h-56 overflow-auto overscroll-contain border-t border-line p-3 font-mono text-xs text-fg-2">
              {report.jsonPreview}
            </pre>
          </details>
        </section>
      ) : null}

      <section className="space-y-2 rounded-xl border border-line bg-card p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-fg">실제 불러온 함수 목록</h3>
          <span className="text-xs tabular-nums text-fg-3">{inspection.functions.length}개</span>
        </div>
        {inspection.functions.length === 0 ? (
          <p className="text-xs text-fg-3">호출 가능한 함수 내보내기가 없어요.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {inspection.functions.slice(0, 24).map((fn) =>
              fn.arity === 0 && !fn.name.endsWith("Error") ? (
                <button
                  key={fn.name}
                  type="button"
                  data-testid={`engine-export-fn-${fn.name}`}
                  onClick={() => setReport(executeNamedModuleExport(loadedModule, fn.name))}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/50 bg-panel px-2.5 text-xs text-fg transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Play className="h-3 w-3 shrink-0 text-accent" aria-hidden />
                  <code className="break-all font-mono text-xs">{fn.name}</code>
                </button>
              ) : (
                <span
                  key={fn.name}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2"
                >
                  <code className="break-all font-mono text-xs text-fg">{fn.name}</code>
                  <span className="tabular-nums text-fg-3">({fn.arity})</span>
                </span>
              ),
            )}
          </div>
        )}
      </section>

      {inspection.constants.length > 0 ? (
        <details className="rounded-xl border border-line bg-card">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between px-3.5 text-xs font-semibold text-fg">
            <span>내장 상수 · 프리셋</span>
            <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs tabular-nums text-fg-2">
              {inspection.constants.length}
            </span>
          </summary>
          <ul className="divide-y divide-line border-t border-line px-3.5 py-1 text-xs">
            {inspection.constants.slice(0, 20).map((item) => (
              <li key={item.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <code className="break-all font-mono text-fg">{item.name}</code>
                <span className="text-fg-3">{item.valueSummary}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

export function StudioExpandedToolRunnerHost({
  command,
  card,
  loadedModule,
  projectId,
  onBack,
  onCloseDrawer,
  onCommitSeededCanvasPages,
}: StudioExpandedToolRunnerHostProps): ReactElement {
  const t = useT();
  const resolvedProjectId = resolveActiveExpandedProjectId(projectId);
  // 알림 영역은 늘 그려 두고 글자만 바꾼다(글자와 함께 새로 붙으면 화면 읽기 프로그램이 놓치기 쉽다).
  const activity = useStudioExpandedToolLiveNotice();
  const activityNotice = (
    <p
      role="status"
      aria-live="polite"
      data-testid="expanded-tool-workbench-activity"
      className={activity.notice ? "rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg-2" : "sr-only"}
    >
      {activity.notice}
    </p>
  );
  const lazyEntry = getEcosystemLazyEntry(command.panelLoaderId);
  const primaryExportName = lazyEntry?.primaryExportName;

  const isDeferred = isDeferredEcosystemModule(loadedModule);
  const hasUiComponent =
    !isDeferred &&
    card.status === "ui-ready" &&
    Boolean(primaryExportName && typeof loadedModule[primaryExportName] === "function");

  return (
    <div
      data-testid="studio-expanded-tool-runner"
      data-runner-tool-id={command.id}
      data-runner-mode={isDeferred ? "deferred" : hasUiComponent ? "ui-ready" : "engine-ready"}
      className="flex min-h-0 flex-1 flex-col overflow-x-hidden bg-canvas text-fg [word-break:keep-all]"
    >
      {/* 상단 실행 헤더 */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            data-testid="expanded-tool-runner-back"
            onClick={onBack}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            <span>도구 목록</span>
            <kbd className="hidden rounded border border-line bg-panel px-1 py-0.5 font-mono text-xs text-fg-2 sm:inline">
              Esc
            </kbd>
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="truncate text-sm font-semibold text-fg">{command.koreanLabel}</h3>
              <span
                className={cn(
                  "shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-medium",
                  hasUiComponent ? "border-accent/50 bg-accent/10 text-accent" : "border-line bg-card text-fg-2",
                )}
              >
                {hasUiComponent
                  ? t("studio.expandedToolSample.mode.panel", "패널 실행 중")
                  : t("studio.expandedToolSample.mode.engine", "엔진 예시 실행")}
              </span>
            </div>
            {card.shortcutKeycaps.length > 0 ? (
              <div className="mt-1 flex flex-wrap items-center gap-1" aria-label={`단축키 ${command.shortcut}`}>
                {card.shortcutKeycaps.map((cap) => (
                  <kbd
                    key={cap}
                    className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs text-fg-2"
                  >
                    {cap}
                  </kbd>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {onCloseDrawer ? (
          <button
            type="button"
            data-testid="expanded-tool-runner-close"
            onClick={onCloseDrawer}
            aria-label="확장 전문 도구 서랍 닫기"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </header>

      {/* 스크롤 가능한 도구 실행 본문 */}
      <div
        data-testid="expanded-tool-runner-body"
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-3 sm:p-4"
      >
        {isDeferred ? (
          <div className="space-y-2 rounded-xl border border-line bg-card p-4 text-xs text-fg-2">
            <div className="flex items-center gap-1.5 font-semibold text-fg">
              <Wrench className="h-4 w-4 text-fg-2" aria-hidden />
              <span>준비 중인 기능</span>
            </div>
            <p>{command.unavailableReason ?? loadedModule.unavailableReason}</p>
          </div>
        ) : hasUiComponent && primaryExportName ? (
          <ToolRunnerErrorBoundary key={command.id} toolLabel={command.koreanLabel} onBack={onBack}>
            <div data-testid="expanded-tool-ui-stage" className="min-w-0 space-y-3">
              <StudioExpandedToolUiStage
                loaderId={command.panelLoaderId}
                primaryExportName={primaryExportName}
                loadedModule={loadedModule}
                projectId={resolvedProjectId}
                onBack={onBack}
                onCloseDrawer={onCloseDrawer}
                onActivity={activity.show}
                onCommitSeededCanvasPages={onCommitSeededCanvasPages}
              />
              {activityNotice}
            </div>
          </ToolRunnerErrorBoundary>
        ) : (
          <div className="min-w-0 space-y-3">
            <EngineToolStage
              key={`${command.id}:${resolvedProjectId}`}
              command={command}
              loadedModule={loadedModule}
              primaryExportName={primaryExportName}
              projectId={resolvedProjectId}
              onActivity={activity.announce}
              onCloseDrawer={onCloseDrawer}
            />
            {activityNotice}
          </div>
        )}
      </div>
    </div>
  );
}
