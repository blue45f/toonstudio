/**
 * 공통 표 프리미티브.
 *
 * 표마다 제각각이던 가로 스크롤 래퍼·최소 너비·숫자 정렬을 한곳으로 모은다.
 * - 래퍼: overflow-x-auto + 키보드 스크롤 region + 스크롤 그림자
 *   (그림자·sticky·인쇄 규칙은 responsive-device-harmony.css의
 *   `[data-responsive-table-wrap]` 규칙이 담당한다)
 * - 최소 너비 토큰 3단계: compact 36rem / standard 48rem / wide 60rem
 * - 숫자 셀: `RESPONSIVE_TABLE_NUMERIC_CELL_CLASS`(tabular-nums + 우측 정렬)
 * - 첫 열 고정: `stickyFirstColumn` 옵션
 */
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import {
  RESPONSIVE_TABLE_MIN_WIDTH_CLASS,
  type ResponsiveTableMinWidth,
} from "./responsive-table-tokens";

export interface ResponsiveTableProps {
  /** 스크롤 영역의 접근성 이름. 표 내용을 설명하는 문구를 넘긴다. */
  readonly label: string;
  readonly minWidth?: ResponsiveTableMinWidth;
  readonly stickyFirstColumn?: boolean;
  readonly wrapperClassName?: string;
  readonly tableClassName?: string;
  readonly tableTestId?: string;
  readonly children: ReactNode;
}

export function ResponsiveTable({
  label,
  minWidth = "standard",
  stickyFirstColumn = false,
  wrapperClassName,
  tableClassName,
  tableTestId,
  children,
}: ResponsiveTableProps) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘치는 표를 키보드만으로 스크롤할 수 있어야 한다(WCAG 2.1.1).
    <div tabIndex={0} role="region"
      aria-label={label}
      data-responsive-table-wrap="true"
      data-sticky-first-column={stickyFirstColumn ? "true" : undefined}
      className={cn("responsive-table-wrap overflow-x-auto overscroll-x-contain", wrapperClassName)}
    >
      <table
        data-testid={tableTestId}
        className={cn(
          "w-full border-collapse text-left tabular-nums",
          RESPONSIVE_TABLE_MIN_WIDTH_CLASS[minWidth],
          tableClassName,
        )}
      >
        {children}
      </table>
    </div>
  );
}
