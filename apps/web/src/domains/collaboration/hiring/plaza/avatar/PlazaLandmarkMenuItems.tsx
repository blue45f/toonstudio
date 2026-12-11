/**
 * 명소를 키보드·낭독기로 닿게 하는 메뉴 항목 넷(상태 줄 [⋯] 메뉴 안에 둔다). 바닥은 포인터, 목록은 키보드.
 * 면접실은 앱 라우터 링크로 간다(문서를 다시 불러오지 않는다). 라우터 밖(시험)에서는 보통 링크.
 */

import type { CSSProperties, ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

import { usePlazaCopy } from "../plaza-copy";
import type { PlazaLandmarkId } from "../plaza-types";

import { PLAZA_LANDMARK_ICONS, PLAZA_TOWN_LANDMARKS } from "./plaza-avatar-catalog";
import { PLAZA_INTERVIEW_ROOM_HREF, runPlazaLandmark } from "./plaza-stage-store";

export interface PlazaStageLinkProps {
  readonly href: string;
  readonly className: string;
  readonly children: ReactNode;
  readonly ariaLabel?: string;
  readonly title?: string;
  readonly role?: "menuitem";
  readonly tabIndex?: number;
  readonly dataLandmark?: PlazaLandmarkId;
  readonly style?: CSSProperties;
  readonly onClick?: () => void;
}

/** 라우터 안이면 앱 링크, 밖이면 보통 링크. */
export function PlazaStageLink({ href, className, children, ariaLabel, title, role, tabIndex, dataLandmark, style, onClick }: PlazaStageLinkProps) {
  const inRouter = useInRouterContext();
  const common = { className, style, "aria-label": ariaLabel, title, role, tabIndex, "data-plaza-landmark": dataLandmark, onClick };
  if (inRouter) {
    return (
      <Link href={href} {...common}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} {...common}>
      {children}
    </a>
  );
}

export interface PlazaLandmarkMenuItemsProps {
  /** 항목을 고른 뒤(메뉴 닫기). */
  readonly onDone: () => void;
  /** 메뉴 항목 클래스(부르는 메뉴의 모양을 따른다). */
  readonly itemClassName?: string;
}

const DEFAULT_ITEM = "flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm text-fg hover:bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";

export function PlazaLandmarkMenuItems({ onDone, itemClassName = DEFAULT_ITEM }: PlazaLandmarkMenuItemsProps) {
  const { pc } = usePlazaCopy();
  return (
    <div role="group" aria-label={pc("landmark.menu")} data-plaza-landmark-menu className="flex flex-col">
      {PLAZA_TOWN_LANDMARKS.map((landmark) => {
        const Icon = PLAZA_LANDMARK_ICONS[landmark.id];
        const content = (
          <>
            <Icon aria-hidden="true" size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" />
            <span>{pc(landmark.labelKey)}</span>
          </>
        );
        if (landmark.id === "interview-conservatory") {
          return (
            <PlazaStageLink key={landmark.id} href={PLAZA_INTERVIEW_ROOM_HREF} role="menuitem" className={itemClassName} title={pc(landmark.hintKey)} onClick={onDone}>
              {content}
            </PlazaStageLink>
          );
        }
        return (
          <button
            key={landmark.id}
            type="button"
            role="menuitem"
            title={pc(landmark.hintKey)}
            className={itemClassName}
            onClick={(event) => {
              const origin = event.currentTarget;
              onDone();
              runPlazaLandmark(landmark.id, origin);
            }}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
