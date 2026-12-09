import type { El, TextEl } from "../studio-element-model";

export function StudioTextShapeFlowSelect({
  text,
  flowShapes,
  patchEl,
}: {
  readonly text: TextEl | null;
  readonly flowShapes: readonly { id: string; label: string }[];
  readonly patchEl: (id: string, patch: Partial<El>) => void;
}) {
  if (!text) return null;
  return (
    <label className="mt-2 flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2 [word-break:keep-all]">
      <span>도형 안에 글자 흘리기</span>
      <select
        aria-label="도형 안에 글자 흘리기"
        data-testid="text-flow-in-shape"
        disabled={text.vertical === true}
        value={text.flowShapeId ?? ""}
        className="h-11 max-w-[9rem] rounded-md border border-line bg-bg px-2 text-fg"
        onChange={(event) => {
          const next = event.target.value;
          patchEl(text.id, { flowShapeId: next || undefined } as Partial<El>);
        }}
      >
        <option value="">없음</option>
        {text.flowShapeId && !flowShapes.some((shape) => shape.id === text.flowShapeId) ? (
          <option value={text.flowShapeId}>없는 도형</option>
        ) : null}
        {flowShapes.map((shape) => (
          <option key={shape.id} value={shape.id}>{shape.label}</option>
        ))}
      </select>
    </label>
  );
}
