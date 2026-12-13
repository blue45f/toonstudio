import { useEffect, useMemo, useState } from "react";

import type { ProductionProjectSummary } from "./production-dashboard-api";
import { nextProductionMidnight, productionDaysUntil, productionReleaseSlot } from "./production-format";

/** 홈과 연재 관리에서 같은 작품의 공개일을 고른다. 날짜만 있으면 한국 시각 자정까지 유효하다. */
export function useNextProductionRelease(projects: readonly ProductionProjectSummary[] | null, locale: string) {
  const [now, setNow] = useState(() => Date.now());
  const next = useMemo(() => {
    if (!projects) return undefined;
    const slots = projects.flatMap((project) => {
      const slot = productionReleaseSlot(project.nextReleaseAt, locale);
      if (!slot || slot.through < now) return [];
      const daysUntil = productionDaysUntil(slot.iso, now);
      return daysUntil === null ? [] : [{ project, slot, daysUntil }];
    });
    return slots.sort((left, right) => left.slot.through - right.slot.through)[0];
  }, [projects, locale, now]);
  const through = next?.slot.through;
  useEffect(() => {
    if (through === undefined) return;
    const refresh = () => setNow(Date.now());
    const updateAt = Math.min(nextProductionMidnight(now), through + 1);
    const timer = window.setTimeout(refresh, Math.max(10, updateAt - Date.now()));
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [through, now]);
  return next;
}
