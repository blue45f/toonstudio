import {
  ArrowLeft,
  ArrowRight,
  Calculator,
  Check,
  Copy,
  ExternalLink,
  Search,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buildReturnContextHref, describeReturnContext, type ReturnContext } from "@/shared/navigation/return-context";

import {
  MANUAL_CANVAS_WORKLOAD_PRESETS,
  MANUAL_CROSS_TOOL_CONCEPTS,
  MANUAL_PLATFORM_SPEC_PRESETS,
  preserveManualReturnQuery,
  simulateManualExportSpec,
  type ManualConceptDomain,
  type ManualPlatformPresetId,
} from "./manual-workbench-model";
import { manualArticleHref } from "./studio-manual-search";

import "./manual-interactive-workbench.css";

/**
 * 스튜디오 편집기·3D·발행 화면에서 `F1` 또는 공정 가이드 링크(`?returnTo=...&intent=manual-deep-link`)로
 * `/studio/manual`에 진입했을 때, 읽던 문서를 마치고 원래 작업 화면으로 1초 만에 복귀시키는 상단 배너.
 */
export function ManualOriginReturnBanner({
  context,
  lang,
  onDismiss,
}: {
  readonly context: ReturnContext;
  readonly lang: "ko" | "en";
  readonly onDismiss: () => void;
}) {
  const bt = useBilingual("StudioManualPage.originReturn");
  const { title } = describeReturnContext(context, lang);

  return (
    <section
      className="manual-origin-banner manual-no-print"
      aria-label={bt("작업 화면 복귀 안내", "Return to active workspace")}
      data-testid="manual-origin-return-banner"
    >
      <div className="manual-origin-banner-copy">
        <Undo2 size={16} aria-hidden="true" />
        <strong>
          {bt(
            "작업 중이던 화면에서 매뉴얼을 확인하고 있어요",
            "Viewing the manual from your active workspace",
          )}
        </strong>
        <span className="manual-origin-banner-path">{context.returnTo}</span>
        <span className="manual-sr-only">{title}</span>
      </div>
      <div className="manual-origin-banner-actions">
        <Link to={context.returnTo} className="manual-primary">
          <ArrowLeft size={15} aria-hidden="true" />
          {bt("작업하던 화면으로 돌아가기", "Return to workspace")}
        </Link>
        <button
          type="button"
          onClick={onDismiss}
          className="manual-pipeline-reset"
          aria-label={bt("복귀 안내 닫기", "Dismiss return banner")}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

/**
 * `/studio/manual/export` 문서 안에 배치되는 연재처별 규격·컷 분할·휴대폰 가독성 시뮬레이터.
 * 순수 계산 상태만 사용하며 로컬 저장소를 건드리지 않는다.
 */
export function ManualExportSpecSimulator() {
  const bt = useBilingual("StudioManualPage.exportSim");
  const [presetId, setPresetId] = useState<ManualPlatformPresetId>("naver-standard");
  const [canvasWidthPx, setCanvasWidthPx] = useState<number>(1600);
  const [canvasHeightPx, setCanvasHeightPx] = useState<number>(64000);
  const [panelCount, setPanelCount] = useState<number>(55);
  const [activeWorkloadId, setActiveWorkloadId] = useState<string>("weekly-55");
  const [copiedCli, setCopiedCli] = useState(false);

  const sim = simulateManualExportSpec({
    presetId,
    canvasWidthPx,
    canvasHeightPx,
    panelCount,
  });

  function applyWorkloadPreset(id: string) {
    const found = MANUAL_CANVAS_WORKLOAD_PRESETS.find((item) => item.id === id);
    if (!found) return;
    setActiveWorkloadId(found.id);
    setCanvasWidthPx(found.canvasWidthPx);
    setCanvasHeightPx(found.canvasHeightPx);
    setPanelCount(found.panelCount);
  }

  async function copyCliCommand() {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(sim.cliCommand);
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 1800);
    } catch {
      // 클립보드 권한 차단 시 코드 블록 직접 선택 복사를 지원한다.
    }
  }

  return (
    <section
      className="manual-sim-box manual-no-print"
      aria-labelledby="manual-export-sim-title"
      data-testid="manual-export-spec-simulator"
    >
      <div className="manual-sim-head">
        <div>
          <span className="manual-eyebrow">{bt("출고 규격 계산기", "Export spec calculator")}</span>
          <h3 id="manual-export-sim-title">
            {bt(
              "내 원고 분할 장수 · 휴대폰 최소 글자 크기 미리 계산하기",
              "Preview slice count & mobile-safe font size",
            )}
          </h3>
          <p>
            {bt(
              "연재처와 작업 캔버스 크기를 고르면 축소 배율, 1280px 기준 분할 장수, 휴대폰(375px 폭) 대사 최소 크기를 바로 알려 드려요.",
              "Select a platform and canvas size to calculate scale ratio, 1280px slice count, and minimum readable font size on a 375px phone.",
            )}
          </p>
        </div>
        <div className="manual-sim-presets" role="group" aria-label={bt("원고 분량 예시", "Sample episode workloads")}>
          {MANUAL_CANVAS_WORKLOAD_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={activeWorkloadId === preset.id}
              onClick={() => applyWorkloadPreset(preset.id)}
              className="manual-sim-preset-btn"
            >
              {bt(preset.label.ko, preset.label.en)}
            </button>
          ))}
        </div>
      </div>

      <div className="manual-sim-controls">
        <label className="manual-sim-field">
          <span>{bt("목표 연재처 규격", "Target platform")}</span>
          <select
            aria-label={bt("목표 연재처 규격", "Target platform")}
            value={presetId}
            onChange={(event) => setPresetId(event.target.value as ManualPlatformPresetId)}
          >
            {MANUAL_PLATFORM_SPEC_PRESETS.map((item) => (
              <option key={item.id} value={item.id}>
                {bt(item.label.ko, item.label.en)}
              </option>
            ))}
          </select>
        </label>

        <label className="manual-sim-field">
          <span>{bt("원본 가로 폭 (px)", "Canvas width (px)")}</span>
          <input
            type="number"
            min={600}
            max={8000}
            step={10}
            value={canvasWidthPx}
            onChange={(event) => {
              setActiveWorkloadId("custom");
              setCanvasWidthPx(Number(event.target.value));
            }}
          />
        </label>

        <label className="manual-sim-field">
          <span>{bt("원본 전체 세로 길이 (px)", "Total height (px)")}</span>
          <input
            type="number"
            min={1280}
            max={400000}
            step={500}
            value={canvasHeightPx}
            onChange={(event) => {
              setActiveWorkloadId("custom");
              setCanvasHeightPx(Number(event.target.value));
            }}
          />
        </label>

        <label className="manual-sim-field">
          <span>{bt("예상 컷 수", "Panel count")}</span>
          <input
            type="number"
            min={1}
            max={250}
            step={1}
            value={panelCount}
            onChange={(event) => {
              setActiveWorkloadId("custom");
              setPanelCount(Number(event.target.value));
            }}
          />
        </label>
      </div>

      <dl className="manual-sim-metrics">
        <div>
          <dt>{bt("출고 가로 폭 · 배율", "Output width & scale")}</dt>
          <dd>
            {sim.preset.targetWidthPx}px ({sim.scalePercentText})
            <small>
              {bt(
                `출고 총 세로 약 ${sim.outputHeightPx.toLocaleString("en-US")}px`,
                `Scaled height ~${sim.outputHeightPx.toLocaleString("en-US")}px`,
              )}
            </small>
          </dd>
        </div>

        <div>
          <dt>{bt("예상 분할 이미지 수", "Estimated slices")}</dt>
          <dd>
            {bt(`${sim.estimatedSliceCount}장`, `${sim.estimatedSliceCount} slices`)}
            <small>
              {bt(
                `${sim.preset.sliceHeightPx}px 분할 · 장당 ${sim.preset.maxSliceMegabytes}MB 이하`,
                `${sim.preset.sliceHeightPx}px per slice · <=${sim.preset.maxSliceMegabytes}MB`,
              )}
            </small>
          </dd>
        </div>

        <div>
          <dt>{bt("원본 대사 최소 글자 크기", "Min canvas font size")}</dt>
          <dd>
            {sim.minCanvasDialogueFontPx}px+
            <small>
              {bt(
                "휴대폰 375px 폭에서 13px 이상 유지",
                "Keeps >=13px legibility on 375px phones",
              )}
            </small>
          </dd>
        </div>

        <div>
          <dt>{bt("권장 컷 사이 호흡 여백", "Recommended panel gap")}</dt>
          <dd>
            {sim.recommendedCutGapCanvasPx}px+
            <small>
              {bt(
                `컷당 출고 평균 높이 ${sim.avgOutputPerPanelPx}px`,
                `Avg ${sim.avgOutputPerPanelPx}px output height/panel`,
              )}
            </small>
          </dd>
        </div>
      </dl>

      <p className="manual-sim-note">
        <Calculator size={14} aria-hidden="true" style={{ display: "inline", verticalAlign: "-2px", marginRight: "6px" }} />
        {bt(sim.preset.note.ko, sim.preset.note.en)}
        {sim.totalBudgetWarning
          ? bt(
              ` · 분량이 길어 회차 합계 용량(${sim.preset.maxTotalMegabytes}MB)에 가까워질 수 있으니 JPG/WebP 압축률을 함께 점검하세요.`,
              ` · Total size may approach the ${sim.preset.maxTotalMegabytes}MB episode cap; check JPG/WebP compression.`,
            )
          : ""}
      </p>

      <div className="manual-sim-cli">
        <code>{sim.cliCommand}</code>
        <button type="button" onClick={() => { void copyCliCommand(); }} className="manual-pipeline-reset">
          {copiedCli ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copiedCli ? bt("복사됨", "Copied") : bt("검수 명령 복사", "Copy CLI check")}
        </button>
      </div>
    </section>
  );
}

