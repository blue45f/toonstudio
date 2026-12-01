import { describe, expect, it } from "vitest";

import {
  compareSemver,
  parseSemver,
  parseUpdateFeed,
  selectDesktopUpdate,
  type DesktopUpdateFeed,
} from "./check-update.js";

function feed(overrides: Partial<DesktopUpdateFeed> = {}): DesktopUpdateFeed {
  return {
    version: "0.2.0",
    files: [
      {
        url: "ToonStudio-0.2.0-setup-x64.exe",
        sha512: "aGVsbG8td29ybGQtaGFzaA==",
        size: 123456,
      },
      {
        url: "ToonStudio-0.2.0-mac.zip",
        sha512: "bWFjLWhhc2gtdmFsdWU=",
        size: 234567,
      },
    ],
    releaseDate: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("compareSemver", () => {
  it("숫자 순서로 비교한다", () => {
    expect(compareSemver("0.1.0", "0.2.0")).toBe(-1);
    expect(compareSemver("0.2.0", "0.1.0")).toBe(1);
    expect(compareSemver("0.1.0", "0.1.0")).toBe(0);
    expect(compareSemver("1.0.0", "0.9.9")).toBe(1);
    expect(compareSemver("0.1.10", "0.1.9")).toBe(1);
  });

  it("정식 버전이 prerelease보다 크다", () => {
    expect(compareSemver("0.2.0", "0.2.0-beta.1")).toBe(1);
    expect(compareSemver("0.2.0-beta.1", "0.2.0-beta.2")).toBe(-1);
    expect(compareSemver("0.2.0-beta.2", "0.2.0-beta.10")).toBe(-1);
  });

  it("잘못된 버전은 거부한다", () => {
    expect(() => parseSemver("0.1")).toThrowError(/버전 형식/);
    expect(() => parseSemver("v0.1.0")).toThrowError(/버전 형식/);
    expect(() => compareSemver("0.1.0", "최신")).toThrowError(/버전 형식/);
  });
});

describe("parseUpdateFeed", () => {
  it("electron-updater 피드 형태를 그대로 받는다", () => {
    expect(parseUpdateFeed(feed())).toEqual(feed());
  });

  it("필수 값이 없거나 잘못되면 거부한다", () => {
    expect(() => parseUpdateFeed(null)).toThrowError(/객체가 아닙니다/);
    expect(() => parseUpdateFeed({ files: [] })).toThrowError(/version/);
    expect(() => parseUpdateFeed(feed({ version: "0.2" }))).toThrowError(
      /버전 형식/,
    );
    expect(() => parseUpdateFeed(feed({ files: [] }))).toThrowError(/files/);
    expect(() =>
      parseUpdateFeed(
        feed({
          files: [{ url: "x.exe", sha512: "", size: 1 }],
        }),
      ),
    ).toThrowError(/sha512/);
    expect(() =>
      parseUpdateFeed(
        feed({
          files: [{ url: "x.exe", sha512: "aGVsbG8=", size: -1 }],
        }),
      ),
    ).toThrowError(/size/);
    expect(() => parseUpdateFeed(feed({ releaseDate: "어제" }))).toThrowError(
      /releaseDate/,
    );
    expect(() =>
      parseUpdateFeed(feed({ notesUrl: "http://example.com/notes" })),
    ).toThrowError(/notesUrl/);
  });
});

describe("selectDesktopUpdate", () => {
  it("새 버전이 있으면 플랫폼에 맞는 파일을 고른다", () => {
    const windows = selectDesktopUpdate("0.1.0", feed(), "win32");
    expect(windows.available).toBe(true);
    expect(windows.version).toBe("0.2.0");
    expect(windows.file?.url).toContain(".exe");

    const mac = selectDesktopUpdate("0.1.0", feed(), "darwin");
    expect(mac.available).toBe(true);
    expect(mac.file?.url).toContain(".zip");
  });

  it("같은 버전이나 더 오래된 피드는 업데이트가 아니다", () => {
    expect(selectDesktopUpdate("0.2.0", feed(), "win32").available).toBe(
      false,
    );
    expect(selectDesktopUpdate("0.3.0", feed(), "win32").available).toBe(
      false,
    );
  });

  it("플랫폼 파일이 없으면 업데이트할 수 없다고 한다", () => {
    const windowsOnly = feed({
      files: [
        {
          url: "ToonStudio-0.2.0-setup-x64.exe",
          sha512: "aGVsbG8td29ybGQtaGFzaA==",
          size: 123456,
        },
      ],
    });
    const decision = selectDesktopUpdate("0.1.0", windowsOnly, "darwin");
    expect(decision.available).toBe(false);
    expect(decision.file).toBeNull();
    expect(decision.reason).toContain("darwin");
  });

  it("blockmap 파일은 설치 파일로 고르지 않는다", () => {
    const withBlockmap = feed({
      files: [
        {
          url: "ToonStudio-0.2.0-setup-x64.exe.blockmap",
          sha512: "YmxvY2ttYXAtaGFzaA==",
          size: 100,
        },
        {
          url: "ToonStudio-0.2.0-setup-x64.exe",
          sha512: "aGVsbG8td29ybGQtaGFzaA==",
          size: 123456,
        },
      ],
    });
    const decision = selectDesktopUpdate("0.1.0", withBlockmap, "win32");
    expect(decision.file?.url).toBe("ToonStudio-0.2.0-setup-x64.exe");
  });
});
