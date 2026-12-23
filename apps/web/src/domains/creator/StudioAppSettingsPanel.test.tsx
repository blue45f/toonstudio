import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultStudioAppSettings, type StudioAppSettingsTab } from "./studio-app-settings";
import { StudioAppSettingsPanel } from "./StudioAppSettingsPanel";

import { useI18n } from "@/shared/lib/i18n";

const { createPortalMock } = vi.hoisted(() => ({
  createPortalMock: vi.fn((children: unknown, _container: unknown) => children),
}));

vi.mock("react-dom", () => ({ createPortal: createPortalMock }));

const panelSource = readFileSync(new URL("./StudioAppSettingsPanel.tsx", import.meta.url), "utf8");

function renderSettings(
  initialTab: StudioAppSettingsTab = "general",
  persistenceState: "loading" | "saved" | "session-only" = "saved",
  settings = defaultStudioAppSettings(),
) {
  const body = { nodeName: "BODY" };
  vi.stubGlobal("document", { body });
  const html = renderToStaticMarkup(
    <StudioAppSettingsPanel
      open
      settings={settings}
      initialTab={initialTab}
      persistenceState={persistenceState}
      onClose={() => undefined}
      onChange={() => undefined}
      onResetAll={() => undefined}
      onRetryPersistence={() => undefined}
    />
  );
  return { body, html };
}

describe("StudioAppSettingsPanel", () => {
  beforeEach(() => useI18n.getState().setLang("ko"));

  afterEach(() => {
    createPortalMock.mockClear();
    vi.unstubAllGlobals();
  });

  it("일반 진입에서 검색 가능한 설정 홈과 작업 환경 프로필을 제공한다", () => {
    const { body, html } = renderSettings();

    expect(createPortalMock).toHaveBeenCalledOnce();
    expect(createPortalMock.mock.calls[0]?.[1]).toBe(body);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("애플리케이션 설정 검색");
    expect(html).toContain("설정 검색: 필압, 제스처, 그리드, 단축키…");
    expect(html).toContain("작업 환경 빠른 맞춤");
    expect(html).toContain("펜 디스플레이");
    expect(html).toContain("터치 우선");
    expect(html).toContain("집중·접근성");
    expect(html).toContain("세부 설정");
    expect(html).toContain("JSON 백업");
    expect(html).toContain("환경 진단");
  });

  it("기존 일곱 카테고리와 탭별 복구를 설정 홈에 노출한다", () => {
    const { html } = renderSettings();

    for (const label of ["일반", "단축키", "마우스", "터치", "도구막대", "가이드", "기타"]) {
      expect(html).toContain(label);
    }
    expect(html.match(/이 섹션 초기화/g)).toHaveLength(7);
    expect(html).toContain("추천 기본값 사용 중");
  });

  it("전용 진입점은 안정화된 기존 카테고리 편집기로 바로 연결한다", () => {
    const { html } = renderSettings("toolbar");

    expect(html).toContain("도구막대에서 도구 찾기");
    expect(html).toContain("도구막대에 표시");
    expect(html).toContain("숨긴 도구 · 모든 도구에서 사용");
    expect(html.match(/max-h-\[min\(26rem,50dvh\)\]/g)).toHaveLength(2);
  });

  it("모바일·거친 포인터 조작을 44px 이상으로 유지한다", () => {
    const { html } = renderSettings();

    expect(html).toContain("place-items-end");
    expect(html).toContain("sm:place-items-center");
    expect(html).toContain("rounded-t-2xl");
    expect(html).toContain("sm:rounded-2xl");
    expect(html).toContain("pointer-coarse:min-h-11");
    expect(html).toContain('aria-label="설정 닫기"');
  });

  it("SQLite/OPFS hydration과 세션 한정 저장 실패를 구분한다", () => {
    expect(renderSettings("general", "loading").html).toContain(
      'data-studio-app-settings-persistence="loading"'
    );
    const sessionOnly = renderSettings("general", "session-only").html;
    expect(sessionOnly).toContain('role="alert"');
    expect(sessionOnly).toContain("설정을 이 기기에 저장하지 못해 현재 창에서만 적용돼요. 브라우저의 저장 공간 설정을 확인해 주세요.");
    expect(sessionOnly).toContain("설정 다시 저장");
  });

  it("공용 모달 계약으로 배경 격리·포커스 순환·Escape·복귀를 관리한다", () => {
    expect(panelSource).toContain('import { activateStudioModalSheet } from "./workspace/useStudioModalSheet";');
    expect(panelSource).toContain("return activateStudioModalSheet({");
    expect(panelSource).toContain("root: dialog.ownerDocument.body");
    expect(panelSource).toContain("onDismiss: dismissModal");
    expect(panelSource).toContain("tabIndex={-1}");
    expect(panelSource).not.toContain("const focusable = Array.from(");
  });

  it("터치 탭은 끌기와 톡을 나눠 보여 주고, 지금 켜진 손가락 동작을 사람 말로 요약한다", () => {
    const { html } = renderSettings("touch");
    for (const text of ["두 손가락으로 끌기", "두 손가락으로 톡", "세 손가락으로 톡", "다시 하기", "되돌리기", "캔버스만 보기"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain("두 손가락으로 톡 치면 되돌려요.");
    expect(html).toContain("세 손가락으로 톡 치면 다시 해요.");
    expect(html).toContain("data-studio-touch-gesture-summary");
    expect(html).not.toContain("실행취소 · 다시실행");
  });

  it("마우스 탭의 휠 안내는 실제 휠 동작(새 기본=이동, ⌘/Ctrl=확대)과 같다", () => {
    const { html } = renderSettings("mouse");
    expect(html).toContain("휠로 위아래 이동(⌘/Ctrl을 누르면 확대). Shift+휠은 가로 이동이에요.");
  });

  it("휠을 브러시 크기로 바꾸면 안내도 실제 단계(휠 1px, Shift+휠 5px)와 같다", () => {
    const defaults = defaultStudioAppSettings();
    const { html } = renderSettings("mouse", "saved", { ...defaults, mouse: { ...defaults.mouse, wheel: "brush-size" } });
    expect(html).toContain("휠로 브러시 크기를 바꿔요. Shift+휠은 5px씩이에요(⌘/Ctrl을 누르면 확대).");
    expect(html).not.toContain("휠로 브러시 크기를 5px씩 바꿔요");
  });

  it("세 손가락 톡을 '캔버스만 보기'로 고르면 요약도 같은 이름으로 부른다", () => {
    const defaults = defaultStudioAppSettings();
    const { html } = renderSettings("touch", "saved", { ...defaults, touch: { ...defaults.touch, threeFinger: "toggle-ui" } });
    expect(html).toContain("세 손가락으로 톡 치면 캔버스만 보기를 켜거나 꺼요.");
    expect(html).not.toContain("도구를 숨기거나 보여요");
  });

  it("닫힌 상태에서는 포털과 대화상자를 만들지 않는다", () => {
    const html = renderToStaticMarkup(
      <StudioAppSettingsPanel
        open={false}
        settings={defaultStudioAppSettings()}
        onClose={() => undefined}
        onChange={() => undefined}
        onResetAll={() => undefined}
      />
    );

    expect(html).toBe("");
    expect(createPortalMock).not.toHaveBeenCalled();
  });
});
