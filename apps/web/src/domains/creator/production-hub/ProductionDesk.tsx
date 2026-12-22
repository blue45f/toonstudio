import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Clock3, type LucideIcon } from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { LoadingState } from "@/shared/components/LoadingState";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { ProductionDeskSheet } from "./ProductionDeskSheet";
import "./production-desk.css";

export type DeskTone = "good" | "wait" | "bad" | "none";

export interface DeskPanel {
  readonly id: string;
  readonly label: string;
  /** 있으면 목록의 한 줄로, 없으면 도구 메뉴에 놓인다. */
  readonly picture?: string;
  readonly leading?: ReactNode;
  readonly note?: string;
  readonly value?: string;
  readonly tone?: DeskTone;
  readonly icon?: LucideIcon;
  /** 화면 읽기와 시험이 찾는 긴 이름. 줄의 이름과 다를 때만 쓴다. */
  readonly title?: string;
  readonly to?: string;
  readonly href?: string;
  /** 이 주소 조각(#…)으로 들어오면 바로 연다. */
  readonly anchor?: string;
  readonly wide?: boolean;
  readonly content?: () => ReactNode;
}

export interface DeskAction {
  readonly label: string;
  readonly icon?: LucideIcon;
  readonly to?: string;
  /** 열 판의 id. */
  readonly panel?: string;
  readonly testId?: string;
}

const TONE_ICON: Readonly<Record<Exclude<DeskTone, "none">, LucideIcon>> = { good: CheckCircle2, wait: Clock3, bad: AlertTriangle };
const FIRST_ROWS = 5;

function DeskRow({ panel, onOpen }: { readonly panel: DeskPanel; readonly onOpen: (id: string) => void }) {
  const ToneIcon = panel.tone && panel.tone !== "none" ? TONE_ICON[panel.tone] : null;
  const body = (
    <>
      {panel.leading ?? <img className="production-desk__picture" src={panel.picture} alt="" width={48} height={48} loading="lazy" decoding="async" />}
      <span className="production-desk__name">
        {panel.label}
        {panel.note ? <span className="production-desk__note">{panel.note}</span> : null}
      </span>
      <span className="production-desk__value" data-tone={panel.tone}>
        {panel.value}
        {ToneIcon ? <ToneIcon className="size-5" aria-hidden="true" /> : null}
      </span>
      <ChevronRight className="size-5 text-fg-3" aria-hidden="true" />
    </>
  );
  return panel.to
    ? <Link className="production-desk__row" to={panel.to}>{body}</Link>
    : <button type="button" className="production-desk__row" aria-haspopup="dialog" onClick={() => onOpen(panel.id)}>{body}</button>;
}

export interface ProductionDeskProps {
  readonly label: string;
  readonly art: ReactNode;
  readonly action?: DeskAction | null;
  readonly panels: readonly DeskPanel[];
  /** 도식 위에 꼭 드러내야 하는 알림(오류·저장 결과·초안). */
  readonly notice?: ReactNode;
  /** 할 일 옆의 이름표 고르개(회차·범위). */
  readonly picker?: ReactNode;
  /** 바깥에서 여닫을 때. 주지 않으면 스스로 기억한다. */
  readonly openId?: string | null;
  readonly onOpenChange?: (id: string | null) => void;
}

/** 도식 하나, 지금 할 일 하나, 한 줄 목록. 자세한 내용과 고치기는 누를 때만 판으로 열린다. */
export function ProductionDesk({ label, art, action, panels, notice, picker, openId: controlled, onOpenChange }: ProductionDeskProps) {
  const bt = useBilingual("ProductionDesk");
  const [own, setOwn] = useState<string | null>(() => {
    const hash = typeof window === "undefined" ? "" : window.location.hash.slice(1);
    return hash ? panels.find((panel) => panel.anchor === hash)?.id ?? null : null;
  });
  const [expanded, setExpanded] = useState(false);
  // 한 번 연 판은 닫아도 내용을 지우지 않고 떼어 둔다. 적던 글이 사라지지 않는다.
  const [hosts, setHosts] = useState<readonly { readonly id: string; readonly node: HTMLElement }[]>([]);
  const openId = controlled === undefined ? own : controlled;
  const setOpen = (id: string | null) => {
    setOwn(id);
    onOpenChange?.(id);
  };

  useEffect(() => {
    const follow = () => {
      const hash = window.location.hash.slice(1);
      const match = hash ? panels.find((panel) => panel.anchor === hash) : undefined;
      if (!match) return;
      setOwn(match.id);
      onOpenChange?.(match.id);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [panels, onOpenChange]);

  const current = panels.find((panel) => panel.id === openId && panel.content) ?? null;
  const host = current ? hosts.find((entry) => entry.id === current.id)?.node ?? null : null;
  if (current && !host && typeof document !== "undefined") setHosts([...hosts, { id: current.id, node: document.createElement("div") }]);

  const rows = panels.filter((panel) => panel.picture || panel.leading);
  const shown = expanded ? rows : rows.slice(0, FIRST_ROWS);
  const tools: MoreItem[] = panels.filter((panel) => !panel.picture && !panel.leading).map((panel) => ({
    id: panel.id, label: panel.label, icon: panel.icon, to: panel.to, href: panel.href,
    ...(panel.content ? { onSelect: () => setOpen(panel.id), opensPanel: true } : {}),
  }));
  const ActionIcon = action?.icon;
  const actionClass = "production-desk__act";
  const actionBody = <>{ActionIcon ? <ActionIcon className="size-5 shrink-0" aria-hidden="true" /> : null}<span className="truncate">{action?.label}</span></>;

  return (
    <section aria-label={label} className="production-desk" data-production-desk="">
      {notice}
      <div className="production-desk__layout">
        <div className="production-desk__art">{art}</div>
        <div className="production-desk__side">
          {action || picker || tools.length ? (
            <div className="production-desk__bar">
              {action?.to ? <Link to={action.to} data-testid={action.testId} className={actionClass}>{actionBody}</Link>
                : action?.panel ? <button type="button" data-testid={action.testId} aria-haspopup="dialog" className={actionClass} onClick={() => setOpen(action.panel ?? null)}>{actionBody}</button> : null}
              {picker}
              <MoreMenu label={bt("도구", "Tools")} items={tools} />
            </div>
          ) : null}
          {rows.length ? (
            <ul className="production-desk__list">
              {shown.map((panel) => <li key={panel.id}><DeskRow panel={panel} onOpen={setOpen} /></li>)}
            </ul>
          ) : null}
          {rows.length > FIRST_ROWS ? (
            <button type="button" aria-expanded={expanded} className={cn(buttonClass({ variant: "ghost" }), "production-desk__more min-h-11 gap-1.5")} onClick={() => setExpanded(!expanded)}>
              {expanded ? bt("접기", "Show less") : bt("더 보기", "Show more")}
              {expanded ? <ChevronUp className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
            </button>
          ) : null}
        </div>
      </div>
      {hosts.map(({ id, node }) => {
        const panel = panels.find((entry) => entry.id === id);
        return panel?.content ? createPortal(<Suspense fallback={<LoadingState variant="skeleton" label={bt("여는 중", "Opening")} />}>{panel.content()}</Suspense>, node, id) : null;
      })}
      {current && host ? <ProductionDeskSheet key={current.id} title={current.title ?? current.label} host={host} wide={current.wide} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}
