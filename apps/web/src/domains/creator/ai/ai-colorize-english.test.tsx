// @vitest-environment jsdom

/** 영어 화면의 AI·기기 채색, 확대, 애니풍 변환에 한국어가 남지 않고, 고른 힌트가 영어 지시로 들어가는지 지킨다. */

import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioOnnxUpscalePanel } from "../StudioOnnxUpscalePanel";

import { buildColorizeLayerGuarantee } from "./colorize-layer-guarantee";
import { buildGenerationSafetyNotice } from "./generation-safety";
import { StudioAiColorizeExtras } from "./StudioAiColorizeExtras";
import { StudioAiColorizePanel } from "./StudioAiColorizePanel";
import { StudioAiConnectionBadge, StudioAiConnectionNotice } from "./StudioAiConnectionBadge";
import { StudioColorizeLayerGuaranteeStrip, StudioGenerationSafetyNoticePanel } from "./StudioGenerationWiringPanels";
import { StudioOnnxAnimeStylePanel } from "./StudioOnnxAnimeStylePanel";
import { StudioOnnxColorizePanel } from "./StudioOnnxColorizePanel";
import { addColorizeCandidate, createColorizeCandidateSession } from "./studio-ai-colorize-candidates";
import { initialColorizePrompt } from "./studio-ai-assist-ux";
import { STUDIO_AI_CONNECTION_STATUS_META, type StudioAiConnectionStatusKind } from "./studio-ai-connection-status";
import { createContextNote, mergeContextNote } from "./studio-ai-context-note";
import { composeColorizeContextPrompt } from "./studio-ai-context-prompt";

import type { StudioAiColorizeWiring } from "./studio-ai-colorize-wiring";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";

vi.mock("../wasm64/onnx-colorize", () => ({ colorizeLineArtOnDeviceWithLayers: () => Promise.reject(new Error("캔버스를 만들 수 없어요.")) }));
vi.mock("../wasm64/onnx-anime-style", () => ({ convertToAnimeStyleOnDevice: () => Promise.reject(new Error("모델을 불러오지 못했어요.")) }));

const SOURCE = "data:image/png;base64,bGluZQ==";
const NOTE = mergeContextNote(createContextNote("work", 0), { characterRules: ["red hair"], palette: ["pastel"], backgroundRules: ["simple"], prohibitions: ["no hats"] }, 1);

function ColorizeDesk({ wiring = {}, configured = false, initialPrompt = "" }: { wiring?: Partial<StudioAiColorizeWiring>; configured?: boolean; initialPrompt?: string }) {
  const [prompt, setPrompt] = useState(initialPrompt);
  return <>
    <output data-testid="prompt">{prompt}</output>
    <StudioAiColorizePanel configured={configured} prompt={prompt} onPromptChange={setPrompt} busy={false} error={null} onColorize={vi.fn()} />
    <StudioAiColorizeExtras
      wiring={{
        candidateSession: createColorizeCandidateSession(), candidateTargetId: null, onCollectCandidate: vi.fn(), onSelectCandidate: vi.fn(), onApplyCandidate: vi.fn(), onClearCandidates: vi.fn(),
        contextNote: NOTE, onContextNoteChange: vi.fn(), referenceAttachments: [], referenceWarnings: [], onAddReferenceAttachment: () => null, onRemoveReferenceAttachment: vi.fn(), ...wiring,
      }}
      prompt={prompt} onPromptChange={setPrompt} configured={configured} busy={false} selectedId="line-art" selectedSrc={SOURCE}
    />
  </>;
}
const prompt = () => screen.getByTestId("prompt").textContent ?? "";
const press = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]!);

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  showStudioIn("ko");
});

