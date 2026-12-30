// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  isStudioFreeLayerEditOpenDetail,
  STUDIO_FREE_LAYER_EDIT_OPEN_EVENT,
  takeStudioFreeLayerEditRequest,
  type StudioFreeLayerEditOpenOutcome,
} from "../ai/studio-free-image-layer-edit-request";
import {
  getStudioImageFillToolRequestSnapshot,
  isStudioImageFillToolOpenDetail,
  STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT,
  takeStudioImageFillToolRequest,
} from "../ai/studio-image-fill-tools-open-request";
import { useStudioImageToolInspectorWake } from "../inspector/useStudioImageToolInspectorWake";
import { StudioExpandedEngineRealToolCard } from "./StudioExpandedEngineRealToolCard";

const OPEN_LABEL = "선택한 그림 레이어에서 AI 지우기·채우기 열기";
const COLOR_LABEL = "선택한 그림에서 자동 채색 힌트 열기";
const UNSUPPORTED_REASON = "숨긴 레이어예요. 보이게 한 뒤 다시 눌러 주세요.";

const requests: string[] = [];
/** 닫힌 속성 패널은 직접 답하지 않는다. 이때 헤더가 요청을 받으면 opening이 된다. */
let answer: StudioFreeLayerEditOpenOutcome | null = "opened";
const inspectorStandIn = (event: Event) => {
  const detail: unknown = event instanceof CustomEvent ? event.detail : null;
  if (isStudioFreeLayerEditOpenDetail(detail)) requests.push(detail.mode);
  else if (isStudioImageFillToolOpenDetail(detail)) requests.push(detail.tool);
  else return;
  if (!answer) return;
  detail.outcome = answer;
  if (answer === "unsupported") detail.reason = UNSUPPORTED_REASON;
};

const noticeText = () => screen.getByTestId("expanded-tool-real-tool-notice").textContent;

beforeEach(() => {
  requests.length = 0;
  answer = "opened";
  window.addEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, inspectorStandIn);
  window.addEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, inspectorStandIn);
});

afterEach(() => {
  cleanup();
  window.removeEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, inspectorStandIn);
  window.removeEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, inspectorStandIn);
  takeStudioFreeLayerEditRequest();
  takeStudioImageFillToolRequest("auto-color");
  useI18n.setState({ lang: "ko" });
});

