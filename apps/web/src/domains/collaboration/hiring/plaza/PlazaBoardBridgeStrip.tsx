/**
 * 광장 하단 정식 구인·의뢰 게시판 공개 모집 연동 스트립.
 * - `h1~h3` 및 `data-plaza-primary`를 쓰지 않으며, 동적 사용자 콘텐츠에만 `data-user-content="true"`를 둔다.
 * - 단위 시험(Router 바깥)과 앱 런타임(Router 안) 모두에서 안전하게 동작한다.
 */

import { ArrowUpRight, BriefcaseBusiness, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";

import type { CollaborationPost } from "../../../../../../../packages/core/src/collaboration";
import Link from "@/shared/navigation/router-link";

import { usePlazaCopy } from "./plaza-copy";

export interface PlazaBoardBridgeStripProps {
  readonly posts: readonly CollaborationPost[];
  readonly loaded: boolean;
}

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";

function PlazaSafeNavLink({
  href,
  className,
  children,
}: {
  readonly href: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

export function PlazaBoardBridgeStrip({ posts }: PlazaBoardBridgeStripProps) {
  const { pc, krw } = usePlazaCopy();

  return (
    <div
      data-testid="plaza-board-bridge-strip"
      className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
          <BriefcaseBusiness className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>{pc("board.stripTitle")}</span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <PlazaSafeNavLink
            href="/team/recruiting?panel=rooms"
            className={`inline-flex min-h-11 items-center rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg-2 hover:border-line-strong hover:text-fg ${FOCUS}`}
          >
            {pc("board.openInterviewRoom")}
          </PlazaSafeNavLink>
          <PlazaSafeNavLink
            href="/team/recruiting?panel=offers"
            className={`inline-flex min-h-11 items-center rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg-2 hover:border-line-strong hover:text-fg ${FOCUS}`}
          >
            {pc("board.openOffers")}
          </PlazaSafeNavLink>
          <PlazaSafeNavLink
            href="/collaborate/new"
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line-strong bg-canvas px-2.5 text-xs font-medium text-fg hover:bg-card ${FOCUS}`}
          >
            <Plus className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{pc("board.stripPostNew")}</span>
          </PlazaSafeNavLink>
        </div>
      </div>

      {posts.length === 0 ? (
        <p className="text-xs text-fg-3">{pc("board.stripEmpty")}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {posts.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-fg" data-user-content="true">
                  {item.title}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-fg-2">
                  <span data-user-content="true">{item.author.name}</span>
                  {item.details.budgetMin ? (
                    <span className="ml-1.5 tabular-nums">
                      · {pc("card.rate", { amount: krw(item.details.budgetMin) })}
                    </span>
                  ) : null}
                </p>
              </div>
              <PlazaSafeNavLink
                href={`/collaborate/${item.id}`}
                className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium text-fg hover:border-accent hover:text-accent ${FOCUS}`}
              >
                <span>{pc("board.openFormal")}</span>
                <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
              </PlazaSafeNavLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
