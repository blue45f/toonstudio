/**
 * 셸 크롬 정책 — 전역 헤더·푸터를 숨기는 "몰입 예외"의 단일 기준.
 *
 * 규칙 (표준 S-1):
 * - 전역 헤더·푸터는 아래 몰입 예외에서만 숨긴다. 예외는 이 파일의 명시 목록이 전부다.
 * - 몰입 예외는 "가상스튜디오", "에디터 집중 모드", "웹툰 뷰어"뿐이다. 에디터 워크스페이스는
 *   App.tsx의 `isImmersiveMobileRoute` 게이트가, 관리자 자체 셸은 `isAdminPath` 게이트가 맡고,
 *   이 모듈은 AppShell이 소유하는 가상 경험·작업 프레임·보호 캠퍼스·뷰어 판정을 맡는다.
 * - 뷰어는 자체 상·하단 바에 작품 상세로 나가는 닫기와 회차 목록 동선을 항상 들고 있어
 *   표준 S-5(몰입 예외의 홈 탈출 보장)를 뷰어 안에서 만족한다.
 * - 새 예외를 추가할 때는 이 목록만 고치고 표준 문서 표를 함께 갱신한다.
 */

import { campusProtectedSearch } from "@/shared/lib/spatial-campus/campus-protected-search";

/** 팀 영역 — `/team`과 그 하위 전체가 자체 셸을 소유한다. */
export function isImmersiveTeamPath(normalizedPath: string): boolean {
  return normalizedPath === "/team" || normalizedPath.startsWith("/team/");
}

/**
 * 가상 홈 묶음 — 전역 크롬 없이 자체 셸(작업 내비·HUD·로비)이 화면을 소유하는 경로.
 * 정확 일치만 인정한다. 하위 경로를 몰입으로 착각해 헤더가 사라지는 사고를 막기 위해서다.
 */
export const IMMERSIVE_VIRTUAL_HOME_PATHS: readonly string[] = [
  "/home",
  "/hub",
  "/studio",
  "/studio/space",
  "/onboarding/character",
];

/** 프로젝트 가상공간 — `/studio/p/:projectId/space`. */
export const VIRTUAL_PROJECT_SPACE_PATTERN = /^\/studio\/p\/[^/]+\/space\/?$/u;

/** 웹툰 뷰어 — `/title/:slug/read/:episode`. 읽기 화면이 자체 상·하단 바를 소유한다. */
export const READER_PATTERN = /^\/title\/[^/]+\/read\/\d+\/?$/u;

/** 스마트워치 컴패니언 — `<= 280px` 실기기 워치 화면에서는 전역 헤더·하단 탭·푸터를 숨긴다. */
export const WATCH_COMPANION_PATH = "/watch";

export function isWatchCompanionPath(normalizedPath: string): boolean {
  return normalizedPath === WATCH_COMPANION_PATH;
}

/** 보호 화면이지만 돌아갈 길이 필요해 사이트 머리·아래 메뉴·꼬리를 그리는 라우트. */
const PROTECTED_ROUTES_WITH_SITE_CHROME: ReadonlySet<string> = new Set(["market-cart", "market-orders"]);

/**
 * 보호 화면이 전역 크롬까지 지우는지 — 팔레트·공간·전역 오버레이 차단과는 별개다.
 * 주소에 민감한 값(토큰·초대 코드 등)이 실리면 위 라우트도 크롬을 지운다.
 */
export function protectedCampusOmitsChrome(routeId: string, search: string): boolean {
  return !PROTECTED_ROUTES_WITH_SITE_CHROME.has(routeId) || campusProtectedSearch(search);
}

export interface ShellChromeDecision {
  readonly immersiveTeamExperience: boolean;
  readonly immersiveVirtualHome: boolean;
  readonly immersiveVirtualProject: boolean;
  /** 웹툰 뷰어 — 자체 리더 크롬이 전역 헤더·푸터를 대신한다. */
  readonly immersiveReader: boolean;
  /** 스마트워치 실기기(`<= 280px`)에서 `/watch`를 전역 크롬과 분리해 OLED 화면만 표시한다. */
  readonly immersiveWatch: boolean;
  readonly immersiveVirtualExperience: boolean;
}

export interface ShellChromeInput {
  /** 원본 경로 — 프로젝트 가상공간 정규식은 정규화 전 경로에 적용한다(기존 동작과 동일). */
  readonly pathname: string;
  /** 끝 슬래시를 제거한 경로 (`/` 단독이면 `/`). */
  readonly normalizedPath: string;
  /** `workspaceTaskRoute(pathname, search) != null` — 작업 프레임이 자체 상단바를 소유한다. */
  readonly hasTaskRoute: boolean;
  /** 전역 크롬을 지우는 보호 표면인지(`protectedCampusOmitsChrome`). 팔레트·오버레이 차단은 AppShell이 따로 본다. */
  readonly protectedCampus: boolean;
  /** `<= 280px` 스마트워치 뷰포트 여부. */
  readonly compactWatchViewport?: boolean;
}

/** AppShell의 몰입 판정을 한곳에서 계산한다. 순수 함수 — 입력이 같으면 판정도 같다. */
export function resolveShellChrome(input: ShellChromeInput): ShellChromeDecision {
  const immersiveTeamExperience = isImmersiveTeamPath(input.normalizedPath);
  const immersiveVirtualHome =
    immersiveTeamExperience || IMMERSIVE_VIRTUAL_HOME_PATHS.includes(input.normalizedPath);
  const immersiveVirtualProject = VIRTUAL_PROJECT_SPACE_PATTERN.test(input.pathname);
  const immersiveReader = READER_PATTERN.test(input.pathname);
  const immersiveWatch =
    isWatchCompanionPath(input.normalizedPath) && input.compactWatchViewport === true;
  const immersiveVirtualExperience =
    immersiveVirtualHome
    || immersiveVirtualProject
    || immersiveReader
    || immersiveWatch
    || input.hasTaskRoute
    || input.protectedCampus;
  return {
    immersiveTeamExperience,
    immersiveVirtualHome,
    immersiveVirtualProject,
    immersiveReader,
    immersiveWatch,
    immersiveVirtualExperience,
  };
}

/** 일반 작업·보호 페이지의 크롬 생략을 전체 화면 편집기의 떠 있는 알림과 구분한다. */
export function usesFloatingServiceNotice(
  normalizedPath: string,
  decision: Pick<ShellChromeDecision, "immersiveVirtualHome" | "immersiveVirtualProject" | "immersiveReader"> & {
    readonly immersiveWatch?: boolean;
  },
  options: { readonly studioWorkspace?: boolean; readonly focusedTask?: boolean } = {},
): boolean {
  return options.studioWorkspace === true
    || options.focusedTask === true
    || (decision.immersiveVirtualHome && normalizedPath !== "/home" && normalizedPath !== "/studio")
    || decision.immersiveVirtualProject
    || decision.immersiveReader
    || decision.immersiveWatch === true;
}
