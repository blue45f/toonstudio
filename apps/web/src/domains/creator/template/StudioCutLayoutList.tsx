import { CutLayoutPicture } from "./StudioCutPictures";

import type { PanelLayoutPreset } from "../canvas/panel-layouts";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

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
      <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        {layouts.map((layout) => (
          <button
            key={layout.id}
            type="button"
            disabled={Boolean(disabledReasonId)}
            aria-describedby={disabledReasonId}
            onClick={() => onApply(layout)}
            className="flex min-h-20 min-w-0 items-center gap-2 rounded-xl border border-line bg-card p-2 text-left [word-break:keep-all] hover:border-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CutLayoutPicture layout={layout} />
            <span className="grid min-w-0 gap-1 [overflow-wrap:anywhere]">
              <span className="text-sm font-semibold leading-snug text-fg">{bt(layout.label, layout.labelEn)}</span>
              <span className="text-xs leading-snug text-fg-3">{bt(layout.hint, layout.hintEn)}</span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
