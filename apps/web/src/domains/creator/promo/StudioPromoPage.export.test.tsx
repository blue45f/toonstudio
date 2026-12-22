// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import { emptyPromoProject } from "./promo-model";
import {
  buildStudioPromoTimelineCsv,
  escapeStudioPromoCsvCell,
  parsePromoHookParam,
  parsePromoQualityParam,
} from "./studio-promo-csv";
import { StudioPromoPage } from "./StudioPromoPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

vi.mock("./promo-draft", async (original) => ({
  ...(await original<typeof import("./promo-draft")>()),
  usePromoDraft: () => ({ ready: true, status: "테스트 초안", dirty: false }),
}));
vi.mock("./PromoPreview", () => ({ PromoPreview: () => null }));
vi.mock("./PromoVoiceDirector", () => ({ PromoVoiceDirector: () => null }));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("studio-promo-csv", () => {
  it("prepends UTF-8 BOM, neutralizes formula injection, and parses hook/quality params", () => {
    expect(escapeStudioPromoCsvCell("=CMD()")).toBe("'=CMD()");
    expect(parsePromoHookParam("action-beat-drop")).toBe("action-beat-drop");
    expect(parsePromoHookParam("unknown")).toBe("cliffhanger-0to3s");
    expect(parsePromoQualityParam("1080")).toBe(1080);
    expect(parsePromoQualityParam("480")).toBe(720);

    const project = {
      ...emptyPromoProject(),
      title: "=위험제목",
      panels: [
        {
          id: "cut-1",
          src: "data:image/png;base64,aGVsbG8=",
          description: "오프닝",
          caption: "@자막, 테스트",
          motion: "push-in" as const,
          fit: "contain" as const,
          weight: 1,
        },
      ],
    };
    const csv = buildStudioPromoTimelineCsv(project, "action-beat-drop", 1080, []);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("\"'@자막, 테스트\"");
    expect(csv).toContain("1080p,action-beat-drop,0");
  });
});

describe("StudioPromoPage URL sync & timeline CSV export", () => {
  it("hydrates ?hook=action-beat-drop&quality=1080, syncs URL, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:promo-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/showcase/promo?hook=action-beat-drop&quality=1080"]}>
        <Routes>
          <Route
            path="/showcase/promo"
            element={
              <>
                <StudioPromoPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.getByTestId("studio-promo-rea-hook-action-beat-drop").getAttribute("aria-pressed"),
    ).toBe("true");
    expect((screen.getByLabelText("브라우저 영상 해상도") as HTMLSelectElement).value).toBe("1080");

    fireEvent.click(screen.getByTestId("studio-promo-rea-hook-worldview-lore-reveal"));
    expect(screen.getByTestId("loc-probe").textContent).toBe(
      "/showcase/promo?hook=worldview-lore-reveal&quality=1080",
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "훅·해상도 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/showcase/promo?hook=worldview-lore-reveal&quality=1080`,
      );
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "훅·해상도 링크 복사됨" })).toBeTruthy();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사했어요", tone: "success" });
    // 막힌 클립보드도 조용히 끝나지 않는다.
    copyTextMock.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("menuitem", { name: /링크 복사/u }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사하지 못했어요", tone: "error" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });

    fireEvent.click(screen.getByRole("menuitem", { name: "콘티 타임라인 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
