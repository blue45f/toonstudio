import { Check, Smartphone } from "lucide-react";
import type { ChangeEvent, ReactNode } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export type PublishCommandStep = "content" | "distribution" | "review";

const PUBLISH_COMMAND_STEPS: readonly {
  readonly id: PublishCommandStep;
  readonly label: string;
  readonly description: string;
  readonly domain: "draw" | "character" | "market";
  readonly iconSrc: string;
}[] = [
  { id: "content", label: "원고", description: "이미지·작품 정보", domain: "draw", iconSrc: "/brand/toonstudio-premium-icons/story.webp" },
  { id: "distribution", label: "게시 설정", description: "공개·예약·독자 정책", domain: "character", iconSrc: "/brand/toonstudio-premium-icons/community.webp" },
  { id: "review", label: "최종 확인", description: "미리보기·사전검사", domain: "market", iconSrc: "/brand/toonstudio-premium-icons/projects.webp" },
];

const COVER_FOCAL_PRESETS = [
  { label: "좌상단", x: 0, y: 0 }, { label: "상단", x: 0.5, y: 0 }, { label: "우상단", x: 1, y: 0 },
  { label: "왼쪽", x: 0, y: 0.5 }, { label: "중앙", x: 0.5, y: 0.5 }, { label: "오른쪽", x: 1, y: 0.5 },
  { label: "좌하단", x: 0, y: 1 }, { label: "하단", x: 0.5, y: 1 }, { label: "우하단", x: 1, y: 1 },
] as const;

/** 회전 스피너 대신 쓰는 정적 진행 바 인디케이터(DESIGN.md 무스피너 계약 준수). */
export function StudioPublishBusyBar({ tone = "accent" }: { readonly tone?: "accent" | "current" }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex h-2 w-5 shrink-0 items-center overflow-hidden rounded-full p-0.5", tone === "current" ? "bg-current/25" : "bg-accent/20")}>
      <span className={cn("h-full w-3 rounded-full", tone === "current" ? "bg-current" : "bg-accent")} />
    </span>
  );
}

function PreflightTrafficLight({ pageCount, errorCount, warningCount }: { readonly pageCount: number; readonly errorCount: number; readonly warningCount: number }) {
  const ready = pageCount > 0 && errorCount === 0;
  const hasWarn = ready && warningCount > 0;
  const label = pageCount === 0 ? "대기" : errorCount > 0 ? `오류 ${errorCount}` : hasWarn ? `주의 ${warningCount}` : "통과";
  return (
    <span data-testid="studio-publish-traffic-light" className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
      <span aria-hidden="true" className={cn("size-2 rounded-full", errorCount > 0 ? "bg-bad" : "bg-line-strong")} />
      <span aria-hidden="true" className={cn("size-2 rounded-full", hasWarn ? "bg-warn" : "bg-line-strong")} />
      <span aria-hidden="true" className={cn("size-2 rounded-full", ready && !hasWarn ? "bg-good" : "bg-line-strong")} />
      <span className="ml-0.5">{label}</span>
    </span>
  );
}

