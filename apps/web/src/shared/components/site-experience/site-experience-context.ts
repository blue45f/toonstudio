import { createContext, useContext } from "react";

import type { ExperienceMode } from "./site-experience-model";

export interface SiteExperienceSettings {
  mode: ExperienceMode;
  setMode: (mode: ExperienceMode) => void;
  /**
   * 방문자가 연출 모드를 직접 고른 적이 있으면 true, 저장된 선택 없이 기본값(calm)을 쓰는 중이면 false.
   * 값이 없으면 직접 고른 것으로 본다(선택을 무시하는 쪽으로 틀리지 않기 위해서다).
   */
  readonly modeChosen?: boolean;
}

export const SiteExperienceContext = createContext<SiteExperienceSettings | null>(null);
export function useSiteExperience() { return useContext(SiteExperienceContext); }
