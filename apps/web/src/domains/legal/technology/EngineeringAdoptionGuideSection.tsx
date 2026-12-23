import { Check, Copy, Layers3, ShieldAlert } from "lucide-react";
import { useState, type ReactElement } from "react";

import { EngineeringCodeBlock } from "./EngineeringCodeBlock";
import { EngineeringFold } from "./EngineeringFold";
import {
  EXTERNAL_WEBAPP_ADOPTION_GUIDES,
  type BilingualGuideText,
  type ExternalAdoptionBlueprint,
} from "./engineering-guides-data";

import { copyText } from "@/shared/lib/copy-text";
import { cx } from "@/shared/lib/cx";

interface EngineeringAdoptionGuideSectionProps {
  readonly locale: "ko" | "en";
}

const COPY = {
  ko: {
    heading: "핵심 구조 옮기기",
    subtitle:
      "브라우저의 한계(WASM64 메모리, 1,000획 누적 지연, 오프라인 저장, WebGPU 폴백, 번들 폭증, AI 병렬 부채)를 풀며 검증한 구조 여섯 가지를 다른 웹앱으로 옮기는 순서입니다.",
    tablistAria: "독자 기술 도입 가이드 아키텍처 선택",
    problemLabel: "해결하려는 병목",
    metricLabel: "저장소에서 잰 값",
    stepsLabel: "도입 순서",
    drillLabel: "운영 전 실패 훈련",
    anchorsLabel: "저장소의 구현 파일",
    copyChecklist: "체크리스트 복사",
    copiedChecklist: "체크리스트 복사됨",
    copyFailed: "복사 실패 · 다시 눌러 주세요",
  },
  en: {
    heading: "Adopt the core architecture",
    subtitle:
      "Replicable engineering patterns from ToonStudio covering WASM64 dual-ABI bootstrapping, O(1) cumulative tile compositing, SQLite/OPFS + Yjs CRDT, WebGPU + Canvas2D fallback, intent preloaders, and automated ratchet harnesses.",
    tablistAria: "Select portable architecture adoption guide",
    problemLabel: "Target Bottleneck",
    metricLabel: "Verified Measured Baseline",
    stepsLabel: "4-Step Adoption Procedure",
    drillLabel: "Pre-Release Failure Drill",
    anchorsLabel: "Verified Reference Implementations in Repository",
    copyChecklist: "Copy Adoption Checklist (Markdown)",
    copiedChecklist: "Checklist copied",
    copyFailed: "Copy failed · try again",
  },
} as const;