export function StudioPublishVisualStepper({
  step, currentStepIndex, workspaceLocked, pageCount, visibilityText, errorCount, warningCount, onSelectStep,
}: {
  readonly step: PublishCommandStep; readonly currentStepIndex: number; readonly workspaceLocked: boolean;
  readonly pageCount: number; readonly visibilityText: string; readonly errorCount: number;
  readonly warningCount: number; readonly onSelectStep: (next: PublishCommandStep) => void;
}) {
  return (
    <nav aria-label="게시 단계" className="mb-5 space-y-2">
      <div aria-hidden="true" className="grid grid-cols-3 gap-1.5 px-0.5">
        {PUBLISH_COMMAND_STEPS.map((candidate, index) => (
          <span key={candidate.id} data-spectrum-domain={candidate.domain} className="block h-1.5 rounded-full" style={{ backgroundColor: index <= currentStepIndex ? "var(--spectrum-domain-pigment)" : "var(--color-line)" }} />
        ))}
      </div>
      <div className="grid gap-2.5 md:grid-cols-3">
        {PUBLISH_COMMAND_STEPS.map((candidate, index) => {
          const active = candidate.id === step;
          const complete = index < currentStepIndex;
          return (
            <button
              key={candidate.id}
              type="button"
              data-spectrum-domain={candidate.domain}
              disabled={workspaceLocked}
              aria-current={active ? "step" : undefined}
              onClick={() => onSelectStep(candidate.id)}
              className={cn(
                "atelier-chromatic-card flex min-h-16 items-center gap-3 px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-60",
                active && "ring-1 ring-accent/40",
              )}
            >
              <span className="atelier-emblem-stage size-10 shrink-0 rounded-xl p-1" aria-hidden="true">
                <img src={candidate.iconSrc} alt="" width={28} height={28} loading="lazy" decoding="async" className="size-7 object-contain" />
              </span>
              <span className="min-w-0 flex-1 [word-break:keep-all]">
                <span className="flex items-center gap-1.5">
                  <span
                    className="grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums"
                    style={active || complete ? { backgroundColor: "var(--spectrum-domain-pigment)", color: "var(--spectrum-domain-pigment-on)" } : { backgroundColor: "var(--color-raised)", color: "var(--color-fg-3)" }}
                  >
                    {complete ? <Check size={12} aria-hidden="true" /> : index + 1}
                  </span>
                  <span className="text-sm font-bold text-fg">{candidate.label}</span>
                </span>
                <span className="mt-0.5 block text-xs text-fg-2">{candidate.description}</span>
              </span>
              {candidate.id === "content" ? (
                <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-fg-2">{pageCount}p</span>
              ) : candidate.id === "distribution" ? (
                <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">{visibilityText}</span>
              ) : (
                <PreflightTrafficLight pageCount={pageCount} errorCount={errorCount} warningCount={warningCount} />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function StudioPublishEmptyDropzone({
  mutationLocked,
  onPickImages,
}: {
  readonly mutationLocked: boolean;
  readonly onPickImages: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <>
      <label
        data-spectrum-domain="draw"
        className={cn(
          "atelier-chromatic-card mt-4 flex min-h-64 cursor-pointer flex-col items-center justify-center border-dashed px-6 py-7 text-center",
          mutationLocked && "pointer-events-none opacity-60",
        )}
      >
        <span className="atelier-emblem-stage size-20 rounded-2xl p-2" aria-hidden="true">
          <svg viewBox="0 0 80 80" width="64" height="64" fill="none" className="size-16">
            <rect x="24" y="8" width="38" height="52" rx="6" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
            <rect x="16" y="14" width="38" height="54" rx="6" fill="var(--color-panel)" stroke="var(--spectrum-pigment-3d)" strokeWidth="1.5" />
            <rect x="10" y="20" width="40" height="54" rx="6" fill="var(--color-card)" stroke="var(--spectrum-pigment-draw)" strokeWidth="2" />
            <rect x="16" y="27" width="28" height="14" rx="2.5" fill="var(--spectrum-pigment-draw-soft)" stroke="var(--spectrum-pigment-draw)" strokeWidth="1.2" />
            <rect x="16" y="45" width="28" height="11" rx="2.5" fill="var(--spectrum-pigment-3d-soft)" stroke="var(--spectrum-pigment-3d)" strokeWidth="1.2" />
            <rect x="16" y="60" width="18" height="8" rx="2" fill="var(--spectrum-pigment-character-soft)" stroke="var(--spectrum-pigment-character)" strokeWidth="1.2" />
            <circle cx="58" cy="58" r="11" fill="var(--spectrum-pigment-draw)" />
            <path d="M58 63V53M54 57l4-4 4 4" stroke="var(--spectrum-pigment-draw-on)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="mt-3 text-sm font-bold text-fg [word-break:keep-all]">완성 원고를 선택하세요</span>
        <span className="mt-1 max-w-sm text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          디코딩 픽셀 수와 원본 배치 크기를 먼저 검사한 뒤 게시용 해상도로 안전하게 바꿔요.
        </span>
        <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" disabled={mutationLocked} onChange={onPickImages} />
      </label>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-line bg-card/50 p-3">
        <span className="w-full text-center text-xs text-fg-3 sm:w-auto sm:text-left [word-break:keep-all]">
          아직 원고가 없다면 작업실에서 원고를 열거나 새 작품 제작 흐름을 시작하세요.
        </span>
        <Link href="/studio" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>작업실 열기</Link>
        <Link href="/create" className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}>새 작품 만들기</Link>
      </div>
    </>
  );
}

export function StudioPublishCoverFocalButtons({
  focalX, focalY, disabled, onSelect,
}: {
  readonly focalX: number; readonly focalY: number; readonly disabled: boolean;
  readonly onSelect: (x: number, y: number) => void;
}) {
  return (
    <>
      {COVER_FOCAL_PRESETS.map((preset) => {
        const selected = focalX === preset.x && focalY === preset.y;
        return (
          <button
            key={preset.label}
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            aria-label={`표지 초점 ${preset.label}`}
            title={preset.label}
            onClick={() => onSelect(preset.x, preset.y)}
            className={cn(
              "grid size-11 place-items-center rounded-lg border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
              selected ? "border-accent/60 bg-accent/15 text-accent" : "border-line bg-card/65 text-fg-3 hover:border-accent/35 hover:text-fg",
            )}
          >
            <span className={cn("size-2.5 rounded-full border", selected ? "border-accent bg-accent" : "border-fg-3")} aria-hidden />
          </button>
        );
      })}
    </>
  );
}

export function StudioPublishCoverFocalPreview({
  coverSrc, coverPageName, title, focalX, focalY, children,
}: {
  readonly coverSrc: string; readonly coverPageName: string; readonly title: string;
  readonly focalX: number; readonly focalY: number; readonly children: ReactNode;
}) {
  const activePreset = COVER_FOCAL_PRESETS.find((p) => p.x === focalX && p.y === focalY)?.label ?? "중앙";
  return (
    <section data-spectrum-domain="character" className="atelier-chromatic-card mt-4 grid gap-4 p-3 sm:grid-cols-[10.5rem_minmax(0,1fr)] md:p-4" aria-labelledby="studio-publish-cover-heading">
      <div className="relative mx-auto aspect-[3/4] w-full max-w-44 overflow-hidden rounded-xl border border-line bg-raised">
        <img src={coverSrc} alt={`${title.trim() || "작품"} 표지 미리보기`} width={240} height={320} className="h-full w-full object-cover" style={{ objectPosition: `${focalX * 100}% ${focalY * 100}%` }} />
        <svg viewBox="0 0 90 120" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
          <line x1="30" y1="0" x2="30" y2="120" stroke="var(--color-on-accent)" strokeOpacity="0.35" strokeDasharray="3 3" />
          <line x1="60" y1="0" x2="60" y2="120" stroke="var(--color-on-accent)" strokeOpacity="0.35" strokeDasharray="3 3" />
          <line x1="0" y1="40" x2="90" y2="40" stroke="var(--color-on-accent)" strokeOpacity="0.35" strokeDasharray="3 3" />
          <line x1="0" y1="80" x2="90" y2="80" stroke="var(--color-on-accent)" strokeOpacity="0.35" strokeDasharray="3 3" />
        </svg>
        <span aria-hidden="true" className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-accent/25" style={{ left: `${14 + focalX * 72}%`, top: `${14 + focalY * 72}%` }} />
        <span className="absolute bottom-2 left-2 rounded-full bg-canvas/85 px-2 py-0.5 text-xs font-bold text-fg">{activePreset}</span>
        <span className="absolute bottom-2 right-2 rounded-full bg-canvas/85 px-2 py-0.5 font-mono text-xs font-bold text-fg">3:4</span>
      </div>
      <div className="min-w-0 [word-break:keep-all]">
        <h3 id="studio-publish-cover-heading" className="text-sm font-bold text-fg">표지 크롭과 초점</h3>
        <p className="mt-1 text-xs leading-relaxed text-fg-2">
          <strong className="text-fg">{coverPageName}</strong> 이미지를 3:4 표지로 써요. 9점 크로스헤어로 시선 초점을 맞추세요.
        </p>
        {children}
      </div>
    </section>
  );
}

export function StudioPublishSmartphonePreview({
  readingModeLabel, pageCount, errorCount, warningCount, children,
}: {
  readonly readingModeLabel: string; readonly pageCount: number;
  readonly errorCount: number; readonly warningCount: number; readonly children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-panel/35 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-lg font-bold text-fg">
          <Smartphone size={18} aria-hidden="true" className="text-accent" />
          <h2>독자 화면 최종 미리보기</h2>
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <PreflightTrafficLight pageCount={pageCount} errorCount={errorCount} warningCount={warningCount} />
          <span className="rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2">{readingModeLabel}</span>
        </div>
      </div>
      <div className="mt-4 flex justify-center rounded-2xl border border-line bg-canvas p-3 sm:p-5">
        <div className="w-full max-w-[420px] overflow-hidden rounded-[2rem] border-2 border-line-strong bg-panel shadow-lg">
          <div aria-hidden="true" className="flex items-center justify-between border-b border-line px-4 py-2 font-mono text-xs text-fg-3">
            <span>9:41</span>
            <span className="h-1.5 w-16 rounded-full bg-line-strong" />
            <span>{pageCount}p</span>
          </div>
          <div className="max-h-[34rem] overflow-y-auto bg-raised/60">{children}</div>
        </div>
      </div>
    </section>
  );
}
