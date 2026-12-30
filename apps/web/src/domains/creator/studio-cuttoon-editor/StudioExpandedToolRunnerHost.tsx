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
  ChevronDown,
  Play,
  RotateCcw,
  Compass,
  Wrench,
  X,
} from "lucide-react";
import {
  Component,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactElement,
  type ReactNode,
} from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { expandedToolName } from "../shortcuts/studio-expanded-tool-names";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import type { StudioExpandedEcosystemCommand } from "../shortcuts/studio-expanded-ecosystem-commands";
import type { PageState } from "../project/page-state";
import { StudioExpandedEngineRealToolCard } from "./StudioExpandedEngineRealToolCard";
import { StudioExpandedSamplePicture } from "./StudioExpandedSamplePicture";
import { StudioExpandedBrushPreview } from "./StudioExpandedBrushPreview";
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
import { expandedToolHasAction, type StudioExpandedToolCardModel } from "./studio-expanded-tools-catalog";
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
type SampleReport = LiveEngineExecutionReport & { readonly caption?: string };

/** 예시 실행 결과를 화면 보고서로 옮긴다(요약 문구는 화면 언어로). */
function toEngineReport(run: ExpandedSampleRunReport, t: Translate): SampleReport {
  if (run.status === "error") {
    const message = run.errorMessage ?? run.jsonPreview;
    return {
      status: "error", input: "sample", invokedExportName: run.invokedExportName, elapsedMs: run.elapsedMs, resultType: run.resultType,
      summaryLines: [t("studio.expandedToolSample.result.errorDetail", { message }, "오류 내용: {message}")],
      jsonPreview: run.jsonPreview, errorMessage: run.errorMessage,
    };
  }
  const lines: string[] = run.invokedExportName ? [t("studio.expandedToolSample.result.invoked", { name: run.invokedExportName }, "실행한 함수: {name}")] : [];
  const caption = run.summary ? t(run.summary[0], run.summaryValues, run.summary[1]) : "";
  return { status: "ok", input: "sample", invokedExportName: run.invokedExportName, elapsedMs: run.elapsedMs, resultType: run.resultType, caption, summaryLines: lines, jsonPreview: run.jsonPreview };
}

