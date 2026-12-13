import { Suspense, type ReactNode } from "react";

import { SiteExperienceContext } from "./site-experience-context";
import { useStoredSiteExperienceMode } from "./use-site-experience-mode";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useTheme } from "@/shared/lib/theme";
import { useSaveData } from "@/shared/lib/use-save-data";

import "./site-experience.css";
import "./site-art-direction.css";

// 생동감 있는 화면을 선택할 때만 장식과 영상을 받는다. 실패해도 현재 작업은 유지한다.
const SiteThemeAmbientArt = lazyRetry(
  () => import("./SiteThemeAmbientArt").catch(() => ({ default: () => null })),
  "SiteThemeAmbientArt",
);

/** No root/body mutations: unmounting the web frame removes every visual effect. */
function ActiveSiteExperienceFrame({ children }: { children: ReactNode }) {
  const settings = useStoredSiteExperienceMode();
  const { mode } = settings;
  const contrast = useTheme((state) => state.resolvedTheme === "contrast");
  const saveData = useSaveData();
  return (
    <SiteExperienceContext.Provider value={settings}>
      <div data-site-experience={mode} data-slot="site-experience-frame">
        {mode === "vivid" && !contrast && !saveData ? (
          <Suspense fallback={null}><SiteThemeAmbientArt /></Suspense>
        ) : null}
        {children}
      </div>
    </SiteExperienceContext.Provider>
  );
}

/** Disabled routes do not access storage or install any web-only listeners. */
export function SiteExperienceFrame({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return enabled ? <ActiveSiteExperienceFrame>{children}</ActiveSiteExperienceFrame> : <>{children}</>;
}
