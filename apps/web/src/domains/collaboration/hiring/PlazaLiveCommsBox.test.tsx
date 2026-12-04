// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";

import { PlazaLiveCommsBox } from "./PlazaLiveCommsBox";

describe("PlazaLiveCommsBox 한글 IME 입력 안전성", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("한글 조합 중(keyCode 229) Enter는 조기 전송하지 않고 조합 완료 후 Enter에서만 전송한다", async () => {
    vi.spyOn(studioEcosystemClient, "listPlazaMessages").mockResolvedValue({ items: [] });
    const postSpy = vi.spyOn(studioEcosystemClient, "postPlazaMessage").mockImplementation(async (payload) => ({
      id: "msg-1",
      partyId: payload.partyId ?? null,
      senderName: payload.senderName,
      roleLabel: payload.roleLabel ?? "선화·펜선",
      text: payload.text,
      createdAt: "2026-12-04T00:00:00.000Z",
    }));

    render(
      <PlazaLiveCommsBox
        activePartyId="party-gate-01"
        activePartyTitle="14화 긴급 선화 파티"
        activeRoleCode="lineart"
        activeRoleLabel="선화·펜선"
        handoffReviewPath={null}
      />,
    );

    const input = screen.getByLabelText("광장 실시간 메시지 입력") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "마감 시간 조율 가능해요" } });

    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(postSpy).not.toHaveBeenCalled();
    expect(input.value).toBe("마감 시간 조율 가능해요");

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    expect(input.value).toBe("");
  });
});
