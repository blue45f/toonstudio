import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";

import { SwitchIndicator } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";

import "./legal-scene.css";


const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AccessibilityLab", ko, en);

const COPY = {
  ko: {
    title: "직접 써보기",
    scope: "미리보기에만 적용돼요",
    textSize: "미리보기 글자 크기",
    contrast: "강한 대비",
    motion: "모션 감소",
    reset: "체험 초기화",
    saveComplete: "저장 완료",
    previewTitle: "접근 가능한 작업 상태",
    previewAction: "포커스 확인 버튼",
    limitationsTitle: "현재 알려진 지원 범위",
    review: "접근성 지원 기준 검토일: 2026년 9월 16일",
  },
  en: {
    title: "Try it",
    scope: "Applies to the preview only",
    textSize: "Preview text size",
    contrast: "Stronger contrast",
    motion: "Reduce motion",
    reset: "Reset preview",
    saveComplete: "SAVE COMPLETE",
    previewTitle: "An accessible work state",
    previewAction: "Check focus button",
    limitationsTitle: "Known support boundaries",
    review: "Accessibility support criteria reviewed: September 16, 2026",
  },
} as const;

const LIMITATIONS = {
  ko: [
    ["캔버스 직접 조작", "드로잉과 3D 관절 조작은 포인터 중심 기능이 남아 있으며 키보드 대체 경로를 확대하고 있습니다."],
    ["복잡한 그래프·3D", "동등한 설명을 기능별로 보강 중이며 핵심 상태와 오류는 텍스트로 제공합니다."],
    ["외부 소재", "마켓 이미지·영상의 대체 텍스트 품질은 제작자 입력에 따라 달라질 수 있습니다."],
  ],
  en: [
    ["Direct canvas input", "Drawing and 3D joint manipulation still include pointer-first operations; keyboard alternatives continue to expand."],
    ["Complex graphs and 3D", "Equivalent descriptions are being improved while essential status and errors remain available as text."],
    ["External assets", "Alternative text quality for marketplace media can depend on creator-provided metadata."],
  ],
} as const;

export function AccessibilityLab() {
  useBilingualI18nRevision();


  const copy = bi((COPY).ko, (COPY).en);
  const [textScale, setTextScale] = useState(100);
  const [strongContrast, setStrongContrast] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const reset = () => {
    setTextScale(100);
    setStrongContrast(false);
    setReducedMotion(false);
  };

  return (
    <>
      <section className="rounded-lg border border-line bg-panel p-4 sm:p-5" aria-labelledby="accessibility-lab-title">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-card text-accent">
            <SlidersHorizontal size={18} aria-hidden="true" />
          </span>
          <h2 id="accessibility-lab-title" className="text-lg font-bold text-fg">{copy.title}</h2>
          <span className="ml-auto text-xs text-fg-3">{copy.scope}</span>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <div className="space-y-3 rounded-lg border border-line bg-card p-4">
            <label className="block text-xs font-bold text-fg-2" htmlFor="accessibility-text-scale">
              {copy.textSize}: <output htmlFor="accessibility-text-scale">{textScale}%</output>
            </label>
            <input
              id="accessibility-text-scale"
              type="range"
              min="100"
              max="200"
              step="10"
              value={textScale}
              onChange={(event) => setTextScale(Number(event.target.value))}
              className="min-h-11 w-full accent-[var(--color-accent)]"
            />
            <PreferenceToggle
              label={copy.contrast}
              pressed={strongContrast}
              onToggle={() => setStrongContrast((value) => !value)}
            />
            <PreferenceToggle
              label={copy.motion}
              pressed={reducedMotion}
              onToggle={() => setReducedMotion((value) => !value)}
            />
            <button
              type="button"
              onClick={reset}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs font-bold text-fg-3 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <RotateCcw size={15} aria-hidden="true" />{copy.reset}
            </button>
          </div>
          <div
            data-accessibility-preview=""
            data-strong-contrast={strongContrast || undefined}
            data-reduced-motion={reducedMotion || undefined}
            className={cn(
              "group relative grid content-center overflow-hidden rounded-lg border border-line bg-card p-6 transition-[background-color,border-color,color,transform,opacity] duration-500 data-[strong-contrast]:border-fg data-[strong-contrast]:bg-canvas data-[reduced-motion]:transition-none",
              !reducedMotion && "hover:-translate-y-1 hover:shadow-lg",
            )}
            style={{ fontSize: `${textScale}%` }}
          >
            <span className="inline-flex min-h-8 items-center gap-2 rounded-full border border-good/40 bg-good/10 px-3 text-[0.75em] font-bold text-fg">
              <CheckCircle2 size="1em" className="text-good" aria-hidden="true" />{copy.saveComplete}</span>
            <h3 className="mt-4 text-[1.2em] font-bold text-fg">{copy.previewTitle}</h3>
            <button
              type="button"
              className="mt-5 inline-flex min-h-11 items-center rounded-xl border border-fg bg-fg px-4 text-[0.78em] font-bold text-canvas focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/70 focus-visible:ring-offset-4 focus-visible:ring-offset-canvas"
            >
              {copy.previewAction}
            </button>
          </div>
        </div>
      </section>

      <details className="legal-fold">
        <summary>
          <AlertTriangle size={18} className="mr-2 shrink-0 text-warn" aria-hidden="true" />
          <h2 id="accessibility-limitations-title" className="text-base font-bold text-fg">{copy.limitationsTitle}</h2>
        </summary>
        <div className="legal-doc-fold__body">
          <ul className="grid gap-2 md:grid-cols-3">
            {bi((LIMITATIONS).ko, (LIMITATIONS).en).map(([title, body]) => (
              <li key={title} className="rounded-lg border border-line bg-card p-3 list-none">
                <h3 className="text-sm font-bold text-fg">{title}</h3>
                <p className="mt-1 text-xs leading-6 text-fg-3">{body}</p>
              </li>
            ))}
          </ul>
          <p className="text-xs font-medium text-fg-3">{copy.review}</p>
        </div>
      </details>
    </>
  );
}

function PreferenceToggle({
  label,
  pressed,
  onToggle,
}: {
  readonly label: string;
  readonly pressed: boolean;
  readonly onToggle: () => void;
}) {
  useBilingualI18nRevision();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={pressed}
      onClick={onToggle}
      className="flex min-h-11 w-full items-center justify-between rounded-xl border border-line bg-panel px-3 text-sm font-bold text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
    >
      {label}
      <SwitchIndicator checked={pressed} />
    </button>
  );
}
