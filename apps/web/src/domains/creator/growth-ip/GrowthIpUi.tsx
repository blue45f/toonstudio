// 작가 성장·IP 작업대의 화면 조각 — 섹션 머리글, 입력 라벨, 정책 배지, 섹션별 안내.
import { CheckCircle2, ChevronDown, Info, Lock, type LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { bi } from "./growth-ip-shared";

import { cn } from "@/shared/lib/utils";

export function GrowthSection({
  id,
  icon: Icon,
  title,
  description,
  notice,
  children,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  description: string;
  /** 이 섹션에서 방금 한 일의 결과 — 누른 버튼 가까이에 보여 준다. */
  notice?: string | null;
  children: ReactNode;
}) {
  const headingId = `${id}-title`;
  return (
    <section id={id} aria-labelledby={headingId} className="mt-6 scroll-mt-28 break-keep [overflow-wrap:break-word]">
      <header className="mb-4">
        <h2 id={headingId} className="m-0 flex items-center gap-2 text-lg font-semibold leading-[1.25] text-fg sm:text-xl">
          <Icon size={20} strokeWidth={1.5} aria-hidden className="shrink-0 text-accent" />
          {title}
        </h2>
        <GrowthMoreNote label={bi("안내", "About this")}>
          <p className="m-0">{description}</p>
        </GrowthMoreNote>
      </header>
      {/* 알림 영역은 늘 두고 내용만 바꾼다 — 나중에 끼워 넣은 live region은 화면낭독기가 놓치기 쉽다. */}
      <div
        role="status"
        className={
          notice
            ? "mb-3 flex items-start gap-2 rounded-xl bg-accent-soft px-4 py-3 text-sm leading-[1.6] text-fg"
            : "sr-only"
        }
      >
        {notice ? <Info size={16} strokeWidth={1.5} aria-hidden className="mt-1 shrink-0 text-accent" /> : null}
        {notice ?? ""}
      </div>
      {children}
    </section>
  );
}

/** 긴 설명은 한 단어로 접어 둔다. 글은 그대로 두고 자리만 옮긴다. */
export function GrowthMoreNote({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg text-sm text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown size={16} aria-hidden className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="max-w-4xl text-pretty pb-2 text-sm leading-[1.65] text-fg-2">{children}</div>
    </details>
  );
}

type FieldChildren = ReactNode | ((describedBy: string | undefined) => ReactNode);

/**
 * 보이는 라벨 + 입력. 자리표시자만으로 입력 목적을 알리던 칸에 항상 이름을 붙인다.
 * 도움말(hint)은 라벨 밖에 두어 입력 이름이 길어지지 않게 하고, 함수 children이면 aria-describedby로 연결한다.
 */
export function GrowthField({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: FieldChildren;
}) {
  const hintId = useId();
  const describedBy = hint ? hintId : undefined;
  return (
    <div className={className}>
      <label className="block text-xs font-semibold leading-[1.4] text-fg-2">
        {label}
        {typeof children === "function" ? children(describedBy) : children}
      </label>
      {hint ? <p id={hintId} className="mt-1 text-xs leading-[1.55] text-fg-2">{hint}</p> : null}
    </div>
  );
}

/** 허용은 체크, 제한은 자물쇠. 글자는 화면 읽기와 도움말로 함께 준다. */
export function PolicyBadge({ allowed }: { allowed: boolean }) {
  const label = allowed ? bi("허용", "Allowed") : bi("제한", "Restricted");
  const Icon = allowed ? CheckCircle2 : Lock;
  return (
    <span title={label} className={cn("inline-grid size-7 shrink-0 place-items-center rounded-full", allowed ? "bg-good/15 text-good" : "bg-bad/10 text-bad")}>
      <Icon size={16} strokeWidth={2} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl bg-panel/60 px-4 py-6 text-center text-sm leading-[1.6] text-fg-2">
      {children}
    </p>
  );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" }) {
  return (
    <span
      className={cn(
        "rounded-md px-2 py-0.5 text-xs font-medium",
        tone === "accent" ? "bg-accent-soft text-accent" : "bg-raised text-fg-2",
      )}
    >
      {children}
    </span>
  );
}