describe("StudioExpandedEngineRealToolCard", () => {
  it("색 힌트 예시에서 직접 열기를 누르면 선택한 그림의 채우기·선화 탭을 열고 서랍을 닫는다", () => {
    const wake = vi.fn();
    renderHook(() => useStudioImageToolInspectorWake(wake));
    const onCloseDrawer = vi.fn();
    render(<StudioExpandedEngineRealToolCard loaderId="colorize-mask-engine" onCloseDrawer={onCloseDrawer} />);
    expect(screen.getByTestId("expanded-tool-real-tool-card").getAttribute("data-real-tool")).toBe("auto-color");
    expect(requests).toEqual([]);
    expect(wake).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: COLOR_LABEL }));
    expect(requests).toEqual(["auto-color"]);
    expect(wake).toHaveBeenCalledWith({ primary: "properties", image: "fill" });
    expect(noticeText()).toBe("선택한 그림 레이어의 자동 채색 힌트를 열었어요.");
    expect(onCloseDrawer).toHaveBeenCalledOnce();
  });

  it.each([
    ["colorize-mask-engine", COLOR_LABEL, "auto-color"],
    ["patchmatch-inpaint-engine", OPEN_LABEL, "remove"],
  ] as const)("%s에서 닫힌 속성 패널이 열기 요청을 받으면 서랍을 닫고 대기 요청을 남긴다", (loaderId, label, tool) => {
    answer = null;
    const wake = vi.fn();
    renderHook(() => useStudioImageToolInspectorWake(wake));
    const onCloseDrawer = vi.fn();
    render(<StudioExpandedEngineRealToolCard loaderId={loaderId} onCloseDrawer={onCloseDrawer} />);

    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(requests).toEqual([tool]);
    expect(wake).toHaveBeenCalledWith({ primary: "layers" });
    expect(noticeText()).toContain("속성 패널을 여는 중이에요.");
    expect(onCloseDrawer).toHaveBeenCalledOnce();
    if (tool === "auto-color") expect(takeStudioImageFillToolRequest(tool)).toBe(true);
    else expect(takeStudioFreeLayerEditRequest()).toBe(tool);
  });

  it.each([
    ["no-image", "캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요."],
    ["unsupported", `이 그림에서는 쓸 수 없어요: ${UNSUPPORTED_REASON}`],
    ["unhandled", "작업 패널(속성)을 열고 그림 레이어를 골라 주세요."],
  ] as const)("자동 채색 힌트를 못 열면(%s) 안내를 남기고 같은 버튼으로 다시 열 수 있다", (response, message) => {
    answer = response === "unhandled" ? null : response;
    const onCloseDrawer = vi.fn();
    render(<StudioExpandedEngineRealToolCard loaderId="colorize-mask-engine" onCloseDrawer={onCloseDrawer} />);
    const open = screen.getByRole("button", { name: COLOR_LABEL });
    fireEvent.click(open);
    expect(noticeText()).toBe(message);
    expect(onCloseDrawer).not.toHaveBeenCalled();
    expect(getStudioImageFillToolRequestSnapshot()?.tool).toBe(response === "unsupported" ? undefined : "auto-color");

    answer = "opened";
    fireEvent.click(open);
    expect(requests).toEqual(["auto-color", "auto-color"]);
    expect(noticeText()).toBe("선택한 그림 레이어의 자동 채색 힌트를 열었어요.");
    expect(onCloseDrawer).toHaveBeenCalledOnce();
  });

  it("PatchMatch 카드는 그림 레이어 AI 지우기 대화 상자 열기를 요청하고, 열리면 서랍을 닫는다", () => {
    const onCloseDrawer = vi.fn();
    render(<StudioExpandedEngineRealToolCard loaderId="patchmatch-inpaint-engine" onCloseDrawer={onCloseDrawer} />);
    const card = screen.getByTestId("expanded-tool-real-tool-card");
    expect(card.getAttribute("data-real-tool")).toBe("free-layer-erase");
    expect(card.textContent).toContain("'기기에서 지우기'는 주변 무늬로 메우고 그림이 기기를 떠나지 않아요.");

    fireEvent.click(screen.getByRole("button", { name: OPEN_LABEL }));

    expect(requests).toEqual(["remove"]);
    expect(onCloseDrawer).toHaveBeenCalledOnce();
    expect(noticeText()).toBe("선택한 그림 레이어의 AI 지우기·채우기·넓히기를 열었어요.");
  });

  it("그림 레이어를 고르지 않았거나 열 수 없는 그림이면 서랍을 닫지 않고 사유와 다음 행동을 알린다", () => {
    const onCloseDrawer = vi.fn();
    render(<StudioExpandedEngineRealToolCard loaderId="patchmatch-inpaint-engine" onCloseDrawer={onCloseDrawer} />);
    const open = screen.getByRole("button", { name: OPEN_LABEL });

    answer = "no-image";
    fireEvent.click(open);
    expect(noticeText()).toBe("캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요.");
    // 대기 요청이 남아 있어 1분 안에 그림 레이어를 고르면 그 자리에서 열린다.
    expect(takeStudioFreeLayerEditRequest()).toBe("remove");

    answer = "unsupported";
    fireEvent.click(open);
    expect(noticeText()).toBe(`이 그림은 AI로 고칠 수 없어요: ${UNSUPPORTED_REASON}`);
    expect(takeStudioFreeLayerEditRequest()).toBeNull();

    answer = null;
    fireEvent.click(open);
    expect(noticeText()).toBe("작업 패널(속성)을 열고 그림 레이어를 골라 주세요.");

    expect(requests).toEqual(["remove", "remove", "remove"]);
    expect(onCloseDrawer).not.toHaveBeenCalled();
  });

  it("알림 영역은 처음부터 빈칸으로 있고 글자만 바뀌며, 같은 결과를 다시 누르면 비웠다가 다시 넣어 다시 읽힌다", async () => {
    const onCloseDrawer = vi.fn();
    render(<StudioExpandedEngineRealToolCard loaderId="patchmatch-inpaint-engine" onCloseDrawer={onCloseDrawer} />);
    const region = screen.getByTestId("expanded-tool-real-tool-notice");
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("");

    answer = "no-image";
    const noImage = "캔버스에서 그림 레이어를 먼저 골라 주세요. 1분 안에 고르면 바로 열려요.";
    const open = screen.getByRole("button", { name: OPEN_LABEL });
    fireEvent.click(open);
    expect(screen.getByTestId("expanded-tool-real-tool-notice")).toBe(region);
    expect(region.textContent).toBe(noImage);

    // 같은 결과를 다시 누르면 같은 글자를 그대로 두지 않고, 비운 뒤 잠시 뒤 다시 넣는다.
    fireEvent.click(open);
    expect(region.textContent).toBe("");
    await waitFor(() => expect(region.textContent).toBe(noImage));
    expect(screen.getByTestId("expanded-tool-real-tool-notice")).toBe(region);
    expect(requests).toEqual(["remove", "remove"]);
    expect(onCloseDrawer).not.toHaveBeenCalled();
  });

  it("음성 카드는 예시 시간표가 소리를 내지 않는다고 밝히고 등록된 모션 웹툰 화면을 새 탭으로 연다", () => {
    render(<StudioExpandedEngineRealToolCard loaderId="neural-voice-lipsync-engine" />);
    const card = screen.getByTestId("expanded-tool-real-tool-card");
    expect(card.getAttribute("data-real-tool")).toBe("motion-webtoon-voice");
    expect(card.textContent).toContain("이 예시 시간표는 소리를 내지 않아요.");
    expect(card.textContent).toContain("'음성 켜기'를 누르고 재생하세요.");

    const link = screen.getByRole("link", { name: "모션 웹툰 열기(새 탭)" });
    expect(link.getAttribute("href")).toBe("/studio/motion-webtoon");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(requests).toEqual([]);
  });

  it("실제 도구로 이을 곳이 없는 엔진에는 아무것도 그리지 않는다", () => {
    const { container } = render(<StudioExpandedEngineRealToolCard loaderId="planned-rive-state-machine" />);
    expect(container.innerHTML).toBe("");
  });

  it("화면 언어가 영어면 안내·단추·열기 결과도 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const color = render(<StudioExpandedEngineRealToolCard loaderId="colorize-mask-engine" />);
    expect(screen.getByTestId("expanded-tool-real-tool-card").textContent).toContain("Dab colors inside the lines");
    fireEvent.click(screen.getByRole("button", { name: "Open auto color hints for the selected image" }));
    expect(noticeText()).toBe("Opened auto color hints for the selected image layer.");
    color.unmount();

    const patchmatch = render(<StudioExpandedEngineRealToolCard loaderId="patchmatch-inpaint-engine" />);
    expect(screen.getByTestId("expanded-tool-real-tool-card").textContent).toContain(
      "\"Erase on this device\" fills from nearby texture and the image never leaves this device.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Open AI erase and fill on the selected image layer" }));
    expect(noticeText()).toBe("Opened AI erase, fill and expand for the selected image layer.");
    patchmatch.unmount();

    render(<StudioExpandedEngineRealToolCard loaderId="neural-voice-lipsync-engine" />);
    expect(screen.getByTestId("expanded-tool-real-tool-card").textContent).toContain("This sample timeline makes no sound.");
    expect(screen.getByRole("link", { name: "Open Motion Webtoon (new tab)" }).getAttribute("href")).toBe("/studio/motion-webtoon");
  });
});
