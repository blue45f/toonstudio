// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isStudioShadingAssistOpenDetail,
  STUDIO_SHADING_ASSIST_OPEN_EVENT,
  takeStudioShadingAssistRequest,
  type StudioShadingAssistOpenOutcome,
} from "../shading/studio-shading-assist-open-request";

import * as underpaintingColorizeModule from "../fill/StudioUnderpaintingColorizePanel";
import { getEcosystemLazyEntry } from "./studio-ecosystem-lazy-registry";
import { StudioExpandedToolUiStage } from "./StudioExpandedToolUiStage";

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

describe("확장 도구 서랍 · 3층 분리 A~F 자동 채색 패널", () => {
  function renderUnderpainting(onActivity = vi.fn(), onCloseDrawer = vi.fn()) {
    const onCommitSeededCanvasPages = vi.fn(() => true);
    render(
      <StudioExpandedToolUiStage
        loaderId="underpainting-panel"
        primaryExportName="StudioUnderpaintingColorizePanel"
        loadedModule={underpaintingColorizeModule}
        projectId="underpainting-test"
        onBack={vi.fn()}
        onActivity={onActivity}
        onCloseDrawer={onCloseDrawer}
        onCommitSeededCanvasPages={onCommitSeededCanvasPages}
      />,
    );
    return { onActivity, onCloseDrawer, onCommitSeededCanvasPages };
  }

  it("지연 레지스트리는 실동작 3층 A~F 자동 채색 패널을 동적 로드한다", () => {
    expect(getEcosystemLazyEntry("underpainting-panel")).toMatchObject({
      modulePath: "../fill/StudioUnderpaintingColorizePanel",
      primaryExportName: "StudioUnderpaintingColorizePanel",
    });
  });

  it("3층 분리 레이어를 생성해 캔버스 삽입 콜백과 작업 사본에 함께 반영한다", async () => {
    const { onActivity, onCommitSeededCanvasPages } = renderUnderpainting();
    expect(screen.getByTestId("studio-underpainting-colorize-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("underpainting-label-C"));
    fireEvent.click(screen.getByTestId("underpainting-commit-canvas-btn"));
    await waitFor(() => expect(onCommitSeededCanvasPages).toHaveBeenCalledTimes(1));
    const firstCall = onCommitSeededCanvasPages.mock.calls[0] as unknown as
      | [readonly { readonly elements: readonly unknown[] }[]]
      | undefined;
    const committedPages = firstCall?.[0];
    expect(committedPages?.[0]?.elements.length).toBeGreaterThanOrEqual(4);
    expect(onActivity).toHaveBeenCalled();
  });
});
