// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_DOCUMENT_FONTS_LINK_ID } from "./preset-font-loading";
import { loadStudioElementFonts, registerStudioUploadedFonts } from "./studio-document-fonts";

const library = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("./custom-font-sqlite-opfs-repository", () => ({ getProductStudioCustomFontRepository: () => library }));

interface Face { readonly family: string }
let faces: Set<Face>;
let load: ReturnType<typeof vi.fn>;

beforeEach(() => {
  faces = new Set();
  load = vi.fn(async () => []);
  library.find.mockReset().mockImplementation(async (family: string) => (family === "없는 글꼴" ? null : { family, verifiedBytes: Uint8Array.of(1) }));
  vi.stubGlobal("FontFace", class { constructor(readonly family: string) {} load = async () => this; });
  Object.defineProperty(document, "fonts", { configurable: true, value: Object.assign(faces, { load }) });
});
afterEach(() => {
  document.head.replaceChildren();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

describe("원고가 쓰는 업로드 글꼴 등록하기", () => {
  it("쓰는 글꼴만 한 번 등록하고, 이미 등록한 글꼴은 다시 읽지 않는다", async () => {
    expect(await registerStudioUploadedFonts(["내 글씨"])).toBe(true);
    expect([...faces].map(({ family }) => family)).toEqual(["내 글씨"]);
    expect(await registerStudioUploadedFonts(["내 글씨"])).toBe(false);
    expect(library.find).toHaveBeenCalledTimes(1);
  });

  it("같은 글꼴을 한꺼번에 불러도 한 번만 읽는다", async () => {
    await Promise.all([registerStudioUploadedFonts(["내 글씨"]), registerStudioUploadedFonts(["내 글씨"])]);
    expect(library.find).toHaveBeenCalledTimes(1);
    expect(faces.size).toBe(1);
  });

  it("보관함에 없는 이름과 열리지 않는 보관함에서는 등록하지 않는다", async () => {
    expect(await registerStudioUploadedFonts(["없는 글꼴"])).toBe(false);
    library.find.mockRejectedValue(new Error("저장소를 열지 못했어요."));
    expect(await registerStudioUploadedFonts(["내 글씨"])).toBe(false);
    expect(faces.size).toBe(0);
  });
});

describe("캡처할 페이지의 글꼴 기다리기", () => {
  it("업로드한 글꼴을 등록하고 웹 글꼴 목록이 도착한 뒤에, 쓰인 글자로 글꼴을 부른다", async () => {
    const waiting = loadStudioElementFonts([
      { type: "text", text: "가나", font: "'Jua', sans-serif", fontStyle: "normal" }, { type: "bubble", text: "다", font: "'내 글씨', sans-serif" },
    ]);
    await vi.waitFor(() => expect(faces.size).toBe(1));
    expect(load).not.toHaveBeenCalled();
    const link = document.getElementById(STUDIO_DOCUMENT_FONTS_LINK_ID) as HTMLLinkElement;
    expect(link.href).toContain("family=Jua");
    link.dispatchEvent(new Event("load"));
    await waiting;
    expect(load.mock.calls).toEqual([["400 16px 'Jua', sans-serif", "가나"], ["700 16px '내 글씨', sans-serif", "다"]]);
  });

  it("글꼴을 받지 못해도 멈추지 않는다", async () => {
    load.mockRejectedValue(new Error("network"));
    await expect(loadStudioElementFonts([{ type: "text", text: "가" }])).resolves.toBeUndefined();
  });
});
