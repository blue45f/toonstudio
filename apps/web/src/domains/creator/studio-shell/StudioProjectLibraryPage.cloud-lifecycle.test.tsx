// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import type { PersonalCloudConnectionStatus } from "../save-first/personal-cloud-client";
import { StudioProjectLibraryPage } from "./StudioProjectLibraryPage";

const personalCloudClientMocks = vi.hoisted(() => ({
  listPersonalCloudConnections: vi.fn(),
  startPersonalCloudConnection: vi.fn(),
  getPersonalCloudAccessToken: vi.fn(),
  disconnectPersonalCloud: vi.fn(),
}));

vi.mock("../save-first/personal-cloud-client", () => ({
  PERSONAL_CLOUD_PROVIDER_IDS: ["google-drive", "dropbox", "onedrive"] as const,
  listPersonalCloudConnections: personalCloudClientMocks.listPersonalCloudConnections,
  startPersonalCloudConnection: personalCloudClientMocks.startPersonalCloudConnection,
  getPersonalCloudAccessToken: personalCloudClientMocks.getPersonalCloudAccessToken,
  disconnectPersonalCloud: personalCloudClientMocks.disconnectPersonalCloud,
}));

beforeEach(() => {
  window.localStorage.clear();
  personalCloudClientMocks.listPersonalCloudConnections.mockReset();
  personalCloudClientMocks.listPersonalCloudConnections.mockResolvedValue([]);
  personalCloudClientMocks.startPersonalCloudConnection.mockReset();
  personalCloudClientMocks.getPersonalCloudAccessToken.mockReset();
  personalCloudClientMocks.disconnectPersonalCloud.mockReset();
  personalCloudClientMocks.disconnectPersonalCloud.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("개인 클라우드 목록의 화면 종료 경계", () => {
  it("shows empty-state guidance and next actions across storage, exports, and publications views", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    for (const view of ["storage", "exports", "publications"] as const) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[`/studio?view=${view}`]}>
          <StudioProjectLibraryPage />
        </MemoryRouter>,
      );

      // 보조 화면의 실제 지연 청크를 준비한 뒤 빈 상태의 다음 행동을 검증한다.
      await act(async () => {
        await vi.dynamicImportSettled();
      });

      expect((await screen.findAllByRole("link", { name: /새 작품 만들기|Create new work/u })).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: /파일 가져오기|\.toonstudio 파일 열기|Import files|Open \.toonstudio file/u }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: /내 작업으로 이동|Go to My work/u }).length).toBeGreaterThan(0);
      unmount();
    }
    expect(personalCloudClientMocks.listPersonalCloudConnections).toHaveBeenCalledTimes(3);
    const leakedPersonalCloudFetch = fetchSpy.mock.calls.some(([input]) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
      return url.includes("/personal-cloud");
    });
    expect(leakedPersonalCloudFetch).toBe(false);
  });

  it("ignores delayed personal cloud status settlement after storage view unmounts and window tears down", async () => {
    const scheduleMacrotask = globalThis.setTimeout;
    for (const outcome of ["resolve", "reject"] as const) {
      let resolveConnections!: (value: readonly PersonalCloudConnectionStatus[]) => void;
      let rejectConnections!: (reason?: unknown) => void;
      const delayed = new Promise<readonly PersonalCloudConnectionStatus[]>((resolve, reject) => {
        resolveConnections = resolve;
        rejectConnections = reject;
      });
      personalCloudClientMocks.listPersonalCloudConnections.mockReturnValueOnce(delayed);

      const { unmount } = render(
        <MemoryRouter initialEntries={["/studio?view=storage"]}>
          <StudioProjectLibraryPage />
        </MemoryRouter>,
      );

      expect(await screen.findByRole("heading", { level: 1, name: /저장·백업|Save and backup/u })).toBeTruthy();
      await act(async () => {
        unmount();
        await vi.dynamicImportSettled();
      });
      // React의 기존 작업을 끝낸 뒤 문서 종료를 모사한다. 이후 정산되는 저장 응답만 검증한다.
      await new Promise<void>(resolve => setImmediate(resolve));

      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason);
      };
      const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
      process.on("unhandledRejection", onUnhandledRejection);
      try {
        Reflect.deleteProperty(globalThis, "window");
        if (outcome === "resolve") {
          resolveConnections([]);
        } else {
          rejectConnections(new Error("late storage status failure"));
        }
        await delayed.catch(() => undefined);
        for (let turn = 0; turn < 3; turn += 1) {
          await Promise.resolve();
          await new Promise<void>((resolve) => {
            scheduleMacrotask(resolve, 0);
          });
        }
      } finally {
        if (windowDescriptor) {
          Object.defineProperty(globalThis, "window", windowDescriptor);
        }
        process.off("unhandledRejection", onUnhandledRejection);
      }
      expect(unhandledRejections).toEqual([]);
    }
  });

});
