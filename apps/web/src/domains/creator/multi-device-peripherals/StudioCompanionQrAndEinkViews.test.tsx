// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { QR_REMOTE_CHANNEL_NAME } from "../companion/companion-hash-route";
import { StudioCompanionQrPaletteView } from "./StudioCompanionQrAndEinkViews";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("StudioCompanionQrPaletteView BroadcastChannel 이중 전송 및 ACK 상태", () => {
  it("세션 채널과 공용 채널 모두에 source=qr-mobile-remote를 브로드캐스트하고 ACK 전·후 상태를 정확히 표시한다", () => {
    const sentByChannel: { name: string; payload: unknown }[] = [];
    const instances: FakeChannel[] = [];

    class FakeChannel {
      readonly name: string;
      private readonly listeners = new Set<(event: MessageEvent<unknown>) => void>();

      constructor(name: string) {
        this.name = name;
        instances.push(this);
      }

      addEventListener(_type: string, fn: (event: MessageEvent<unknown>) => void): void {
        this.listeners.add(fn);
      }

      removeEventListener(_type: string, fn: (event: MessageEvent<unknown>) => void): void {
        this.listeners.delete(fn);
      }

      postMessage(payload: unknown): void {
        sentByChannel.push({ name: this.name, payload });
      }

      emit(payload: unknown): void {
        for (const listener of this.listeners) {
          listener({ data: payload } as MessageEvent<unknown>);
        }
      }

      close(): void {
        this.listeners.clear();
      }
    }

    vi.stubGlobal("BroadcastChannel", FakeChannel);

    render(<StudioCompanionQrPaletteView sessionId="qr-test" />);

    expect(instances.map((item) => item.name)).toEqual([
      `${QR_REMOTE_CHANNEL_NAME}:qr-test`,
      QR_REMOTE_CHANNEL_NAME,
    ]);

    fireEvent.click(screen.getByRole("button", { name: "먹색 선화" }));

    const swatchMessages = sentByChannel.filter(
      (entry) => (entry.payload as { kind?: string }).kind === "palette-swatch",
    );
    expect(swatchMessages).toHaveLength(2);
    expect(swatchMessages.map((entry) => entry.name)).toEqual([
      `${QR_REMOTE_CHANNEL_NAME}:qr-test`,
      QR_REMOTE_CHANNEL_NAME,
    ]);
    for (const entry of swatchMessages) {
      expect(entry.payload).toMatchObject({
        kind: "palette-swatch",
        source: "qr-mobile-remote",
        sessionId: "qr-test",
        labelKo: "먹색 선화",
      });
    }
    expect(screen.getByRole("status").textContent).toContain(
      "로컬 적용됨 · 같은 브라우저의 스튜디오 탭으로 전달 시도됨",
    );

    act(() => {
      instances[1]!.emit({ kind: "qr-remote-ack", sessionId: "qr-test", seq: 1, source: "companion-bridge" });
    });

    expect(screen.getByRole("status").textContent).toContain("스튜디오 탭과 실시간 연동됨");

    fireEvent.click(screen.getByRole("button", { name: "시계 +30°" }));
    const lightMessages = sentByChannel.filter(
      (entry) => (entry.payload as { kind?: string }).kind === "light-angle",
    );
    expect(lightMessages).toHaveLength(2);
    for (const entry of lightMessages) {
      expect(entry.payload).toMatchObject({
        kind: "light-angle",
        source: "qr-mobile-remote",
        sessionId: "qr-test",
        azimuthDeg: 60,
      });
    }
    expect(screen.getByRole("status").textContent).toContain("스튜디오 탭과 실시간 연동됨");
  });
});
