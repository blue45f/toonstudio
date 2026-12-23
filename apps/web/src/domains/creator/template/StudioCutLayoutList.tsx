import { CANVAS_W } from "../studio-assets";

import type { PanelLayoutPreset } from "../canvas/panel-layouts";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 컷이 놓일 모양을 그대로 줄여 그린다. 이름만으로는 «중앙 강조»와 «시네마 와이드»를 가리기 어렵다. */
function CutLayoutPicture({ layout }: { readonly layout: PanelLayoutPreset }) {
  return (
    <svg viewBox={`0 0 ${CANVAS_W} ${layout.canvasH}`} aria-hidden="true" focusable="false" className="h-14 w-10 shrink-0 text-fg-3">
      {layout.frames.map((frame) => (
        <rect
          key={`${frame.x}-${frame.y}`} x={frame.x} y={frame.y} width={frame.width} height={frame.height}
          fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={CANVAS_W / 30}
        />
      ))}
    </svg>
  );
}

/** 컷 템플릿 목록. «컷» 창과 «소재 › 템플릿»이 같은 목록을 쓴다. */
export function StudioCutLayoutList({ label, layouts, loading, error, disabledReasonId, onApply }: {
  readonly label: string;
  readonly layouts: readonly PanelLayoutPreset[];
  readonly loading: boolean;
  readonly error: string | null;
  /** 지금 바꿀 수 없을 때, 그 이유를 적은 글의 id. 있으면 모든 틀을 막는다. */
  readonly disabledReasonId?: string;
  readonly onApply: (layout: PanelLayoutPreset) => void;
}) {
  const bt = useBilingual("studio.cutTool");
  return (
    <>
      {loading && layouts.length === 0 ? (
        <p role="status" className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-3">{bt("컷 템플릿을 불러오는 중…", "Loading cut layouts…")}</p>
      ) : null}
      {error ? <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">{error}</p> : null}
      <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-1.5">
        {layouts.map((layout) => (
          <button
            key={layout.id}
            type="button"
            disabled={Boolean(disabledReasonId)}
            aria-describedby={disabledReasonId}
            onClick={() => onApply(layout)}
            className="flex min-h-16 min-w-0 items-center gap-2.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-left hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CutLayoutPicture layout={layout} />
            <span className="grid min-w-0 gap-0.5">
              <span className="text-xs font-semibold text-fg">{bt(layout.label, layout.labelEn)}</span>
              <span className="text-xs leading-snug text-fg-3">{bt(layout.hint, layout.hintEn)}</span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