describe("영어 화면의 AI 채색", () => {
  it("고른 예시·색 힌트·팔레트가 영어 지시로 들어간다", () => {
    const { container } = render(<ColorizeDesk />);
    press("Pastel cel");
    press("Blonde");
    press("Night");
    expect(prompt()).toBe("pastel webtoon cel coloring, soft shadows, clean highlights, keep the line art, blonde hair, night palette, dark background with soft accent colors");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("처음 적혀 있는 지시도 화면 언어라서 힌트를 고르면 한 언어로 이어진다", () => {
    const { container } = render(<ColorizeDesk initialPrompt={initialColorizePrompt()} />);
    press("Black");
    expect(prompt()).toBe("pastel webtoon cel coloring, soft shadows and highlights, black hair");
    expect(hangulOnScreen(container)).toEqual([]);
    showStudioIn("ko");
    expect(initialColorizePrompt()).toBe("파스텔톤 웹툰 셀 채색, 부드러운 그림자와 하이라이트");
    expect(readFileSync("apps/web/src/domains/creator/cuttoon-editor/slices/useAssetGenerationSlice.ts", "utf8")).toContain("useState(initialColorizePrompt)");
  });

  it("작품 규칙은 영어 제목으로 붙고, 실행할 때 같은 규칙이 한 번 더 붙지 않는다", () => {
    render(<ColorizeDesk configured />);
    press("Watercolor");
    press("Add the notes to the prompt");
    expect(prompt()).toContain("Character rules: red hair, Palette: pastel, Background rules: simple, Avoid: no hats");
    expect(composeColorizeContextPrompt({ basePrompt: prompt(), note: NOTE })).toBe(prompt());
  });

  it("화면 언어를 바꿔도 이미 넣은 힌트·팔레트·작품 규칙이 다른 언어로 또 들어가지 않는다", () => {
    showStudioIn("ko");
    render(<ColorizeDesk configured />);
    press("수채");
    press("금발");
    press("야간");
    press("맥락을 채색 지시에 적용");
    const korean = prompt();
    showStudioIn("en");
    press("Blonde");
    press("Night");
    press("Add the notes to the prompt");
    expect(prompt()).toBe(korean);
    expect(composeColorizeContextPrompt({ basePrompt: korean, note: NOTE })).toBe(korean);
  });

  it("후보·참조 오류·부분 채색 요청의 결과까지 영어로 알린다", async () => {
    const added = addColorizeCandidate(createColorizeCandidateSession(), { id: "one", dataUrl: SOURCE, prompt: "", createdAt: 1 });
    if (!added.ok) throw new Error(added.reason);
    const { container } = render(<ColorizeDesk configured wiring={{
      candidateSession: added.session, candidateTargetId: "line-art",
      referenceAttachments: [{ id: "face", kind: "image", label: "Hero", ref: SOURCE }] as never,
      referenceWarnings: ["첨부 상한(6장)을 넘어 나머지는 제외했다", "이미지가 아닌 첨부(face)를 제외했다"],
      onAddReferenceAttachment: () => "참조 이름을 입력해 주세요.",
    }} />);
    fireEvent.change(screen.getByLabelText("Reference type"), { target: { value: "text" } });
    press("Add");
    expect(screen.getByText("Name the reference first.")).toBeTruthy();
    press("Watercolor");
    press("Save this prompt");
    press("Prepare the request");
    expect(screen.getByText(/Request ready: area x 0\.10/u)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Width"), { target: { value: "0" } });
    press("Prepare the request");
    expect(screen.getByText("The request couldn't be made: the area is empty.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Saved the prompt.")).toBeTruthy());
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("지시 점검의 까닭과 바꿀 방향, 연결 상태, 다시 할 방법을 영어로 보인다", () => {
    const flagged = ["a deepfake of a politician", "nude teen", "how to self-harm", "19금", "gore", "유명 작가 그림체 그대로", "010-1234-5678"];
    const { container } = render(<>
      {flagged.map((text) => <StudioGenerationSafetyNoticePanel key={text} notice={buildGenerationSafetyNotice({ phase: "during", privacy: "cloud-provider", prompt: text })} />)}
      <StudioGenerationSafetyNoticePanel notice={buildGenerationSafetyNotice({ phase: "after", privacy: "local" })} />
      <StudioColorizeLayerGuaranteeStrip guarantee={buildColorizeLayerGuarantee({ source: "on-device-split", separatedKinds: ["line", "shading", "flat-color"] })} />
      {(Object.keys(STUDIO_AI_CONNECTION_STATUS_META) as StudioAiConnectionStatusKind[]).map((kind) => <div key={kind}><StudioAiConnectionBadge kind={kind} /><StudioAiConnectionNotice kind={kind} /></div>)}
      {(["login_required", "free_exhausted", "not_configured", "network_error"] as const).map((code) => <AiRecoveryNotice key={code} code={code} message="Details" onRetry={vi.fn()} />)}
    </>);
    expect(container.querySelectorAll("[data-testid=studio-generation-safety-notice] ul:nth-of-type(2) li")).toHaveLength(flagged.length);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("기기 채색·애니풍·확대는 실패한 까닭도 영어로 알린다", async () => {
    const { container } = render(<>
      <StudioOnnxColorizePanel src={SOURCE} cloudConfigured={false} onResult={vi.fn()} />
      <StudioOnnxAnimeStylePanel src={SOURCE} cloudConfigured={false} onResult={vi.fn()} />
      <StudioOnnxUpscalePanel src={SOURCE} onResult={vi.fn()} />
    </>);
    press("Color on this device");
    press("Convert on this device");
    await waitFor(() => expect(screen.getAllByRole("alert").map(({ textContent }) => textContent?.slice(0, 32))).toEqual(["Couldn't color it on this device", "Couldn't convert it on this devi"]), { timeout: 10_000 });
    press("Nanopixel");
    press("Chibi stickers");
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
