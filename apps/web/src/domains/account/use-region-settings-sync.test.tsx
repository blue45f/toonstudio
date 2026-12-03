// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RegionSettings } from "@/shared/lib/region-settings";
import { useApp } from "@/shared/lib/store";

import { readLocalRegionSettings } from "./region-settings-client";
import { useRegionSettingsSync } from "./use-region-settings-sync";

const profiles = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
}));

vi.mock("@/platform/me-client", () => ({
  getMyProfile: profiles.read,
  updateMyProfile: profiles.write,
}));

const firstRegion: RegionSettings = {
  version: 1,
  country: "US",
  language: "en",
  currency: "USD",
  timezone: "America/New_York",
  updatedAt: "2025-01-01T00:00:00.000Z",
};
const nextAccountRegion: RegionSettings = {
  ...firstRegion,
  country: "FR",
  currency: "EUR",
  timezone: "Europe/Paris",
  updatedAt: "2099-01-01T00:00:00.000Z",
};

const setLang = vi.fn();

function renderSettings() {
  return renderHook(() => useRegionSettingsSync({
    lang: "en",
    setLang,
    userId: useApp((state) => state.userId),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  useApp.setState({ userId: "first-account" });
  profiles.read.mockImplementation(async () => ({
    regionSettings: useApp.getState().userId === "first-account" ? firstRegion : nextAccountRegion,
  }));
});

afterEach(() => {
  cleanup();
  useApp.setState({ userId: null });
});

describe("지역 설정의 저장 범위", () => {
  it.each(["success", "failure"] as const)("계정 전환 뒤 이전 저장 %s 응답은 현재 설정·기기 값을 바꾸지 않는다", async (outcome) => {
    const priorSave = Promise.withResolvers<{ regionSettings: RegionSettings }>();
    profiles.write.mockReturnValueOnce(priorSave.promise);
    const { result } = renderSettings();
    await waitFor(() => expect(result.current.regionStatus).toBe("saved"));

    act(() => result.current.changeRegionPreference("timezone", "Asia/Seoul"));
    expect(result.current.regionStatus).toBe("saving");

    act(() => useApp.setState({ userId: "second-account" }));
    await waitFor(() => expect(result.current.regionPreferences).toEqual(nextAccountRegion));
    expect(readLocalRegionSettings()).toEqual(nextAccountRegion);

    await act(async () => {
      if (outcome === "success") priorSave.resolve({ regionSettings: firstRegion });
      else priorSave.reject(new Error("previous account save failed"));
    });

    expect(result.current.regionPreferences).toEqual(nextAccountRegion);
    expect(result.current.regionStatus).toBe("saved");
    expect(result.current.regionMessage).toBeNull();
    expect(readLocalRegionSettings()).toEqual(nextAccountRegion);
    expect(profiles.write).toHaveBeenCalledOnce();
  });

  it("같은 계정에서는 실패한 선택을 기기에서 읽어 다시 저장할 수 있다", async () => {
    profiles.write
      .mockRejectedValueOnce(new Error("temporary save failure"))
      .mockImplementationOnce(async ({ regionSettings }: { regionSettings: RegionSettings }) => ({ regionSettings }));
    const { result } = renderSettings();
    await waitFor(() => expect(result.current.regionStatus).toBe("saved"));

    act(() => result.current.changeRegionPreference("timezone", "Asia/Seoul"));
    await waitFor(() => expect(result.current.regionStatus).toBe("error"));
    expect(readLocalRegionSettings()?.timezone).toBe("Asia/Seoul");

    act(() => result.current.retryRegionSync());
    await waitFor(() => expect(result.current.regionStatus).toBe("saved"));
    expect(result.current.regionPreferences.timezone).toBe("Asia/Seoul");
    expect(readLocalRegionSettings()?.timezone).toBe("Asia/Seoul");
    expect(profiles.write).toHaveBeenCalledTimes(2);
    expect(profiles.write).toHaveBeenLastCalledWith({
      regionSettings: expect.objectContaining({ timezone: "Asia/Seoul" }),
    });
  });
});
