import { memo } from "react";

import type { SelectionOperationMode } from "../studio-selection-tools";

// 왼쪽 위가 기존 선택, 오른쪽 아래가 새로 그릴 영역이다. 남는 경계만 실선으로 잇는다.
const RESULTS = {
  replace: {
    path: "M11 8H24Q26 8 26 10V18Q26 20 24 20H11Q9 20 9 18V10Q9 8 11 8Z",
    fill: "var(--spectrum-pigment-3d, var(--color-cool))",
  },
  add: {
    path: "M4 2H17Q19 2 19 4V8H24Q26 8 26 10V18Q26 20 24 20H11Q9 20 9 18V14H4Q2 14 2 12V4Q2 2 4 2Z",
    fill: "var(--spectrum-pigment-market, var(--color-good))",
  },
  subtract: {
    path: "M4 2H17Q19 2 19 4V8H11Q9 8 9 10V14H4Q2 14 2 12V4Q2 2 4 2Z",
    fill: "var(--spectrum-pigment-draw, var(--color-accent))",
  },
  intersect: {
    path: "M11 8H19V12Q19 14 17 14H9V10Q9 8 11 8Z",
    fill: "var(--spectrum-pigment-character, var(--color-warn))",
  },
} satisfies Record<SelectionOperationMode, { path: string; fill: string }>;

export const StudioSelectionOperationIcon = memo(function StudioSelectionOperationIcon({
  operation,
}: { readonly operation: SelectionOperationMode }) {
  const result = RESULTS[operation];
  return (
    <svg
      data-studio-selection-operation={operation}
      width="28" height="22" viewBox="0 0 28 22"
      stroke="currentColor" strokeLinejoin="round"
      aria-hidden="true" focusable="false"
    >
      <g fill="none" strokeDasharray="2 1.5" strokeOpacity="0.62">
        <rect x="2" y="2" width="17" height="12" rx="2" />
        <rect x="9" y="8" width="17" height="12" rx="2" />
      </g>
      <path d={result.path} fill={result.fill} strokeWidth="1.5" />
    </svg>
  );
});
