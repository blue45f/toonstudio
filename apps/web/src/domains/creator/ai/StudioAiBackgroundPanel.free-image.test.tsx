// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getStudioServerAiStatus } from "../workspace/server-ai-client";
import { StudioAiBackgroundPanel } from "./StudioAiBackgroundPanel";

const FREE_IMAGES = {
  configured: true,
  provider: "cloudflare",
  model: "@cf/black-forest-labs/flux-1-schnell",
  width: 1024,
  height: 1024,
  userDailyLimit: 10,
  requiresAuth: true,
};

/** 편집기 호스트가 상태를 받는 것과 같은 경로(getStudioServerAiStatus)로 무료 이미지 상태를 알린다. */
async function publishServerStatus(body: unknown): Promise<void> {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })));
  await act(async () => {
    await getStudioServerAiStatus();
  });
}

function renderPanel(configured = false) {
  const onGenerate = vi.fn();
  render(
    <StudioAiBackgroundPanel
      configured={configured}
      prompt="비 오는 골목"
      onPromptChange={vi.fn()}
      size="1024x1024"
      onSizeChange={vi.fn()}
      busy={false}
      error={null}
      onGenerate={onGenerate}
    />,
  );
  return onGenerate;
}

afterEach(async () => {
  cleanup();
  await publishServerStatus({ configured: true });
  vi.unstubAllGlobals();
});

describe("AI 배경 생성 패널의 무료 이미지 경로", () => {
  it("개인 이미지 키가 없어도 서버 무료 이미지가 준비돼 있으면 안내와 함께 생성을 연다", async () => {
    await publishServerStatus({ configured: true, images: FREE_IMAGES });
    const onGenerate = renderPanel();

    expect(screen.getByTestId("ai-bg-free-image-notice").textContent).toContain("하루 10장");
    const generate = screen.getByRole("button", { name: /배경 생성/u });
    expect(generate.hasAttribute("disabled")).toBe(false);
    fireEvent.click(generate);
    expect(onGenerate).toHaveBeenCalledTimes(1);
    // 무료 이미지 AI는 정사각형만 그리므로 다른 크기는 고를 수 없다.
    expect(screen.getByRole("button", { name: /세로형/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /정사각형/u }).hasAttribute("disabled")).toBe(false);
  });

  it("무료 안내 끝에 서버가 알린 무료 이미지 데이터 약관을 붙인다", async () => {
    await publishServerStatus({
      configured: true,
      images: { ...FREE_IMAGES, dataUsage: "unconfirmed", dataTermsLabel: "무료 할당 데이터 정책이 공식으로 확인되지 않았어요" },
    });
    renderPanel();

    const notice = screen.getByTestId("ai-bg-free-image-notice").textContent ?? "";
    expect(notice).toContain("하루 10장");
    expect(notice).toContain("무료 할당 데이터 정책이 공식으로 확인되지 않았어요");
  });

  it("무료 이미지가 없으면 지금처럼 키 연결 안내를 보이고 생성하지 않는다", async () => {
    await publishServerStatus({ configured: true });
    const onGenerate = renderPanel();

    expect(screen.queryByTestId("ai-bg-free-image-notice")).toBeNull();
    const generate = screen.getByRole("button", { name: /배경 생성/u });
    expect(generate.hasAttribute("disabled")).toBe(true);
    fireEvent.click(generate);
    expect(onGenerate).not.toHaveBeenCalled();
  });

  it("상태를 다시 받지 못하면 지난 무료 이미지 준비 상태를 믿지 않는다", async () => {
    await publishServerStatus({ configured: true, images: FREE_IMAGES });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unavailable", { status: 503 })));
    await act(async () => {
      await expect(getStudioServerAiStatus()).rejects.toBeDefined();
    });
    renderPanel();

    expect(screen.queryByTestId("ai-bg-free-image-notice")).toBeNull();
    expect(screen.getByRole("button", { name: /배경 생성/u }).hasAttribute("disabled")).toBe(true);
  });

  it("개인 이미지 키가 있으면 무료 안내 없이 모든 크기를 그대로 고를 수 있다", async () => {
    await publishServerStatus({ configured: true, images: FREE_IMAGES });
    renderPanel(true);

    expect(screen.queryByTestId("ai-bg-free-image-notice")).toBeNull();
    expect(screen.getByRole("button", { name: /세로형/u }).hasAttribute("disabled")).toBe(false);
  });
});
