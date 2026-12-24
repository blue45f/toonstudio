// @vitest-environment jsdom

/**
 * 기기 채색과 풍경 애니풍의 모델은 이용 조건 때문에 앱에 없고 받을 길도 없다. 늘 실패하는 도구를 권하지 않고,
 * 키 없이 되는 채색으로 데려가는지 지킨다.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { buildColorizePsdBridgePlan } from "../export/colorize-psd-bridge";
import { buildAutoColorLayerPlan } from "../planning/studio-auto-color-layers";
import { registerOwnModelWeights } from "../wasm64/own-model-weights";

import { buildColorizeLayerGuarantee } from "./colorize-layer-guarantee";
import { buildStudioAgentRouteStates } from "./studio-agent-entry";
import { STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, takeStudioImageFillToolRequest } from "./studio-image-fill-tools-open-request";
import { StudioOnnxInspectorImageTools } from "./StudioOnnxInspectorImageTools";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

vi.mock("./StudioFreeImageLayerEditLauncher", () => ({ StudioFreeImageLayerEditLauncher: () => null }));

const DEVICE_COLORING = /기기 채색|기기에서 채색|[Cc]olor on this device|[Oo]n-[Dd]evice [Cc]olor/u;
const model = { selected: { id: "line", type: "image", src: "data:image/png;base64,bGluZQ==" }, patchEl: vi.fn() } as unknown as StudioInspectorAsideModel;
const show = async () => {
  const view = render(<StudioOnnxInspectorImageTools model={model} />);
  await screen.findByRole("button", { name: /기기에서 애니풍으로 변환|Convert on this device/u }, { timeout: 20_000 });
  return view;
};

afterEach(() => {
  cleanup();
  registerOwnModelWeights("tag2pix", null);
  registerOwnModelWeights("animegan2-paprika", null);
  takeStudioImageFillToolRequest("auto-color");
  showStudioIn("ko");
});

describe("모델이 앱에 없는 채색", () => {
  it.each(["ko", "en"] as const)("%s 화면에서 늘 실패하는 기기 채색과 풍경 화풍을 권하지 않는다", async (lang) => {
    showStudioIn(lang);
    const { container } = await show();
    expect(container.textContent).not.toMatch(DEVICE_COLORING);
    expect(container.textContent).not.toMatch(/79\s?MB/u);
    expect(screen.queryByRole("button", { name: /풍경·컷 전반|Scenery and panels/u })).toBeNull();
    if (lang === "en") expect(hangulOnScreen(container)).toEqual([]);
  });

  it("그 자리의 단추가 키 없이 되는 자동 채색 힌트를 열고, 못 여는 그림이면 까닭을 말한다", async () => {
    const opened: string[] = [];
    const listen = (event: Event) => {
      const { detail } = event as CustomEvent<{ tool: string; outcome?: string; reason?: string }>;
      opened.push(detail.tool);
      detail.outcome = opened.length === 1 ? "opened" : "unsupported";
      if (opened.length > 1) detail.reason = "숨긴 레이어예요.";
    };
    window.addEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listen);
    await show();
    const open = screen.getByRole("button", { name: "자동 채색 힌트 열기" });
    fireEvent.click(open);
    expect(opened).toEqual(["auto-color"]);
    expect(screen.queryByRole("status", { name: "" })?.textContent ?? "").not.toContain("쓸 수 없어요");
    fireEvent.click(open);
    expect(screen.getByText("이 그림에서는 쓸 수 없어요: 숨긴 레이어예요.")).toBeTruthy();
    window.removeEventListener(STUDIO_IMAGE_FILL_TOOL_OPEN_EVENT, listen);
  });

  it("직접 준비한 모델이 등록되어 있을 때만 두 도구가 나온다", async () => {
    registerOwnModelWeights("tag2pix", new Uint8Array(1));
    registerOwnModelWeights("animegan2-paprika", new Uint8Array(1));
    await show();
    expect(await screen.findByRole("button", { name: "기기에서 채색하기" }, { timeout: 20_000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "풍경·컷 전반" })).toBeTruthy();
  });

  it("다른 화면의 안내도 없는 기기 채색으로 보내지 않는다", () => {
    const flat = buildColorizeLayerGuarantee({ source: "cloud-flat" });
    const blocked = buildStudioAgentRouteStates({ textConfigured: false, imageConfigured: false }).map(({ blockedReasonKo }) => blockedReasonKo);
    const advice = [
      flat.warningKo, flat.warningEn, buildAutoColorLayerPlan({ source: "cloud-flat" }).summaryKo,
      ...buildColorizePsdBridgePlan({}).layers.map(({ noteKo }) => noteKo), ...blocked,
    ].filter((text) => text !== null);
    expect(advice.length).toBeGreaterThan(8);
    expect(advice.filter((text) => DEVICE_COLORING.test(text))).toEqual([]);
    expect(flat.warningKo).toContain("자동 채색 힌트");
  });
});