function pick(text: BilingualGuideText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

function formatAdoptionChecklistMarkdown(
  guide: ExternalAdoptionBlueprint,
  locale: "ko" | "en",
): string {
  const steps = guide.adoptionSteps
    .map((s) => `- [ ] Step ${s.stepNumber}: ${pick(s.title, locale)} — ${pick(s.action, locale)}`)
    .join("\n");
  const refs = guide.repoAnchors.map((r) => `- \`${r}\``).join("\n");
  return [
    `# ${pick(guide.title, locale)}`,
    ``,
    `> ${pick(guide.verifiedMetric, locale)}`,
    ``,
    `## Steps`,
    steps,
    ``,
    `## Failure Drill`,
    `- ${pick(guide.failureDrill, locale)}`,
    ``,
    `## Reference Paths`,
    refs,
  ].join("\n");
}

export function EngineeringAdoptionGuideSection({
  locale,
}: EngineeringAdoptionGuideSectionProps): ReactElement {
  const [selectedId, setSelectedId] = useState<ExternalAdoptionBlueprint["id"]>(
    "wasm64-dual-abi-bootstrap",
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFailedId, setCopyFailedId] = useState<string | null>(null);
  const copy = COPY[locale];

  const activeGuide =
    EXTERNAL_WEBAPP_ADOPTION_GUIDES.find((item) => item.id === selectedId) ??
    EXTERNAL_WEBAPP_ADOPTION_GUIDES[0];

  const handleCopyChecklist = async (): Promise<void> => {
    const markdown = formatAdoptionChecklistMarkdown(activeGuide, locale);
    const ok = await copyText(markdown);
    setCopiedId(ok ? activeGuide.id : null);
    setCopyFailedId(ok ? null : activeGuide.id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === activeGuide.id ? null : prev));
      setCopyFailedId((prev) => (prev === activeGuide.id ? null : prev));
    }, 2500);
  };

  return (
    <EngineeringFold
      id="adoption-architecture"
      titleId="adoption-architecture-title"
      title={copy.heading}
      badge={EXTERNAL_WEBAPP_ADOPTION_GUIDES.length}
      icon={Layers3}
    >
      <p className="break-keep text-sm leading-7 text-fg-2">{copy.subtitle}</p>

      <div
        role="group"
        aria-label={copy.tablistAria}
        className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
      >
        {EXTERNAL_WEBAPP_ADOPTION_GUIDES.map((guide) => {
          const isSelected = guide.id === activeGuide.id;
          return (
            <button
              key={guide.id}
              type="button"
              id={`adoption-tab-${guide.id}`}
              aria-pressed={isSelected}
              aria-controls="adoption-tabpanel"
              data-testid={`adoption-tab-${guide.id}`}
              onClick={() => setSelectedId(guide.id)}
              className={cx(
                "flex min-h-11 flex-col items-start justify-center rounded-2xl border px-3.5 py-2.5 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]",
                isSelected
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-accent",
              )}
            >
              <span
                className="text-xs font-bold text-accent"
              >
                {pick(guide.badge, locale)}
              </span>
              <span className="mt-0.5 break-keep text-xs font-bold leading-5">
                {pick(guide.title, locale)}
              </span>
            </button>
          );
        })}
      </div>

      <article
        id="adoption-tabpanel"
        aria-labelledby={`adoption-tab-${activeGuide.id}`}
        data-testid={`adoption-panel-${activeGuide.id}`}
        className="mt-6 grid gap-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-3xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
              <Layers3 size={14} aria-hidden="true" />
              <span>{pick(activeGuide.targetAudience, locale)}</span>
            </p>
            <h3 className="mt-1 break-keep text-lg font-bold text-fg sm:text-xl">
              {pick(activeGuide.title, locale)}
            </h3>
          </div>
          <button
            type="button"
            data-testid="adoption-copy-checklist-btn"
            onClick={handleCopyChecklist}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-bold text-fg-2 transition-colors duration-150 hover:border-accent/45 hover:text-accent motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]"
          >
            {copiedId === activeGuide.id ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copiedId === activeGuide.id ? copy.copiedChecklist : copyFailedId === activeGuide.id ? copy.copyFailed : copy.copyChecklist}</span>
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="text-xs leading-6 text-fg-2">
            <p className="font-bold text-fg">{copy.problemLabel}</p>
            <p className="mt-1 break-keep">{pick(activeGuide.problem, locale)}</p>
          </div>
          <div className="text-xs leading-6 text-fg-2">
            <p className="font-bold text-good">{copy.metricLabel}</p>
            <p className="mt-1 break-keep">{pick(activeGuide.verifiedMetric, locale)}</p>
          </div>
        </div>

        <div>
          <p className="text-xs font-bold text-fg">{copy.stepsLabel}</p>
          <ol className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            {activeGuide.adoptionSteps.map((step) => (
              <li
                key={step.stepNumber}
                className="text-xs leading-6"
              >
                <p className="font-bold text-fg">
                  <span className="mr-1.5 text-accent">0{step.stepNumber}.</span>
                  {pick(step.title, locale)}
                </p>
                <p className="mt-1 break-keep text-fg-2">{pick(step.action, locale)}</p>
              </li>
            ))}
          </ol>
        </div>

        <EngineeringCodeBlock
          title={pick(activeGuide.codeTitle, locale)}
          sourcePath={activeGuide.primaryRepoAnchor}
          language="ts"
          code={activeGuide.snippet}
        />

        <div className="grid gap-3 md:grid-cols-2">
          <div className="text-xs leading-6 text-fg-2">
            <p className="inline-flex items-center gap-1.5 font-bold text-warn">
              <ShieldAlert size={14} aria-hidden="true" />
              <span>{copy.drillLabel}</span>
            </p>
            <p className="mt-1 break-keep">{pick(activeGuide.failureDrill, locale)}</p>
          </div>
          <div className="text-xs leading-6">
            <p className="font-bold text-fg">{copy.anchorsLabel}</p>
            <ul className="mt-1.5 space-y-1 font-mono text-xs text-fg-2">
              {activeGuide.repoAnchors.map((anchor) => (
                <li key={anchor} className="truncate" title={anchor}>
                  {anchor}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </article>
    </EngineeringFold>
  );
}
