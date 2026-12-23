import { useEffect, useState } from "react";

import { getStudioRebelleEnvironment, subscribeStudioRebelleEnvironment } from "../brush/studio-rebelle-physics-store";
import {
  getStudioTactileReliefMode,
  hydrateInteractiveStudioTactileReliefMode,
  subscribeStudioTactileReliefMode,
} from "../brush/studio-tactile-physical-relief-runtime";

import { getLiveNibVfxMode, subscribeLiveNibVfxMode } from "./studio-live-nib-vfx-bridge";
import { getLiveFoleyState, subscribeLiveFoleyState } from "./studio-live-stroke-foley-bridge";

/** 팝오버 안에서 눌림으로 보이는 필기음·펜촉 효과·실물 질감·금속 안료 칩의 수(StudioLiveFoleyFeelControls와 같은 판정). */
function countPressedLiveFeel(): number {
  const foley = getLiveFoleyState();
  return [
    !foley.muted && foley.preset !== "silent-focus",
    getLiveNibVfxMode() !== "off",
    getStudioTactileReliefMode() !== "off",
    getStudioRebelleEnvironment().metallicPigment !== "none",
  ].filter(Boolean).length;
}

export function useStudioDrawingLiveFeelCount(): number {
  const [count, setCount] = useState(countPressedLiveFeel);
  useEffect(() => {
    const sync = () => setCount(countPressedLiveFeel());
    // 칩이 팝오버 안에 있어 아직 마운트되지 않았어도 저장된 실물 질감 설정을 먼저 읽는다(칩과 같은 수화).
    hydrateInteractiveStudioTactileReliefMode();
    sync();
    const stops = [
      subscribeLiveFoleyState(sync),
      subscribeLiveNibVfxMode(sync),
      subscribeStudioTactileReliefMode(sync),
      subscribeStudioRebelleEnvironment(sync),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);
  return count;
}
