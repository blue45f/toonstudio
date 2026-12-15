// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getStudioServerAiStatus } from "../workspace/server-ai-client";
import { StudioAiCharacterConsistencyPanel } from "./StudioAiCharacterConsistencyPanel";
import { StudioAiColorizeExtras } from "./StudioAiColorizeExtras";
import { StudioAiColorizePanel } from "./StudioAiColorizePanel";
import { addColorizeCandidate, createColorizeCandidateSession, type StudioAiColorizeCandidateSession } from "./studio-ai-colorize-candidates";
import { createContextNote } from "./studio-ai-context-note";

import { useI18n } from "@/shared/lib/i18n";

const FREE_IMAGES = {
  configured: true,
  provider: "cloudflare",
  model: "@cf/black-forest-labs/flux-1-schnell",
  width: 1024,
  height: 1024,
  userDailyLimit: 10,
  requiresAuth: true,
};
const FREE_REFERENCES = { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 };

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

afterEach(async () => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  await publishServerStatus({ configured: true });
  vi.unstubAllGlobals();
});

/** 같은 그림("line-art")에 후보 count장을 모은 세션. */
function filledSession(count: number): StudioAiColorizeCandidateSession {
  let session = createColorizeCandidateSession();
  for (let index = 0; index < count; index += 1) {
    const added = addColorizeCandidate(session, { id: `c${index}`, dataUrl: "data:image/png;base64,Yw==", prompt: "은발", createdAt: index });
    if (!added.ok) throw new Error(added.reason);
    session = added.session;
  }
  return session;
}

function renderColorize(configured = false, candidates: { session?: StudioAiColorizeCandidateSession; targetId?: string | null; reusable?: boolean } = {}) {
  const onColorize = vi.fn();
  const onCollectCandidate = vi.fn();
  render(
    <>
      <StudioAiColorizePanel configured={configured} prompt="은발, 남색 교복" onPromptChange={vi.fn()} busy={false} error={null} onColorize={onColorize} />
      <StudioAiColorizeExtras
        wiring={{
          candidateSession: candidates.session ?? createColorizeCandidateSession(),
          candidateTargetId: candidates.targetId ?? null,
          ...(candidates.reusable === undefined ? {} : { candidateSessionReusable: candidates.reusable }),
          onCollectCandidate,
          onSelectCandidate: vi.fn(),
          onApplyCandidate: vi.fn(),
          onClearCandidates: vi.fn(),
          contextNote: createContextNote("work-free-colorize", 0),
          onContextNoteChange: vi.fn(),
          referenceAttachments: [],
          referenceWarnings: [],
          onAddReferenceAttachment: () => null,
          onRemoveReferenceAttachment: vi.fn(),
        }}
        prompt="은발, 남색 교복"
        onPromptChange={vi.fn()}
        configured={configured}
        busy={false}
        selectedId="line-art"
        selectedSrc="data:image/png;base64,bGluZQ=="
      />
    </>,
  );
  return { onColorize, onCollectCandidate };
}

function renderCharacter(configured = false) {
  const onGenerate = vi.fn();
  render(
    <StudioAiCharacterConsistencyPanel
      configured={configured}
      hasReference
      referenceThumbnail="data:image/png;base64,cmVm"
      prompt="비 오는 옥상"
      onPromptChange={vi.fn()}
      busy={false}
      error={null}
      onGenerate={onGenerate}
      onRequestSelectReference={vi.fn()}
    />,
  );
  return onGenerate;
}

