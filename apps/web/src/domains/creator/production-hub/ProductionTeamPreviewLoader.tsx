import { useEffect, useState, type ComponentType } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Loaded = { readonly status: "loading" } | { readonly status: "failed" } | { readonly status: "ready"; readonly Preview: ComponentType };

/** 체험 화면은 연 사람만 받는다. 못 받으면 이 자리에서 다시 받을 수 있다. */
export function ProductionTeamPreviewLoader() {
  const bt = useBilingual("ProductionTeamSurface");
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });

  useEffect(() => {
    let current = true;
    import("./ProductionTeamFeaturePreview").then(
      (module) => { if (current) setLoaded({ status: "ready", Preview: module.ProductionTeamFeaturePreview }); },
      () => { if (current) setLoaded({ status: "failed" }); },
    );
    return () => { current = false; };
  }, [attempt]);

  if (loaded.status === "ready") return <loaded.Preview />;
  if (loaded.status === "loading") return <p role="status" className="text-xs text-fg-2">{bt("체험 화면을 불러오는 중이에요.", "Loading feature preview.")}</p>;
  return (
    <div role="alert" className="rounded-xl border border-bad/30 bg-bad/10 p-3 text-xs text-fg">
      <p>{bt("체험 화면을 불러오지 못했어요.", "Could not load the feature preview.")}</p>
      <button
        type="button"
        className={buttonClass({ variant: "outline", size: "sm", className: "mt-2 min-h-11" })}
        onClick={() => { setLoaded({ status: "loading" }); setAttempt((count) => count + 1); }}
      >
        {bt("체험 다시 불러오기", "Retry feature preview")}
      </button>
    </div>
  );
}
