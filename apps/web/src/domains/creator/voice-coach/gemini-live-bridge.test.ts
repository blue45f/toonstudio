// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioVoiceCoachPanel } from "./StudioVoiceCoachPanel";
import {
  GEMINI_LIVE_DEFAULT_MODEL,
  GEMINI_LIVE_DIRECTOR_TOOL_NAMES,
  GEMINI_LIVE_EPHEMERAL_WS_ENDPOINT,
  buildGeminiLiveSetupMessage,
  createGeminiLiveBridgeConfig,
  parseGeminiLiveServerEvent,
} from "./gemini-live-bridge";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
});

describe("gemini-live-bridge", () => {
  it("BidiGenerateContent setup JSON에 gemini-live-2.5-flash, 한국어 디렉터 지시문, 4종 도구 선언을 포함한다", () => {
    const setupMsg = buildGeminiLiveSetupMessage();
    expect(setupMsg.setup.model).toBe(GEMINI_LIVE_DEFAULT_MODEL);
    expect(setupMsg.setup.generationConfig.responseModalities).toEqual(["AUDIO"]);
    expect(setupMsg.setup.systemInstruction.parts[0].text).toContain("ToonStudio");
    expect(setupMsg.setup.systemInstruction.parts[0].text).toContain("핸즈프리");

    const declaredNames = setupMsg.setup.tools[0].functionDeclarations.map((fn) => fn.name);
    expect(declaredNames).toEqual([...GEMINI_LIVE_DIRECTOR_TOOL_NAMES]);
    expect(declaredNames).toEqual([
      "adjust_camera_angle",
      "tighten_dialogue",
      "toggle_9x16_safe_zone",
      "add_review_pin",
    ]);

    // 영문 모드에서는 한글이 0자여야 한다.
    const enSetupJson = JSON.stringify(buildGeminiLiveSetupMessage({ locale: "en", persona: "warm-mentor" }));
    expect(/[가-힣]/u.test(enSetupJson)).toBe(false);
  });

  it("서버 이벤트 파서가 setupComplete, serverContent.modelTurn, toolCall.functionCalls 및 손상 페이로드를 처리한다", () => {
    expect(parseGeminiLiveServerEvent(JSON.stringify({ setupComplete: {} }))).toEqual({ kind: "setup-complete" });

    const turnEvent = parseGeminiLiveServerEvent({
      serverContent: {
        turnComplete: true,
        modelTurn: {
          parts: [
            { text: "2번 컷을 로우 앵글로 낮춰 볼게요." },
            { inlineData: { mimeType: "audio/pcm;rate=24000", data: "AAAAAQID" } },
          ],
        },
      },
    });
    expect(turnEvent.kind).toBe("model-turn");
    if (turnEvent.kind === "model-turn") {
      expect(turnEvent.text).toContain("로우 앵글");
      expect(turnEvent.turnComplete).toBe(true);
      expect(turnEvent.audioChunks).toHaveLength(1);
      expect(turnEvent.audioChunks[0]?.estimatedBytes).toBe(6);
    }

    const toolEvent = parseGeminiLiveServerEvent(
      JSON.stringify({
        toolCall: {
          functionCalls: [
            { id: "fc-1", name: "adjust_camera_angle", args: { shotType: "low-angle", pitchDeg: -12 } },
            { id: "fc-2", name: "unknown_action", args: {} },
          ],
        },
      }),
    );
    expect(toolEvent.kind).toBe("tool-call");
    if (toolEvent.kind === "tool-call") {
      expect(toolEvent.calls).toHaveLength(2);
      expect(toolEvent.calls[0]?.isKnownDirectorTool).toBe(true);
      expect(toolEvent.calls[1]?.isKnownDirectorTool).toBe(false);
    }

    expect(parseGeminiLiveServerEvent("{broken-json")).toEqual({ kind: "invalid", errorCode: "invalid-json" });
    expect(parseGeminiLiveServerEvent(null)).toEqual({ kind: "invalid", errorCode: "invalid-payload" });
  });

  it("브리지 헬퍼가 영구 API 키(AIza...)를 거부하고 단기 토큰·로컬 프록시·CSP 상태를 정직하게 보고한다", () => {
    const proxy = createGeminiLiveBridgeConfig({ transport: "local-proxy" });
    expect(proxy.readyToConnect).toBe(true);
    expect(proxy.websocketUrl).toBe("ws://127.0.0.1:8787/gemini-live");
    expect(proxy.cspStatus.directWssAllowedInCurrentCsp).toBe(false);

    const rejected = createGeminiLiveBridgeConfig({
      transport: "ephemeral-token",
      ephemeralToken: "AIzaSyPermanentKeyShouldReject1234",
    });
    expect(rejected.readyToConnect).toBe(false);
    expect(rejected.permanentKeyRejected).toBe(true);
    expect(rejected.websocketUrl).toBeNull();

    const validEphemeral = createGeminiLiveBridgeConfig({
      transport: "ephemeral-token",
      ephemeralToken: "auth_tokens/short-lived-demo-token",
    });
    expect(validEphemeral.readyToConnect).toBe(true);
    expect(validEphemeral.websocketUrl).toContain(GEMINI_LIVE_EPHEMERAL_WS_ENDPOINT);
    expect(validEphemeral.websocketUrl).toContain("access_token=auth_tokens%2Fshort-lived-demo-token");
  });

  it("StudioVoiceCoachPanel의 Gemini Live 접이식 영역이 setup JSON을 표시하고 1클릭 복사를 지원한다", async () => {
    render(createElement(StudioVoiceCoachPanel));
    const disclosure = screen.getByTestId("vc-gemini-live-disclosure") as HTMLDetailsElement;
    disclosure.open = true;

    const preview = screen.getByTestId("vc-gemini-live-preview").textContent ?? "";
    expect(preview).toContain(GEMINI_LIVE_DEFAULT_MODEL);
    expect(preview).toContain("toggle_9x16_safe_zone");

    fireEvent.click(screen.getByTestId("vc-gemini-live-copy-btn"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    expect(String(copyTextMock.mock.calls[0]?.[0] ?? "")).toContain("add_review_pin");
  });
});
