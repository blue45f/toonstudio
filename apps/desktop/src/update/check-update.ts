/**
 * 데스크톱 자동 업데이트 판정.
 *
 * electron-updater generic provider가 읽는 피드(latest.yml / latest-mac.yml)
 * 형태를 검증하고, 현재 버전보다 새 버전이 있는지 가린다. Electron 런타임에
 * 의존하지 않는 순수 함수만 두어 단위 테스트로 검증한다.
 */

export interface DesktopUpdateFile {
  url: string;
  sha512: string;
  size: number;
}

export interface DesktopUpdateFeed {
  version: string;
  files: DesktopUpdateFile[];
  releaseDate?: string;
  notesUrl?: string;
}

export type DesktopPlatform = "win32" | "darwin";

export interface DesktopUpdateDecision {
  /** 새 버전을 설치할 수 있으면 true. */
  available: boolean;
  /** 설치할 버전. 없으면 null. */
  version: string | null;
  /** 이 플랫폼에서 받을 파일. 없으면 null. */
  file: DesktopUpdateFile | null;
  /** 판정 이유(한국어). */
  reason: string;
}

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u;

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

/** "0.1.0", "1.2.3-beta.1" 같은 시맨틱 버전을 파싱한다. */
export function parseSemver(value: string): ParsedSemver {
  const match = SEMVER_PATTERN.exec(value.trim());
  if (!match) {
    throw new TypeError(`버전 형식이 올바르지 않습니다: ${value}`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

function comparePrerelease(left: string[], right: string[]): number {
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = left[index];
    const rightPart = right[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;
    const leftNumber = Number(leftPart);
    const rightNumber = Number(rightPart);
    const leftIsNumeric = /^\d+$/u.test(leftPart);
    const rightIsNumeric = /^\d+$/u.test(rightPart);
    if (leftIsNumeric && rightIsNumeric) {
      return leftNumber < rightNumber ? -1 : 1;
    }
    if (leftIsNumeric) return -1;
    if (rightIsNumeric) return 1;
    return leftPart < rightPart ? -1 : 1;
  }
  return 0;
}

/**
 * 두 시맨틱 버전을 비교한다. -1이면 left가 작고, 0이면 같고, 1이면 left가 크다.
 * prerelease가 없는 정식 버전은 같은 숫자의 prerelease보다 크다.
 */
export function compareSemver(left: string, right: string): number {
  const leftParsed = parseSemver(left);
  const rightParsed = parseSemver(right);
  for (const key of ["major", "minor", "patch"] as const) {
    if (leftParsed[key] !== rightParsed[key]) {
      return leftParsed[key] < rightParsed[key] ? -1 : 1;
    }
  }
  if (leftParsed.prerelease.length === 0 && rightParsed.prerelease.length === 0) {
    return 0;
  }
  if (leftParsed.prerelease.length === 0) return 1;
  if (rightParsed.prerelease.length === 0) return -1;
  return comparePrerelease(leftParsed.prerelease, rightParsed.prerelease);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseUpdateFile(value: unknown, index: number): DesktopUpdateFile {
  if (!isRecord(value)) {
    throw new TypeError(`업데이트 피드 files[${index}]가 객체가 아닙니다`);
  }
  if (typeof value.url !== "string" || value.url.trim() === "") {
    throw new TypeError(`업데이트 피드 files[${index}].url이 비어 있습니다`);
  }
  if (typeof value.sha512 !== "string" || value.sha512.trim() === "") {
    throw new TypeError(`업데이트 피드 files[${index}].sha512가 비어 있습니다`);
  }
  if (
    typeof value.size !== "number" ||
    !Number.isSafeInteger(value.size) ||
    value.size < 0
  ) {
    throw new TypeError(`업데이트 피드 files[${index}].size가 올바르지 않습니다`);
  }
  return { url: value.url, sha512: value.sha512, size: value.size };
}

/**
 * electron-updater generic provider 피드를 검증한다.
 * latest.yml 형태(version, files, releaseDate, path/sha512)도 받는다.
 */
export function parseUpdateFeed(value: unknown): DesktopUpdateFeed {
  if (!isRecord(value)) {
    throw new TypeError("업데이트 피드가 객체가 아닙니다");
  }
  if (typeof value.version !== "string") {
    throw new TypeError("업데이트 피드 version이 문자열이 아닙니다");
  }
  parseSemver(value.version);
  if (!Array.isArray(value.files) || value.files.length === 0) {
    throw new TypeError("업데이트 피드 files가 비어 있습니다");
  }
  const files = value.files.map((file, index) => parseUpdateFile(file, index));
  const feed: DesktopUpdateFeed = { version: value.version, files };
  if (value.releaseDate !== undefined) {
    if (
      typeof value.releaseDate !== "string" ||
      Number.isNaN(Date.parse(value.releaseDate))
    ) {
      throw new TypeError("업데이트 피드 releaseDate가 날짜가 아닙니다");
    }
    feed.releaseDate = value.releaseDate;
  }
  if (value.notesUrl !== undefined) {
    if (
      typeof value.notesUrl !== "string" ||
      !value.notesUrl.startsWith("https://")
    ) {
      throw new TypeError("업데이트 피드 notesUrl은 https만 허용합니다");
    }
    feed.notesUrl = value.notesUrl;
  }
  return feed;
}

function platformFileExtension(platform: DesktopPlatform): string {
  return platform === "win32" ? ".exe" : ".zip";
}

/**
 * 현재 버전과 피드를 비교해 이 플랫폼에서 설치할 업데이트가 있는지 가린다.
 * Windows는 .exe(NSIS), macOS는 .zip(electron-updater가 설치하는 형태) 파일을 쓴다.
 */
export function selectDesktopUpdate(
  currentVersion: string,
  feed: DesktopUpdateFeed,
  platform: DesktopPlatform,
): DesktopUpdateDecision {
  const extension = platformFileExtension(platform);
  const file =
    feed.files.find((candidate) =>
      candidate.url.toLowerCase().endsWith(extension),
    ) ?? null;
  if (!file) {
    return {
      available: false,
      version: null,
      file: null,
      reason: `이 플랫폼(${platform})용 업데이트 파일이 피드에 없습니다`,
    };
  }
  const comparison = compareSemver(feed.version, currentVersion);
  if (comparison <= 0) {
    return {
      available: false,
      version: null,
      file: null,
      reason: `이미 최신 버전입니다 (설치 ${currentVersion}, 피드 ${feed.version})`,
    };
  }
  return {
    available: true,
    version: feed.version,
    file,
    reason: `${currentVersion}에서 ${feed.version}로 업데이트할 수 있습니다`,
  };
}
