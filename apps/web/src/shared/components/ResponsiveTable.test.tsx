import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ResponsiveTable } from "./ResponsiveTable";
import {
  RESPONSIVE_TABLE_MIN_WIDTH_CLASS,
  RESPONSIVE_TABLE_NUMERIC_CELL_CLASS,
} from "./responsive-table-tokens";

describe("ResponsiveTable 공통 표 프리미티브", () => {
  it("키보드 스크롤 region과 전역 래퍼 속성을 렌더한다", () => {
    const html = renderToStaticMarkup(
      <ResponsiveTable label="비교표 스크롤 영역">
        <tbody>
          <tr>
            <td>값</td>
          </tr>
        </tbody>
      </ResponsiveTable>,
    );
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="비교표 스크롤 영역"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('data-responsive-table-wrap="true"');
    expect(html).toContain("overflow-x-auto");
  });

  it("최소 너비 토큰 3단계가 36/48/60rem이다", () => {
    expect(RESPONSIVE_TABLE_MIN_WIDTH_CLASS).toEqual({
      compact: "min-w-[36rem]",
      standard: "min-w-[48rem]",
      wide: "min-w-[60rem]",
    });
    const html = renderToStaticMarkup(
      <ResponsiveTable label="표" minWidth="wide">
        <tbody />
      </ResponsiveTable>,
    );
    expect(html).toContain("min-w-[60rem]");
  });

  it("기본값은 standard이고 숫자 셀 클래스는 우측 정렬·tabular-nums이다", () => {
    const html = renderToStaticMarkup(
      <ResponsiveTable label="표">
        <tbody />
      </ResponsiveTable>,
    );
    expect(html).toContain("min-w-[48rem]");
    expect(RESPONSIVE_TABLE_NUMERIC_CELL_CLASS).toBe("text-right tabular-nums");
  });

  it("stickyFirstColumn이면 첫 열 고정 속성이 붙는다", () => {
    const sticky = renderToStaticMarkup(
      <ResponsiveTable label="표" stickyFirstColumn>
        <tbody />
      </ResponsiveTable>,
    );
    expect(sticky).toContain('data-sticky-first-column="true"');
    const plain = renderToStaticMarkup(
      <ResponsiveTable label="표">
        <tbody />
      </ResponsiveTable>,
    );
    expect(plain).not.toContain("data-sticky-first-column");
  });
});
