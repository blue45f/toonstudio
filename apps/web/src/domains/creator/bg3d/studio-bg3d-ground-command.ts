import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

/** 이동량은 월드 Y축 기준이다. 여러 대상을 서로 다른 높이로 옮긴 경우 하나의 거리로 표시하지 않는다. */
export type StudioBg3dGroundResult =
  | { readonly status: "moved"; readonly moved: number; readonly deltaY: number | null; readonly skipped: number }
  | { readonly status: "already"; readonly skipped: number }
  | { readonly status: "empty" | "locked" | "hidden" | "background" | "unavailable" | "busy" };

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("StudioBg3dProfessionalWorkspace", ko, en);

export function describeStudioBg3dGroundResult(result?: StudioBg3dGroundResult): string {
  const skipped = result && "skipped" in result && result.skipped > 0
    ? bi(` · ${result.skipped}개 제외`, ` · ${result.skipped} skipped`) : "";
  switch (result?.status) {
    case "empty": return bi("바닥에 맞출 인물이나 소품을 선택해 주세요.", "Select a character or prop to place on the floor.");
    case "locked": return bi("선택한 대상의 잠금을 먼저 풀어 주세요.", "Unlock the selection first.");
    case "hidden": return bi("숨긴 대상을 먼저 표시해 주세요.", "Show the hidden selection first.");
    case "background": return bi("배경 위에 놓을 인물이나 소품을 선택해 주세요.", "Select a character or prop to place in this set.");
    case "busy": return bi("진행 중인 작업을 마친 뒤 다시 시도해 주세요.", "Finish the current operation and try again.");
    case "already": return bi("이미 바닥에 맞춰져 있어요.", "Already on the floor.") + skipped;
    case "moved": {
      const { moved, deltaY } = result;
      if (moved === 1 && deltaY !== null && Number.isFinite(deltaY) && Math.abs(deltaY) >= 0.001) {
        const distance = Number(Math.abs(deltaY).toFixed(3));
        return (deltaY > 0
          ? bi(`바닥에 맞춰 ${distance} m 올렸어요.`, `Moved up ${distance} m to the floor.`)
          : bi(`바닥에 맞춰 ${distance} m 내렸어요.`, `Moved down ${distance} m to the floor.`)) + skipped;
      }
      return bi(`${moved}개를 바닥에 맞췄어요.`, `Placed ${moved} on the floor.`) + skipped;
    }
    default: return bi("현재 위치를 확인할 수 없어 바닥에 맞추지 못했어요.", "Could not determine the position for floor placement.");
  }
}
