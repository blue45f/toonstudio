// 창작 갤러리·챌린지·시리즈 화면이 함께 쓰는 빈 상태, 연결 불가 상태, 단계 안내 카드.
// 색은 활성 테마의 의미 토큰(--color-accent 등)만 쓴다.
import { RefreshCw, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 결과가 없을 때 장면 한 장과 한 줄로 이유를, 단추 하나로 다음 할 일을 알린다. */
export function ShowcaseEmptyState({ scene, title, description, action, className }: {
  readonly scene: SceneId;
  readonly title: string;
  /** 무엇을 하면 채워지는지 한 줄. 단추가 그 일을 대신하면 비운다. */
  readonly description?: string;
  readonly action?: ReactNode;
  readonly className?: string;
}) {
  return (
    <SceneEmpty scene={scene} text={title} className={className}>
      {description ? <p className="m-0 text-pretty break-keep text-sm text-fg-2">{description}</p> : null}
      {action ? <div className="flex flex-wrap justify-center gap-2">{action}</div> : null}
    </SceneEmpty>
  );
}

/**
 * 서버에 닿지 못했을 때의 상태. 다시 시도와 지금 할 수 있는 일(만들기·다른 화면)을 같은 자리에 두어
 * 막다른 길을 만들지 않는다.
 */
export function ShowcaseUnavailableState({ title, description, detail, onRetry, actions, className }: {
  readonly title: string;
  readonly description?: string;
  /** 요청 실패 원문(사용자용 문장). 원인 파악을 돕도록 작게 함께 보여 준다. */
  readonly detail?: string | null;
  readonly onRetry?: () => void;
  readonly actions?: ReactNode;
  readonly className?: string;
}) {
  const bt = useBilingual("ShowcaseStates");
  return (
    <div data-slot="showcase-unavailable">
      <SceneEmpty scene="lost" text={title} className={className}>
        {description ? <p className="m-0 text-pretty break-keep text-sm text-fg-2">{description}</p> : null}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className={buttonClass({ size: "md", variant: "solid", className: "min-h-11 gap-1.5" })}
            >
              <RefreshCw size={15} aria-hidden />
              {bt("다시 시도", "Try again")}
            </button>
          ) : null}
          {actions}
        </div>
        {detail ? <p className="m-0 max-w-sm text-pretty break-keep text-[0.8125rem] text-fg-3">{detail}</p> : null}
      </SceneEmpty>
    </div>
  );
}

export interface ShowcaseStep {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
}

/**
 * 번호가 매겨진 3단계 안내 카드(예: 주제 확인 → 참여 → 공유).
 * 좁은 화면에서는 세로로 쌓지 않고 다음 카드가 살짝 보이는 가로 레일(scroll-snap)로, sm 이상에서는 3열 격자로 보여 준다.
 */
export function ShowcaseStepStrip({
  label,
  steps,
  className,
}: {
  readonly label: string;
  readonly steps: readonly ShowcaseStep[];
  readonly className?: string;
}) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 모바일 가로 레일을 키보드만으로 스크롤할 수 있어야 하므로 포커스가 필요하다(WCAG 2.1.1).
    <ol tabIndex={0} aria-label={label} className={cn(
        "flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 [scrollbar-width:thin] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "sm:grid sm:grid-cols-3 sm:overflow-visible sm:pb-0",
        className,
      )}
    >
      {steps.map(({ icon: Icon, title, description }, index) => (
        <li key={title} className="flex w-[82%] shrink-0 snap-start items-start gap-3 rounded-2xl border border-line bg-card/60 p-4 min-[480px]:w-[60%] sm:w-auto">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <Icon size={18} />
          </span>
          <span className="min-w-0">
            <span className="numeral block font-display text-xs font-semibold tracking-wide text-accent">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="mt-0.5 block text-base font-semibold text-fg sm:text-sm">{title}</span>
            <span className="mt-1 block text-pretty break-keep text-sm leading-relaxed text-fg-2">{description}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
