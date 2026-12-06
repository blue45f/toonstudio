// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { StudioLiveDirectPort } from "../studio-live-direct-port";
import { StudioP2pVirtualStudio } from "./StudioP2pVirtualStudio";

afterEach(cleanup);

function createPort(): StudioLiveDirectPort {
  return {
    getPeers: () => [],
    send: () => false,
    subscribe: () => () => undefined,
  };
}

describe("StudioP2pVirtualStudio", () => {
  it("routes the lobby zone quick-open action to the real /home route instead of a dead path", () => {
    render(
      <StudioP2pVirtualStudio
        self={{ sessionId: "self-1", role: "editor", displayName: "작가" }}
        port={createPort()}
        proximityMedia={true}
        onProximityMediaChange={() => {}}
        onNearbyChange={() => {}}
      />,
    );

    const openLink = screen.getByRole("link", { name: /작업 화면 열기/u });
    expect(openLink.getAttribute("href")).toBe("/home");
  });
});
