// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import { StudioVrmViewportStatusOverlay } from "./StudioVrmViewportStatusOverlay";

const initialLang = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
});

it.each([
  ["ko", "VRM을 불러오는 중이에요.", "불러오기에 실패했어요.", "파일 형식 또는 경로를 확인해 주세요."],
  ["en", "Loading the VRM.", "Loading failed.", "Check the file format or path."],
])("%s 뷰포트가 로딩과 실패를 안내하고 로더의 오류 상세를 보존한다", (lang, loading, heading, fallback) => {
  useI18n.setState({ lang });
  const props = { presentation: "poser" as const, onOpenLibrary: vi.fn(), onSampleLoad: vi.fn() };
  const { rerender } = render(<StudioVrmViewportStatusOverlay {...props} status="loading" error="" />);
  expect(screen.getByRole("status").textContent).toBe(loading);

  rerender(<StudioVrmViewportStatusOverlay {...props} status="error" error="" />);
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByRole("alert").textContent).toBe(heading + fallback);

  const detail = "HTTP 404 (model.vrm)";
  rerender(<StudioVrmViewportStatusOverlay {...props} status="error" error={detail} />);
  expect(screen.getByRole("alert").textContent).toBe(heading + detail);
});

it("모델이 없을 때의 안내와 단추가 떠 있는 동안에도 고른 언어로 바뀐다", () => {
  setTestLanguage("ko");
  const onOpenLibrary = vi.fn();
  const onSampleLoad = vi.fn();
  const { container } = render(
    <StudioVrmViewportStatusOverlay status="empty" presentation="poser" error="" onOpenLibrary={onOpenLibrary} onSampleLoad={onSampleLoad} />,
  );
  expect(screen.getByText("VRM 모델을 불러와 장면을 시작하세요.")).toBeTruthy();
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["모델 라이브러리", "루미 불러오기"]);
  setTestLanguage("en");
  expect(hangulTexts(container)).toEqual([]);
  screen.getByRole("button", { name: "Model library" }).click();
  screen.getByRole("button", { name: "Load Lumi" }).click();
  expect(onOpenLibrary).toHaveBeenCalledOnce();
  expect(onSampleLoad).toHaveBeenCalledOnce();
});