/** 결과 머리말. 무엇을 넣어 실행했든 문서에는 반영하지 않았다고 함께 밝힌다. */
function resultHeading(report: LiveEngineExecutionReport, t: Translate): string {
  if (report.status === "error") return t("studio.expandedToolSample.result.error", "예시 실행 중 오류가 났어요. 오류 내용을 확인해 주세요.");
  if (report.status === "inspect-only") return t("studio.expandedToolSample.result.inspect", "모듈 구조만 확인했어요 · 문서에는 반영하지 않아요");
  if (report.input === "no-args") return t("studio.expandedToolSample.result.export", "함수를 인자 없이 실행했어요 · 문서에는 반영하지 않아요");
  return t("studio.expandedToolSample.result.sample", "예시를 실행했어요. 원고는 그대로예요.");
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
  const bt = useBilingual("StudioExpandedToolRunnerHost");
  const { glyph } = expandedToolName(command);
  const inspection = useMemo(() => inspectLoadedEcosystemModule(loadedModule), [loadedModule]);
  const sampleAdapter = getExpandedEngineSampleAdapter(command.panelLoaderId);
  const [report, setReport] = useState<SampleReport | null>(null);
  const [params, setParams] = useState<Record<string, ExpandedSampleParamValue>>(() => ({ ...(sampleAdapter?.defaultParams ?? {}) }));
  const [hasLegacyRecord, setHasLegacyRecord] = useState(() => hasLegacyEngineSampleRecord(projectId, command.panelLoaderId));
  // 이전 기록을 지운 직후에도 초점이 옮겨 갈 실행 버튼을 접지 않는다.
  const [canFoldSample] = useState(() => expandedToolHasAction(command.panelLoaderId) && !hasLegacyRecord);
  const runSampleButtonRef = useRef<HTMLButtonElement | null>(null);

  const resultRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (report) resultRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [report]);

  const updateParam = (key: string, value: ExpandedSampleParamValue) => {
    setReport(null);
    setParams((previous) => ({ ...previous, [key]: value }));
  };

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

  const sample = (
    <div className="space-y-4">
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
            </div>
            <span
              data-testid="expanded-tool-document-apply-status"
              className="text-xs text-fg-2"
            >
              {t("studio.expandedToolSample.badge", "이 예시는 원고를 바꾸지 않아요.")}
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
                        updateParam(control.key, event.currentTarget.value);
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
                        updateParam(control.key, event.currentTarget.valueAsNumber);
                      }}
                      className="h-11 w-full cursor-pointer accent-accent"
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
                        updateParam(control.key, event.currentTarget.checked);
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
                      updateParam(control.key, event.currentTarget.value);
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
        <section className="flex flex-col items-center gap-3 rounded-xl border border-line bg-card p-5 text-center">
          <ActionIcon icon={Compass} size={48} glyph={glyph} />
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-fg">{t("studio.expandedToolSample.engine.loaded", "예시를 살펴보세요")}</h4>
            <p className="text-xs leading-relaxed text-fg-2">{t("studio.expandedToolSample.intro", "예시 자료로 실행하면 여기서 결과를 볼 수 있어요.")}</p>
            <p className="text-xs leading-relaxed text-fg-2" data-testid="expanded-tool-document-apply-status">
              {t("studio.expandedToolSample.badge", "이 예시는 원고를 바꾸지 않아요.")}
            </p>
          </div>
          <button type="button" data-testid="expanded-tool-engine-run-sample" onClick={handleRunSample} className={RUN_BTN}>
            <Play className="h-3.5 w-3.5" aria-hidden />
            {t("studio.expandedToolSample.run", "예시로 실행해 보기")}
          </button>
        </section>
      )}

      {report ? (
        <section
          ref={resultRef}
          data-testid="expanded-tool-engine-result"
          data-execution-status={report.status}
          className={cn(
            "space-y-2.5 rounded-xl border p-4",
            report.status === "error" ? "border-bad/40 bg-bad/10" : "border-accent/40 bg-card",
          )}
        >
          <div role="status" className="space-y-1 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-fg">
              {report.status === "error"
                ? <AlertTriangle className="h-4 w-4 shrink-0 text-bad" aria-hidden />
                : <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" aria-hidden />}
              <span>{resultHeading(report, t)}</span>
            </div>
            {report.caption && <p className="leading-relaxed text-fg-2 [overflow-wrap:anywhere]">{report.caption}</p>}
          </div>
          {report.status === "ok" && (
            <>
              <StudioExpandedSamplePicture loaderId={command.panelLoaderId} preview={report.jsonPreview} />
              <StudioExpandedBrushPreview loaderId={command.panelLoaderId} preview={report.jsonPreview} />
            </>
          )}
          <details className="group/result rounded-lg border border-line bg-panel">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-medium text-fg">
              {report.status === "error" ? bt("오류 내용 보기", "See error details") : t("studio.expandedToolSample.result.details", "계산 결과 자세히 보기")}
              <ChevronDown className="h-4 w-4 shrink-0 group-open/result:rotate-180" aria-hidden />
            </summary>
            <ul className="space-y-1 px-3 pb-3 text-xs text-fg-2 [overflow-wrap:anywhere]">
              <li className="tabular-nums">{report.elapsedMs.toFixed(2)} ms</li>
              {report.summaryLines.map((line, idx) => <li key={idx}>{line}</li>)}
            </ul>
            <pre className="max-h-56 overflow-auto overscroll-contain border-t border-line p-3 font-mono text-xs text-fg-2">
              {report.jsonPreview}
            </pre>
          </details>
        </section>
      ) : null}

      <details data-testid="expanded-tool-technical-details" className="group/tech rounded-xl border border-line bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3.5 text-xs font-medium text-fg-2">
          {bt("기술 정보", "Technical details")}
          <ChevronDown className="h-4 w-4 group-open/tech:rotate-180" aria-hidden />
        </summary>
        <section className="space-y-2 border-t border-line p-3.5">
          <h4 className="text-xs font-semibold text-fg">
            {bt(`함수 ${inspection.functions.length}개`, `Functions (${inspection.functions.length})`)}
          </h4>
          {inspection.functions.length === 0 ? (
            <p className="text-xs text-fg-3">{bt("표시할 함수가 없어요.", "No available functions.")}</p>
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
                    className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2"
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
              <span>{bt("내장 상수와 프리셋", "Constants and presets")}</span>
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
      </details>
    </div>
  );
  return (
    <div data-testid="expanded-tool-engine-stage" className="space-y-4 [word-break:keep-all]">
      <StudioExpandedEngineRealToolCard loaderId={command.panelLoaderId} onCloseDrawer={onCloseDrawer} />
      {canFoldSample ? (
        <details className="rounded-xl border border-line bg-panel">
          <summary className="min-h-11 cursor-pointer rounded-xl px-3 py-3 text-sm font-semibold text-fg focus-visible:outline-accent">
            {command.panelLoaderId === "clip-vector-sut-package"
              ? bt("글꼴 예시 보기", "View a font example")
              : bt("예시로 연습하기", "Practice with an example")}
          </summary>
          <div className="px-2 pb-2">{sample}</div>
        </details>
      ) : sample}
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
  const bt = useBilingual("StudioExpandedToolRunnerHost");
  const { ko, en } = expandedToolName(command);
  const toolLabel = bt(ko, en);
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
  const hasPanel = hasUiComponent || (!isDeferred && expandedToolHasAction(command.panelLoaderId));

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
            <span>{bt("목록", "Back")}</span>
            <kbd className="hidden rounded border border-line bg-panel px-1 py-0.5 font-mono text-xs text-fg-2 sm:inline">
              Esc
            </kbd>
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-semibold leading-snug text-fg [overflow-wrap:anywhere]">{toolLabel}</h3>
              <span
                className={cn(
                  "shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-medium",
                  hasPanel ? "border-accent/50 bg-accent/10 text-accent" : "border-line bg-card text-fg-2",
                )}
              >
                {hasPanel
                  ? t("studio.expandedToolSample.mode.panel", "작업 패널")
                  : t("studio.expandedToolSample.mode.engine", "예시 전용")}
              </span>
            </div>
          </div>
        </div>

        {onCloseDrawer ? (
          <button
            type="button"
            data-testid="expanded-tool-runner-close"
            onClick={onCloseDrawer}
            aria-label={bt("확장 전문 도구 서랍 닫기", "Close expanded tools")}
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
              <span>{bt("준비 중인 기능", "Coming soon")}</span>
            </div>
            <p>{command.unavailableReason ?? loadedModule.unavailableReason}</p>
          </div>
        ) : hasUiComponent && primaryExportName ? (
          <ToolRunnerErrorBoundary key={command.id} toolLabel={toolLabel} onBack={onBack}>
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
