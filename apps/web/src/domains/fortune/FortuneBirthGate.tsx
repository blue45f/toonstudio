import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";

import { TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { getCurrentUiLocale, translateAuthoredSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { FortuneFold } from "./FortuneFold";

// 월간/연간 운세의 빈 상태. 생일 하나와 단추 하나만 먼저 보이고, 시간·그림·단계는 접어 둔다.

export interface FortuneBirthGateProps {
  kind: "monthly" | "yearly";
  birthDate: string;
  birthTime: string;
  /** 단추를 눌러야 넘긴다. 연도를 치는 도중에 결과가 열리지 않는다. */
  onSubmit: (birthDate: string, birthTime: string) => void;
}

function MoonPhasesIllustration() {
  // 월간: 초승달 → 보름달로 차오르는 SVG
  const phases = [0.15, 0.4, 0.65, 0.9, 1];
  return (
    <svg viewBox="0 0 220 64" className="h-16 w-auto" role="img" aria-label="차오르는 달의 위상">
      <defs>
        <radialGradient id="moonGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-warn)" stopOpacity="0.9" />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.15" />
        </radialGradient>
      </defs>
      {phases.map((p, i) => (
        <g key={i} transform={`translate(${28 + i * 41}, 32)`}>
          <circle r="20" fill="url(#moonGlow)" opacity="0.25" />
          <circle r="13" fill="var(--color-fg)" stroke="var(--color-warn)" strokeOpacity="0.5" strokeWidth="1" />
          <ellipse cx={13 * (1 - p) * 0.9} cy="0" rx={13 * (1 - p)} ry="13" fill="var(--color-warn)" opacity={0.35 + p * 0.65} />
          {i === 4 && (
            <g>
              <circle r="17" fill="none" stroke="var(--color-warn)" strokeWidth="1" strokeDasharray="3 4" opacity="0.7">
                <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="12s" repeatCount="indefinite" />
              </circle>
            </g>
          )}
        </g>
      ))}
    </svg>
  );
}

function YearWheelIllustration() {
  // 연간: 12개월을 도는 해/계절 바퀴 SVG
  const months = Array.from({ length: 12 }, (_, i) => i);
  const cx = 60;
  const cy = 32;
  const r = 22;
  return (
    <svg viewBox="0 0 120 64" className="h-16 w-auto" role="img" aria-label="12개월이 도는 한 해의 바퀴">
      <defs>
        <radialGradient id="sunCore" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-raised)" />
          <stop offset="100%" stopColor="var(--color-warn)" stopOpacity="0.2" />
        </radialGradient>
      </defs>
      <circle cx={cx} cy={cy} r="11" fill="url(#sunCore)" />
      <circle cx={cx} cy={cy} r="14" fill="none" stroke="var(--color-warn)" strokeWidth="1" strokeDasharray="2 3" opacity="0.6">
        <animateTransform attributeName="transform" type="rotate" from="0 60 32" to="360 60 32" dur="20s" repeatCount="indefinite" />
      </circle>
      {months.map((m) => {
        const a = (m / 12) * Math.PI * 2 - Math.PI / 2;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        const season = m < 2 || m === 11 ? "#93c5fd" : m < 5 ? "#86efac" : m < 8 ? "#fbbf24" : "#fca5a5";
        return <circle key={m} cx={x} cy={y} r="3.2" fill={season} opacity="0.9" />;
      })}
    </svg>
  );
}

const STEPS = [
  { n: "1", ko: "생년월일 입력", en: "Enter birth date" },
  { n: "2", ko: "월운·세운 계산", en: "Calculate luck" },
  { n: "3", ko: "별빛 리빌", en: "Starlight reveal" },
] as const;

export function FortuneBirthGate({ kind, birthDate, birthTime, onSubmit }: FortuneBirthGateProps) {
  const locale = getCurrentUiLocale();
  const tx = (source: string) => translateAuthoredSourceText(locale, "ko", "FortuneBirthGate", source);
  const dateId = useId();
  const timeId = useId();
  const isMonthly = kind === "monthly";

  const [date, setDate] = useState(birthDate);
  const [time, setTime] = useState(birthTime);
  const field = "min-h-12 w-full rounded-lg border border-line bg-card px-3 text-base text-fg focus:border-accent focus:outline-none";

  return (
    <form
      className="mx-auto w-full max-w-md space-y-4 text-left"
      onSubmit={(event) => { event.preventDefault(); if (date) onSubmit(date, time); }}
    >
      <div className="space-y-1.5">
        <label htmlFor={dateId} className="text-sm font-semibold text-fg-2">{tx("생년월일 (양력)")}</label>
        <input id={dateId} type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={field} />
      </div>
      <button type="submit" className={buttonClass({ className: "min-h-12 w-full gap-2" })}>
        {isMonthly ? tx("이번 달 보기") : tx("올해 보기")}
        <ArrowRight size={18} aria-hidden="true" />
      </button>
      {/* 생일을 적기 전에는 머리의 더보기에서 연다. */}
      <FortuneFold id="fortune-birth-detail" title={tx("태어난 시간과 계산 순서")} className={date || time ? undefined : TUCKED_FOLD}>
        <div className="space-y-1.5">
          <label htmlFor={timeId} className="text-sm font-semibold text-fg-2">{tx("태어난 시간 (선택)")}</label>
          <input id={timeId} type="time" value={time} onChange={(e) => setTime(e.target.value)} className={field} />
        </div>
        <div className="flex justify-center pt-2">{isMonthly ? <MoonPhasesIllustration /> : <YearWheelIllustration />}</div>
        <p className="text-sm leading-relaxed text-fg-2">
          {isMonthly ? tx("이번 달의 흐름을 읽어드릴게요") : tx("올해의 큰 흐름을 보여드릴게요")}.{" "}
          {isMonthly
            ? tx("생년월일시를 입력하면 명리 월운(月運)으로 이번 달의 테마와 애정·금전·직장·건강운을 풀어드려요.")
            : tx("생년월일시를 입력하면 세운(歲運)과 12개월 월별 흐름, 최고의 달과 주의할 달을 알려드려요.")}
        </p>
      {/* 단계 도식 — 무엇을 하게 되는지 한눈에 */}
      <ol className="flex items-center justify-center gap-1" aria-label={tx("이용 단계")}>
        {STEPS.map((s, i) => (
          <li key={s.n} className="flex items-center gap-1">
            <div className="flex flex-col items-center gap-1.5">
              <span
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold",
                  i === 0 ? "bg-accent text-on-accent shadow" : "border border-line bg-card/40 text-fg-3"
                )}
                aria-hidden="true"
              >
                {s.n}
              </span>
              <span className="whitespace-nowrap text-xs font-semibold text-fg-2">{tx(s.ko)}</span>
            </div>
            {i < STEPS.length - 1 && (
              <svg viewBox="0 0 24 12" className="mx-1 h-3 w-6 text-fg-3" aria-hidden="true">
                <path d="M2 6h18m0 0-4-4m4 4-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              </svg>
            )}
          </li>
        ))}
      </ol>

        <p className="text-sm text-fg-3">{tx("같은 날짜에는 항상 같은 결과가 나와요.")}</p>
      </FortuneFold>
    </form>
  );
}