describe("AI 자동 채색 패널의 무료 참조 편집 경로", () => {
  it("개인 키가 없어도 무료 참조 편집이 준비돼 있으면 전송·장수 안내와 함께 채색과 후보 모으기를 연다", async () => {
    await publishServerStatus({ configured: true, images: { ...FREE_IMAGES, references: FREE_REFERENCES } });
    const { onColorize, onCollectCandidate } = renderColorize();

    const notice = screen.getByTestId("ai-colorize-free-notice").textContent ?? "";
    expect(notice).toContain("Cloudflare Workers AI");
    expect(notice).toContain("원래 선을 그 위에 다시 얹고");
    // 한국어 지시가 이미지보다 먼저 텍스트 AI로 번역되러 간다는 것도 알린다.
    expect(notice).toContain("텍스트 AI");
    expect(notice).toContain("10장");
    expect(screen.getByText(/후보 1장당 하루 무료 이미지 1장 사용/u)).toBeTruthy();
    const run = screen.getByRole("button", { name: "선택 이미지 채색" });
    expect(run.hasAttribute("disabled")).toBe(false);
    fireEvent.click(run);
    expect(onColorize).toHaveBeenCalledTimes(1);
    const collect = screen.getByRole("button", { name: "후보 모으기" });
    expect(collect.hasAttribute("disabled")).toBe(false);
    fireEvent.click(collect);
    expect(onCollectCandidate).toHaveBeenCalledTimes(1);
  });

  it("무료 이미지만 있고 참조 편집이 없으면 지금처럼 개인 키를 안내하고 닫아 둔다", async () => {
    await publishServerStatus({ configured: true, images: FREE_IMAGES });
    renderColorize();

    expect(screen.queryByTestId("ai-colorize-free-notice")).toBeNull();
    expect(screen.getByRole("button", { name: "선택 이미지 채색" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "후보 모으기" }).hasAttribute("disabled")).toBe(true);
  });

  it("개인 키가 있으면 무료 안내 없이 개인 키 경로를 쓴다", async () => {
    await publishServerStatus({ configured: true, images: { ...FREE_IMAGES, references: FREE_REFERENCES } });
    renderColorize(true);
    expect(screen.queryByTestId("ai-colorize-free-notice")).toBeNull();
    expect(screen.getByRole("button", { name: "선택 이미지 채색" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByText(/후보 1장당 채색 호출 1회 과금/u)).toBeTruthy();
  });

  it("같은 그림의 후보가 상한에 닿으면 무료 장수를 버리지 않게 후보 모으기를 막고, 다른 그림이면 연다", async () => {
    await publishServerStatus({ configured: true, images: { ...FREE_IMAGES, references: FREE_REFERENCES } });
    const session = filledSession(3);
    renderColorize(false, { session, targetId: "line-art" });
    expect(screen.getByRole("button", { name: "후보 모으기" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/다 찼어요/u)).toBeTruthy();
    cleanup();

    renderColorize(false, { session, targetId: "other-layer" });
    expect(screen.getByRole("button", { name: "후보 모으기" }).hasAttribute("disabled")).toBe(false);
    cleanup();

    // 같은 그림이라도 후보를 적용했거나 원고가 바뀌어 호스트가 새 세션을 열면(이어 쓰지 않으면) 막지 않는다.
    renderColorize(false, { session, targetId: "line-art", reusable: false });
    expect(screen.getByRole("button", { name: "후보 모으기" }).hasAttribute("disabled")).toBe(false);
    cleanup();
    renderColorize(false, { session, targetId: "line-art", reusable: true });
    expect(screen.getByRole("button", { name: "후보 모으기" }).hasAttribute("disabled")).toBe(true);
  });

  it("영어 화면에서는 서버의 한국어 약관 문구 대신 학습 정책을 영어로 알린다", async () => {
    useI18n.setState({ lang: "en" });
    await publishServerStatus({
      configured: true,
      images: { ...FREE_IMAGES, dataUsage: "unconfirmed", dataTermsLabel: "무료 할당 데이터 정책이 공식으로 확인되지 않았어요", references: FREE_REFERENCES },
    });
    renderColorize();
    const notice = screen.getByTestId("ai-colorize-free-notice").textContent ?? "";
    expect(notice).toContain("has not been officially confirmed");
    expect(notice).not.toMatch(/[가-힣]/u);
  });

  it("한국어 화면에서는 서버의 제공자별 약관 문구를 그대로 붙인다", async () => {
    await publishServerStatus({
      configured: true,
      images: { ...FREE_IMAGES, dataUsage: "unconfirmed", dataTermsLabel: "무료 할당 데이터 정책이 공식으로 확인되지 않았어요", references: FREE_REFERENCES },
    });
    renderColorize();
    expect(screen.getByTestId("ai-colorize-free-notice").textContent).toContain("무료 할당 데이터 정책이 공식으로 확인되지 않았어요");
  });
});

describe("AI 캐릭터 일관성 패널의 무료 참조 생성 경로", () => {
  it("개인 키가 없어도 무료 참조 편집이 준비돼 있으면 안내와 함께 생성을 연다", async () => {
    await publishServerStatus({ configured: true, images: { ...FREE_IMAGES, references: FREE_REFERENCES } });
    const onGenerate = renderCharacter();

    const notice = screen.getByTestId("ai-character-free-notice").textContent ?? "";
    expect(notice).toContain("기준 캐릭터 이미지가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송");
    expect(notice).toContain("텍스트 AI");
    expect(notice).toContain("1024×1024");
    const generate = screen.getByRole("button", { name: "같은 캐릭터로 생성" });
    expect(generate.hasAttribute("disabled")).toBe(false);
    fireEvent.click(generate);
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("무료 참조 편집이 없으면 생성을 닫아 둔다", async () => {
    await publishServerStatus({ configured: true });
    renderCharacter();
    expect(screen.queryByTestId("ai-character-free-notice")).toBeNull();
    expect(screen.getByRole("button", { name: "같은 캐릭터로 생성" }).hasAttribute("disabled")).toBe(true);
  });
});