const DOMAIN_TABS: readonly {
  readonly id: ManualConceptDomain;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "all", ko: "전체 개념", en: "All concepts" },
  { id: "drawing", ko: "드로잉·채색", en: "Drawing & color" },
  { id: "three", ko: "3D·배경", en: "3D & background" },
  { id: "comic", ko: "식자·소재", en: "Lettering & assets" },
  { id: "output", ko: "저장·출고", en: "Save & export" },
];

/**
 * 다른 그래픽·3D 도구에서 쓰던 익숙한 작업 개념으로 ToonStudio의 대응 기능·단축키·매뉴얼 문서를
 * 1초 만에 찾아 주는 인터랙티브 빠른 변환 가이드.
 */
export function ManualCrossToolTranslator({
  currentSearch = "",
  onNavigate,
  onApplySearchKeyword,
}: {
  readonly currentSearch?: string;
  readonly onNavigate: () => void;
  readonly onApplySearchKeyword?: (keyword: string) => void;
}) {
  const bt = useBilingual("StudioManualPage.translator");
  const [domain, setDomain] = useState<ManualConceptDomain>("all");

  const visibleConcepts =
    domain === "all"
      ? MANUAL_CROSS_TOOL_CONCEPTS
      : MANUAL_CROSS_TOOL_CONCEPTS.filter((item) => item.domain === domain);

  return (
    <section
      className="manual-translator manual-no-print"
      aria-labelledby="manual-translator-title"
      data-testid="manual-cross-tool-translator"
    >
      <div className="manual-section-heading">
        <span className="manual-eyebrow">{bt("익숙한 개념으로 찾기", "Find by familiar concept")}</span>
        <h2 id="manual-translator-title">
          {bt("쓰던 작업 용어로 찾는 기능 · 단축키 변환표", "Concept-to-feature & shortcut finder")}
        </h2>
        <p>
          {bt(
            "평소 쓰던 드로잉·3D·식자 용어가 ToonStudio에서는 어떤 도구와 단축키에 해당하는지 한눈에 연결해 드려요.",
            "Map everyday drawing, 3D, and lettering concepts straight to ToonStudio's tools, shortcuts, and guides.",
          )}
        </p>
      </div>

      <div className="manual-translator-shell">
        <div
          className="manual-translator-filters"
          role="group"
          aria-label={bt("작업 분야 필터", "Filter by workflow domain")}
        >
          <Sparkles size={15} aria-hidden="true" style={{ color: "var(--manual-accent)" }} />
          {DOMAIN_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={domain === tab.id}
              onClick={() => setDomain(tab.id)}
              className="manual-sim-preset-btn"
            >
              {bt(tab.ko, tab.en)}
            </button>
          ))}
        </div>

        <ul className="manual-translator-list">
          {visibleConcepts.map((item) => {
            const rawDocHref = item.sectionAnchor
              ? `${manualArticleHref(item.articleId)}#${item.sectionAnchor}`
              : manualArticleHref(item.articleId);
            const docHref = preserveManualReturnQuery(rawDocHref, currentSearch);
            const launchHref = buildReturnContextHref(item.workspaceHref, {
              returnTo: manualArticleHref(item.articleId),
              intent: "manual-deep-link",
            });
            return (
              <li key={item.id} className="manual-translator-row">
                <span className="manual-translator-familiar">
                  {bt(item.familiarTerm.ko, item.familiarTerm.en)}
                </span>
                <span className="manual-translator-feature">
                  {bt(item.studioFeature.ko, item.studioFeature.en)}
                </span>
                <kbd className="manual-translator-kbd">{item.shortcut}</kbd>
                <div className="manual-translator-actions">
                  <Link to={docHref} onClick={onNavigate} className="manual-translator-link">
                    {bt("문서 보기", "Read guide")}
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                  <a
                    href={launchHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="manual-translator-link"
                  >
                    {bt("열기", "Open")}
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                  {onApplySearchKeyword ? (
                    <button
                      type="button"
                      onClick={() => onApplySearchKeyword(item.searchKeyword)}
                      className="manual-translator-link"
                      aria-label={bt(`${item.searchKeyword} 검색`, `Search ${item.searchKeyword}`)}
                    >
                      <Search size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
