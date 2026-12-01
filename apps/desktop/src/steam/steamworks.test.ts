import { describe, expect, it } from "vitest";

import { detectSteamRuntime, SteamworksClient } from "./steamworks.js";

describe("detectSteamRuntime", () => {
  it("SteamAppId가 없으면 Steam 밖으로 본다", () => {
    expect(detectSteamRuntime({})).toEqual({
      runningUnderSteam: false,
      appId: null,
    });
    expect(detectSteamRuntime({ SteamAppId: "  " })).toEqual({
      runningUnderSteam: false,
      appId: null,
    });
  });

  it("숫자 App ID가 있으면 Steam 실행으로 본다", () => {
    expect(detectSteamRuntime({ SteamAppId: "480" })).toEqual({
      runningUnderSteam: true,
      appId: "480",
    });
  });

  it("숫자가 아닌 App ID는 무시한다", () => {
    expect(detectSteamRuntime({ SteamAppId: "abc" })).toEqual({
      runningUnderSteam: false,
      appId: null,
    });
  });
});

describe("SteamworksClient", () => {
  it("미연동 상태에서는 항상 미연동 이유를 돌려준다", () => {
    const client = new SteamworksClient({
      runningUnderSteam: true,
      appId: "480",
    });
    const status = client.status();
    expect(status.integrated).toBe(false);
    expect(status.runningUnderSteam).toBe(true);
    expect(status.appId).toBe("480");
    expect(status.message).toContain("연동되지 않았습니다");
    expect(client.unlockAchievement("first-work").integrated).toBe(false);
  });
});
