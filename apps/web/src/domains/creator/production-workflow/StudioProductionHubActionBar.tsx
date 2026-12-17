import { useState } from "react";
import { useLocation } from "react-router-dom";

import {
  buildProductionHubSafeShareHref,
  downloadProductionHubSurfacesCsv,
} from "./studio-production-hub-csv";
import type { StudioProductionSurface } from "./StudioProductionHubPageProduction";

export function StudioProductionHubActionBar(props: {
  readonly activeSurface: StudioProductionSurface;
  readonly projectScopeKey: string;
  readonly demoMode: boolean;
}) {
  const location = useLocation();
  const [copiedSurfaceLink, setCopiedSurfaceLink] = useState(false);

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        data-testid="production-hub-copy-link"
        onClick={() => {
          const href = buildProductionHubSafeShareHref(
            window.location.origin,
            location.pathname,
            location.search,
          );
          void navigator.clipboard?.writeText?.(href);
          setCopiedSurfaceLink(true);
        }}
        className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-accent/60 hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
      >
        {copiedSurfaceLink ? "화면 링크 복사됨" : "현재 화면 링크 복사"}
      </button>
      <button
        type="button"
        data-testid="production-hub-export-csv"
        onClick={() =>
          downloadProductionHubSurfacesCsv({
            activeSurface: props.activeSurface,
            projectScopeKey: props.projectScopeKey,
            demoMode: props.demoMode,
          })
        }
        className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-accent/60 hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
      >
        연재 관리 표면 CSV
      </button>
    </div>
  );
}
