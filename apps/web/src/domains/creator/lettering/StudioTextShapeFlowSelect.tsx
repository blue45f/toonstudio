import { useId } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { El, TextEl } from "../studio-element-model";
import { getTextShapeFlowState, type TextFlowShapeOption } from "./studio-text-shape-flow";

const SHAPE_NAMES: Partial<Record<TextFlowShapeOption["kind"], readonly [string, string]>> = {
  rect: ["사각형", "Rectangle"],
  ellipse: ["타원", "Ellipse"],
  triangle: ["삼각형", "Triangle"],
  polygon: ["다각형", "Polygon"],
  star: ["별", "Star"],
  freehand: ["닫힌 윤곽", "Closed outline"],
};

export function StudioTextShapeFlowSelect({
  text,
  flowShapes,
  patchEl,
}: {
  readonly text: TextEl | null;
  readonly flowShapes: readonly TextFlowShapeOption[];
  readonly patchEl: (id: string, patch: Partial<El>) => void;
}) {
  const bt = useBilingual("StudioTextShapeFlowSelect");
  const hintId = useId();
  if (!text) return null;
  const { unavailable, missing, linked } = getTextShapeFlowState(text, flowShapes);
  const hint = unavailable
    ? bt("가로 글자에서 루비와 곡선 경로를 끄면 도형을 선택할 수 있어요.", "Use horizontal text without ruby or a curved path to pick a shape.")
    : linked
      ? bt(
          "줄바꿈은 도형에 맞춰요. 넘치는 글자는 도형 아래에 이어서 표시돼요. ‘없음’을 선택하면 기존 조판으로 돌아가요.",
          "The shape controls line wrapping. Overflow continues below the shape. Choose ‘None’ to restore the previous layout.",
        )
      : undefined;
  return (
    <label className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
      <span>{bt("도형 안에 글자 흘리기", "Flow text inside a shape")}</span>
      <select
        aria-label={bt("도형 안에 글자 흘리기", "Flow text inside a shape")}
        aria-describedby={hint ? hintId : undefined}
        data-testid="text-flow-in-shape"
        disabled={unavailable}
        value={text.flowShapeId ?? ""}
        className="h-11 max-w-[9rem] rounded-md border border-line bg-bg px-2 text-fg"
        onChange={(event) => {
          const next = event.target.value;
          patchEl(text.id, { flowShapeId: next || undefined } as Partial<El>);
        }}
      >
        <option value="">{bt("없음", "None")}</option>
        {missing ? (
          <option value={text.flowShapeId}>{bt("없는 도형", "Missing shape")}</option>
        ) : null}
        {flowShapes.map((shape) => {
          const [ko, en] = SHAPE_NAMES[shape.kind] ?? ["도형", "Shape"];
          return <option key={shape.id} value={shape.id}>{bt(ko, en)} {shape.number}</option>;
        })}
      </select>
      {hint ? <span id={hintId} className="basis-full text-fg-3">{hint}</span> : null}
    </label>
  );
}
