// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isStudioShadingAssistOpenDetail,
  STUDIO_SHADING_ASSIST_OPEN_EVENT,
  takeStudioShadingAssistRequest,
  type StudioShadingAssistOpenOutcome,
} from "../shading/studio-shading-assist-open-request";

import * as shadingOpenCardModule from "./StudioExpandedShadingOpenCard";
import { getEcosystemLazyEntry } from "./studio-ecosystem-lazy-registry";
import { StudioExpandedToolUiStage } from "./StudioExpandedToolUiStage";
import { commitUnderpaintingJob } from "./studio-expanded-tool-live-adapters";

import { useI18n } from "@/shared/lib/i18n";

const requests: Array<string | null> = [];
let outcome: StudioShadingAssistOpenOutcome = "opened";
const listener = (event: Event) => {
  const detail = event instanceof CustomEvent ? event.detail : null;
  if (!isStudioShadingAssistOpenDetail(detail)) return;
  requests.push(detail.geometry);
  detail.outcome = outcome;
};

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  requests.length = 0;
  outcome = "opened";
  window.addEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
});

afterEach(() => {
  window.removeEventListener(STUDIO_SHADING_ASSIST_OPEN_EVENT, listener);
  takeStudioShadingAssistRequest();
  cleanup();
  localStorage.clear();
});

function renderStage(onActivity = vi.fn(), onCloseDrawer = vi.fn()) {
  // 예전 무대가 그리던 예제 패널 대신, 넘겨받은 모듈은 아예 그리지 않아야 한다.
  const SamplePanel = vi.fn(() => <p>예제 그림 패널</p>);
  render(
    <StudioExpandedToolUiStage
      loaderId="shading-assist-panel"
      primaryExportName="StudioShadingAssistWiredPanel"
      loadedModule={{ StudioShadingAssistWiredPanel: SamplePanel }}
      projectId="shading-test"
      onBack={vi.fn()}
      onActivity={onActivity}
      onCloseDrawer={onCloseDrawer}
    />,
  );
  return { onActivity, onCloseDrawer, SamplePanel };
}

describe("확장 도구 서랍 · 자동 음영 보조 실행", () => {
  it("예제 그림 패널을 그리지 않고 선택한 그림의 실제 자동 명암을 AI 입체로 열기를 요청한다", () => {
    const { onActivity, onCloseDrawer, SamplePanel } = renderStage();
    expect(SamplePanel).not.toHaveBeenCalled();
    expect(screen.queryByText("예제 그림 패널")).toBeNull();
    expect(screen.getByText("자동 음영 보조는 선택한 그림 레이어에서 실제로 동작해요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "선택한 그림에서 열기" }));
    expect(requests).toEqual(["depth"]);
    expect(onActivity).toHaveBeenCalledWith("자동 명암을 AI 입체로 열었어요.");
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
  });

  it("그림 레이어가 없으면 그 사실을 활동 기록에 남기고 서랍은 닫지 않는다", () => {
    outcome = "no-image";
    const { onActivity, onCloseDrawer } = renderStage();
    fireEvent.click(screen.getByRole("button", { name: "선택한 그림에서 열기" }));
    expect(onActivity).toHaveBeenCalledWith("캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요.");
    expect(onCloseDrawer).not.toHaveBeenCalled();
  });
});

describe("확장 도구 서랍 · 3층 언더페인팅(REA 10회차)", () => {
  function renderUnderpainting(onActivity = vi.fn(), onCloseDrawer = vi.fn()) {
    render(
      <StudioExpandedToolUiStage
        loaderId="underpainting-panel"
        primaryExportName="StudioExpandedShadingOpenCard"
        loadedModule={shadingOpenCardModule}
        projectId="underpainting-test"
        onBack={vi.fn()}
        onActivity={onActivity}
        onCloseDrawer={onCloseDrawer}
      />,
    );
    return { onActivity, onCloseDrawer };
  }

  it("지연 레지스트리는 예전 3층 언더페인팅 패널 대신 작은 카드 모듈만 불러온다", () => {
    expect(getEcosystemLazyEntry("underpainting-panel")).toMatchObject({ modulePath: "./StudioExpandedShadingOpenCard", primaryExportName: "StudioExpandedShadingOpenCard" });
  });

  it("문서에 그리지 않는다고 밝힌 뒤, 단추로 실제 자동 명암 열기를 요청한다", () => {
    const { onActivity, onCloseDrawer } = renderUnderpainting();
    expect(screen.getByText("3층 자동 채색은 아직 문서에 그리지 않아요. 선화를 '참조'로 두고 밑색 레이어에서 '자동 명암'을 쓰면 그림자·빛 레이어를 실제로 만들어요.")).toBeTruthy();
    expect(screen.queryByText(/반영했어요/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "선택한 그림에서 자동 명암 열기" }));
    expect(requests).toEqual([null]);
    expect(onActivity).toHaveBeenCalledWith("자동 명암을 열었어요. 선화 레이어를 '참조'로 두면 선으로 부위를 나눠 읽어요.");
    expect(onActivity.mock.calls.flat().join(" ")).not.toMatch(/반영했어요/u);
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
  });

  it("예전 기록은 문서에 반영되지 않았다고 밝혀 보여 주고, 그림이 없으면 서랍을 닫지 않는다", () => {
    commitUnderpaintingJob("underpainting-test", {
      cutId: "cut-01", lineartLayerId: "layer-lineart", characterPalettes: {}, markingStrokes: [], outputMode: "base_shadow_highlight",
      shadingLevel: "cel_highlight", propagateFromFirstCut: true, shadowOpacity: 0.48, highlightOpacity: 0.58,
    });
    outcome = "no-image";
    const { onActivity, onCloseDrawer } = renderUnderpainting();
    expect(screen.getByTestId("underpainting-history").textContent).toContain("이전 기록(문서에는 반영되지 않았어요)");
    fireEvent.click(screen.getByRole("button", { name: "선택한 그림에서 자동 명암 열기" }));
    expect(onActivity).toHaveBeenCalledWith("캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요.");
    expect(onCloseDrawer).not.toHaveBeenCalled();
  });
});
