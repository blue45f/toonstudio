// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CloudCreditHubDisclosure } from "./CloudCreditHubDisclosure";
import { CloudCreditPriorityPanel, type CloudCreditPriorityPanelProps } from "./CloudCreditPriorityPanel";

const mocks = vi.hoisted(() => ({
  copyText: vi.fn<(text: string) => Promise<boolean>>(),
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: mocks.copyText,
}));

const BASE_PROPS: CloudCreditPriorityPanelProps = {
  manuscriptVisibility: "published",
  kind: "image-to-video",
  prompt: "주인공이 천천히 고개를 돌리고 머리카락이 흔들려요.",
  negative: "얼굴 왜곡",
  aspect: "landscape",
  frames: 81,
  strength: 0.45,
  hasUserApiKey: false,
  managedRuntimeReady: false,
};

function renderPanel(overrides: Partial<CloudCreditPriorityPanelProps> = {}) {
  return render(
    <MemoryRouter initialEntries={["/studio/generate"]}>
      <CloudCreditPriorityPanel {...BASE_PROPS} {...overrides} />
    </MemoryRouter>,
  );
}

function approveProvider() {
  fireEvent.click(screen.getByRole("checkbox", { name: /데이터 처리 조건/u }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.copyText.mockResolvedValue(true);
});

afterEach(cleanup);

describe("CloudCreditPriorityPanel", () => {
  it("공개 여부만 바뀌어도 외부 링크·복사·미리보기·JSON을 닫고 소진 시뮬레이션에도 보호한다", () => {
    const view = renderPanel({ hasUserApiKey: true });
    approveProvider();
    expect(screen.getByRole("button", { name: "프롬프트 팩 복사" })).toBeTruthy();
    view.rerender(
      <MemoryRouter initialEntries={["/studio/generate"]}>
        <CloudCreditPriorityPanel {...BASE_PROPS} hasUserApiKey manuscriptVisibility="unpublished" />
      </MemoryRouter>,
    );
    const panel = view.container.querySelector("[data-generative-cloud-priority]");
    expect(panel?.getAttribute("data-generative-cloud-priority")).toBe("local-gpu");
    fireEvent.click(screen.getByRole("button", { name: "1순위 사용자 키 소진" }));
    expect(panel?.getAttribute("data-generative-cloud-priority")).toBe("local-gpu");
    expect(screen.getAllByText("비공개 원고 보호 차단")).toHaveLength(2);
    expect(panel?.querySelector('a[href^="https:"]')).toBeNull();
    expect(screen.queryByRole("button", { name: /프롬프트 팩 복사|JSON 핸드오프 저장/u })).toBeNull();
    expect(panel?.textContent).not.toContain("flow.google.com");
    expect(panel?.textContent).not.toContain(BASE_PROPS.prompt);
    expect(panel?.textContent).not.toContain(BASE_PROPS.negative);
    expect(mocks.copyText).not.toHaveBeenCalled();
  });

  it("공용 허브의 내장 예문만 공개로 취급하고 사용자 아이디어는 모드를 바꿔도 보호한다", async () => {
    const hub = (defaultPrompt?: string) => (
      <MemoryRouter><CloudCreditHubDisclosure defaultPrompt={defaultPrompt} /></MemoryRouter>
    );
    const view = render(hub());
    const details = screen.getByTestId("cloud-credit-hub-disclosure");
    details.setAttribute("open", "");
    fireEvent(details, new Event("toggle"));
    await screen.findByRole("checkbox", { name: /데이터 처리 조건/u });
    expect(details.querySelector('a[href^="https:"]')).toBeNull();
    approveProvider();
    expect(screen.getByRole("link", { name: /Google AI Studio 열기/u })).toBeTruthy();
    view.rerender(hub("신작 반전 장면"));
    expect(screen.getByText("비공개 원고 보호 차단")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Meshy 3D" }));
    expect(details.querySelector('a[href^="https:"]')).toBeNull();
    expect(details.textContent).not.toContain("신작 반전 장면");
  });

  it("prioritizes Tier 2 Google Flow free credits when no personal key or local GPU is ready", () => {
    renderPanel();

    expect(screen.getByText("자동 결제 없음 · 외부 잔액 직접 확인")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /flow\.google\.com 열기/u })).toBeNull();
    approveProvider();

    const tierList = screen.getByRole("list", { name: "생성 우선순위 단계" });
    const items = within(tierList).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]?.getAttribute("aria-current")).toBeNull();
    expect(items[1]?.getAttribute("aria-current")).toBe("step");
    expect(items[2]?.getAttribute("aria-current")).toBeNull();

    const flowLink = screen.getByRole("link", { name: /flow\.google\.com 열기/u });
    expect(flowLink.getAttribute("href")).toBe("https://flow.google.com");
    expect(flowLink.getAttribute("target")).toBe("_blank");

    expect(screen.queryByRole("link", { name: /Canva 열기/u })).toBeNull();
    expect(flowLink.getAttribute("rel")).toContain("noreferrer");

    expect(screen.getByRole("link", { name: /AI 키·우선순위 설정/u }).getAttribute("href")).toBe("/settings/ai");
    expect(screen.getByRole("link", { name: /홍보 영상 조립실/u }).getAttribute("href")).toBe("/showcase/promo");
  });

  it("renders Cloudflare FLUX / Google AI Studio for render-to-2d and Meshy / Hunyuan3D for image-to-3d", () => {
    const first = renderPanel({ kind: "render-to-2d" });
    approveProvider();
    const render2dTiers = screen.getByRole("list", { name: "생성 우선순위 단계" });
    expect(within(render2dTiers).getByText(/FLUX\.1-schnell/u)).toBeTruthy();
    expect(within(render2dTiers).getByText(/10,000 Neurons/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Google AI Studio 열기/u }).getAttribute("href")).toBe(
      "https://aistudio.google.com",
    );
    const select = screen.getByRole("combobox", { name: /전달할 서비스/u });
    for (const [id, href, name] of [
      ["cloudflare-flux", "https://dash.cloudflare.com", "Cloudflare"],
      ["canva", "https://www.canva.com", "Canva"],
      ["google-ai-studio", "https://aistudio.google.com", "Google AI Studio"],
    ] as const) {
      fireEvent.change(select, { target: { value: id } });
      expect(first.container.querySelector("pre, a[href^='https:']")).toBeNull();
      expect(screen.queryByRole("button", { name: /팩 복사|JSON 핸드오프/u })).toBeNull();
      approveProvider();
      expect(first.container.querySelectorAll("a[href^='https:']")).toHaveLength(1);
      expect(first.container.querySelector("a[href^='https:']")?.getAttribute("href")).toBe(href);
      expect(first.container.querySelector("pre")?.textContent).toContain(name);
      approveProvider();
      expect(first.container.querySelector("pre, a[href^='https:']")).toBeNull();
      approveProvider();
    }
    first.unmount();

    renderPanel({ kind: "image-to-3d" });
    approveProvider();
    const mesh3dTiers = screen.getByRole("list", { name: "생성 우선순위 단계" });
    expect(within(mesh3dTiers).getByText(/Meshy 보유 크레딧 풀/u)).toBeTruthy();
    expect(within(mesh3dTiers).getByText(/Hunyuan3D/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Meshy 열기/u }).getAttribute("href")).toBe("https://www.meshy.ai");
  });

  it("activates Tier 1 BYOK first when hasUserApiKey is true", () => {
    renderPanel({ hasUserApiKey: true, managedRuntimeReady: false });

    const tierList = screen.getByRole("list", { name: "생성 우선순위 단계" });
    const [firstTier] = within(tierList).getAllByRole("listitem");
    expect(firstTier).toBeDefined();
    if (!firstTier) return;
    expect(firstTier.getAttribute("aria-current")).toBe("step");
    expect(within(firstTier).getByText(/Google Veo API/u)).toBeTruthy();
    expect(within(firstTier).getByText("우선 경로")).toBeTruthy();
  });

  it("copies the mode-tuned prompt pack with copyText and resets state honestly on failure or prop change", async () => {
    const view = renderPanel();
    approveProvider();

    fireEvent.click(screen.getByRole("button", { name: "프롬프트 팩 복사" }));
    await waitFor(() => expect(mocks.copyText).toHaveBeenCalledOnce());
    expect(mocks.copyText.mock.calls[0]?.[0]).toContain("Google Flow · Veo 3.1");
    expect(mocks.copyText.mock.calls[0]?.[0]).toContain("얼굴 왜곡");
    expect(screen.getByRole("button", { name: "프롬프트 복사됨" })).toBeTruthy();

    view.rerender(
      <MemoryRouter initialEntries={["/studio/generate"]}>
        <CloudCreditPriorityPanel {...BASE_PROPS} prompt="다른 장면 연출" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: /프롬프트 팩 복사|프롬프트 복사됨/u })).toBeNull();
    approveProvider();
    expect(screen.getByRole("button", { name: "프롬프트 팩 복사" })).toBeTruthy();

    mocks.copyText.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "프롬프트 팩 복사" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("클립보드 복사 권한을 확인"),
    );
  });

  it("downloads the JSON handoff pack and announces the saved filename", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:cloud-handoff");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    try {
      renderPanel({ kind: "image-to-video" });
      approveProvider();
      fireEvent.click(screen.getByRole("button", { name: "JSON 핸드오프 저장" }));
      expect(createObjectUrlSpy).toHaveBeenCalledOnce();
      expect(clickSpy).toHaveBeenCalledOnce();
      expect(screen.getByRole("status").textContent).toContain(
        "toonstudio-cloud-handoff-image-to-video.json",
      );
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
      clickSpy.mockRestore();
    }
  });

  it("simulates credit exhaustion across Tier 1 -> Tier 2 -> Tier 3 and displays 8/12/24GB VRAM guidance", () => {
    renderPanel({ hasUserApiKey: false, managedRuntimeReady: true });

    const tierList = screen.getByRole("list", { name: "생성 우선순위 단계" });
    const getItems = () => within(tierList).getAllByRole("listitem");

    expect(getItems()[1]?.getAttribute("aria-current")).toBe("step");

    fireEvent.click(screen.getByRole("button", { name: "사용자 API 키 연결 가정" }));
    expect(getItems()[0]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("적용 1건")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "1순위 사용자 키 소진" }));
    expect(getItems()[1]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("적용 2건")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "2순위 무료 크레딧 소진" }));
    expect(getItems()[2]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("적용 3건")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "기본 상태로 초기화" }));
    expect(getItems()[1]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("기본 순서")).toBeTruthy();

    expect(screen.getByText("8GB VRAM")).toBeTruthy();
    expect(screen.getByText("12GB VRAM")).toBeTruthy();
    expect(screen.getByText("24GB VRAM")).toBeTruthy();
  });
});
