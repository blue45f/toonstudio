/**
 * 간단 그리기 화면의 대기 검색 호스트.
 *
 * 간단 화면은 레이어 패널을 처음 열 때까지 인스펙터(검색 호스트가 들어 있는 곳)를
 * 마운트하지 않는다. 그동안 F1·⌘K가 사이트 전역 "통합 검색"으로 새어 원고 명령이
 * "현재 프로젝트 관리 화면에는 원고 캔버스가 열려 있지 않아…"로 막히던 문제를 막는다.
 * 명령 실행은 전역 실행 등록부로 바로 하고, 인스펙터·팔레트로 가야 하는 항목만
 * 레이어 패널을 열어 인스펙터 호스트에 이어 넘긴다.
 */

import { StudioCommandSearchHost } from "../StudioCommandSearchHost";
import { getStudioCommandExecutionBindings } from "../hardware/command-execution-registry";
import { deferStudioCommandSearchAction, openStudioHelpCenter } from "../studio-help-center-channel";
import { openStudioHelpHub } from "../inspector/help-hub-channel";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";

import type { StudioCommandSearchDeferredAction } from "../studio-help-center-channel";

const LAYERS_TRIGGER_SELECTORS = [
  "[data-studio-clarity-find-tools]",
  '[data-studio-clarity-open="layers"]',
] as const;

function findLayersTrigger(): HTMLElement {
  for (const selector of LAYERS_TRIGGER_SELECTORS) {
    const found = document.querySelector<HTMLElement>(selector);
    if (found) return found;
  }
  return document.body;
}

/** 튜토리얼 행: 원고의 '사용법 · 기능 튜토리얼' 명령(실행 시점에 찾는다), 없으면 도움말 허브의 배우기 탭. */
function openTutorials(): void {
  const tutorials = getStudioCommandExecutionBindings().get("help.feature-tutorials");
  if (tutorials && !tutorials.disabled) {
    tutorials.execute();
    return;
  }
  openStudioHelpHub({ initialTab: "learn" });
}

export function StudioCommandSearchStandby() {
  const clarity = useStudioDrawingClarity();
  // 패널을 먼저 열고 이동을 맡긴다. 인스펙터 호스트가 이미 붙어 있으면 맡기는 순간 바로 꺼내 가므로,
  // 패널 열기가 그 이동을 덮지 않게 순서를 둔다.
  const handOff = (action: StudioCommandSearchDeferredAction) => {
    clarity?.reveal("layers", findLayersTrigger());
    deferStudioCommandSearchAction(action);
  };
  return (
    <StudioCommandSearchHost
      standby
      hideTrigger
      onNavigateInspector={(route, focusTarget) =>
        handOff(focusTarget ? { type: "inspector", route, focusTarget } : { type: "inspector", route })}
      onExpandPalette={(paletteId) => handOff({ type: "palette", paletteId })}
      onOpenHelp={(_helpNodeId, commandId) =>
        openStudioHelpCenter({ section: "current-tool", toolCommandId: commandId })}
      onOpenTutorial={openTutorials}
    />
  );
}
