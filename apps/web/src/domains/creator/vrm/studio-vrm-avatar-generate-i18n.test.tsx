// @vitest-environment jsdom

import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { avatarGenerateCustomExpressionName, useAvatarGenerateNames } from "./studio-vrm-avatar-generate-names-i18n";
import { useAvatarGenerateReason } from "./studio-vrm-avatar-generate-reasons-i18n";
import { STUDIO_VRM_EXPORT_ERROR_CODES, studioVrmExportErrorMessage } from "./studio-vrm-export-error";
import {
  createStudioVrmGenerateExportMetaDraft,
  describeStudioVrmUsageConditions,
  inspectStudioVrmThumbnailBytes,
  STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON,
  validateStudioVrmGenerateExportMeta,
  type StudioVrmGenerateExportMetaDraft,
} from "./studio-vrm-generate-export-meta";
import { addStudioVrmCustomExpression } from "./studio-vrm-generate-expressions";
import { createUnavailableStudioVrmGenerateMcpHost, generateStudioVrmCharacter } from "./studio-vrm-generate-mcp";
import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import { StudioVrmAvatarForgeGenerateSection } from "./StudioVrmAvatarForgeGenerateSection";

import type { StudioVrmExportProfileStore } from "./studio-vrm-export-profile-store";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
const HANGUL = /[가-힣]/u;
const exportProfileStore: StudioVrmExportProfileStore = {
  load: async () => null,
  save: async () => true,
  clear: async () => true,
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("en");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

function renderSection(state = createAvatarForgeState()) {
  const { container } = render(
    <StudioVrmAvatarForgeGenerateSection state={state} allowDefaultPreset onChange={() => undefined} exportProfileStore={exportProfileStore} />,
  );
  /** 값 조절 막대의 단추는 막대 쪽 사전이 맡으므로 이 구역이 넘긴 이름만 본다. */
  const koreanLeft = () => {
    const own = container.cloneNode(true) as HTMLElement;
    const ranges = [...own.querySelectorAll("[data-forge-range-control]")];
    for (const range of ranges) range.remove();
    return [
      ...hangulTexts(own),
      ...ranges.map((range) => range.getAttribute("data-forge-range-control") ?? "").filter((label) => HANGUL.test(label)),
    ];
  };
  const open = (id: string) => {
    const toggle = container.querySelector(`[data-studio-vrm-generate-option="${id}"] > button`);
    if (!toggle) throw new Error(`구역 없음: ${id}`);
    fireEvent.click(toggle);
  };
  return { container, koreanLeft, open };
}

describe("새 VRM 캐릭터 구역의 언어", () => {
  it("영어를 고르면 접힌 화면과 펼친 네 구역에 한국어가 남지 않는다", () => {
    const state = createAvatarForgeState("hime-noble");
    const added = addStudioVrmCustomExpression(undefined, "wink");
    const { koreanLeft, open } = renderSection(withAvatarForgeVrmAuthoring(state, {
      expressions: added.authoring,
      outfit: { bottoms: { style: "skirt" } },
    }));
    expect(koreanLeft()).toEqual([]);
    for (const id of ["expressions", "hairSway", "outfit", "exportInfo"]) {
      open(id);
      expect(koreanLeft(), id).toEqual([]);
    }
  });

  it("아바타 이름의 기본값과 이용 조건 요약이 언어를 따라 바뀌고, 한국어 요약은 정본과 같다", () => {
    const { container, koreanLeft, open } = renderSection();
    expect(koreanLeft()).toEqual([]);
    open("exportInfo");
    const name = () => container.querySelector<HTMLInputElement>('input[id$="-avatarName"]')?.value;
    expect(name()).toBe("Natural short");
    setTestLanguage("ko");
    expect(name()).toBe("내추럴 숏");
    fireEvent.click(container.querySelector('[data-studio-vrm-usage-preset="author-only"]') as Element);
    expect(container.textContent).toContain(
      `내추럴 숏 · ${describeStudioVrmUsageConditions(createStudioVrmGenerateExportMetaDraft({ avatarName: "" }))}`,
    );
    setTestLanguage("en");
    expect(container.textContent).toContain("Use: Author only · Personal non-profit use only · Credit required · Redistribution not allowed");
    setTestLanguage("ko");
    expect(screen.getByText(/아직 고른 스타일이 없어/u).textContent).toBe(
      "아직 고른 스타일이 없어 기본 스타일 내추럴 숏로 생성돼요. 위에서 다른 스타일을 고르거나 슬라이더를 조절하면 그 설정이 그대로 쓰여요.",
    );
  });

  it("작가가 지은 표정 이름은 그대로 두고 템플릿 이름만 옮긴다", () => {
    const { result } = renderHook(() => useAvatarGenerateNames());
    const nameOf = (name: string) => avatarGenerateCustomExpressionName(result.current, { name, template: "wink" });
    expect([nameOf("wink"), nameOf("wink_2"), nameOf("한쪽 윙크")]).toEqual(["Wink", "Wink 2", "한쪽 윙크"]);
  });

  it("검증 · 썸네일 · 내보내기가 돌려주는 사유를 빠짐없이 옮긴다", async () => {
    const base = createStudioVrmGenerateExportMetaDraft({ avatarName: "Lumi" });
    const long = "가".repeat(3_000);
    const drafts: StudioVrmGenerateExportMetaDraft[] = [
      { ...base, avatarName: "" },
      {
        ...base,
        avatarName: long,
        version: long,
        copyrightInformation: long,
        contactInformation: long,
        otherLicenseUrl: long,
        authors: Array.from({ length: 20 }, (_, index) => `${index}${long}`).join(","),
        references: Array.from({ length: 20 }, (_, index) => `${index}${long}`).join("\n"),
        avatarPermission: "" as never,
        commercialUsage: "" as never,
        modification: "" as never,
        creditNotation: "" as never,
      },
    ];
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    const thumbnails = [new Uint8Array(), new Uint8Array(8), png].map(inspectStudioVrmThumbnailBytes);
    const hosts = [
      createUnavailableStudioVrmGenerateMcpHost(),
      { id: "empty", isAvailable: async () => true, generate: async () => new Uint8Array() },
    ];
    const generated = await Promise.all(hosts.map((host) => generateStudioVrmCharacter({}, { host })));
    const canonical = [
      ...drafts.flatMap((draft) => validateStudioVrmGenerateExportMeta(draft).issues.map(({ message }) => message)),
      ...thumbnails.flatMap((inspection) => (inspection.ok ? [] : [inspection.reason])),
      ...generated.flatMap((result) => (result.status === "ok" ? [] : [result.message])),
      ...STUDIO_VRM_EXPORT_ERROR_CODES.map(studioVrmExportErrorMessage),
      STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON,
      "생성 MCP가 휴머노이드 VRM을 반환하지 않았어요.",
    ];
    expect(new Set(canonical).size).toBeGreaterThan(STUDIO_VRM_EXPORT_ERROR_CODES.length + 18);
    const { result } = renderHook(() => useAvatarGenerateReason());
    expect(canonical.filter((message) => HANGUL.test(result.current(message)) || result.current(message).includes("{"))).toEqual([]);
    setTestLanguage("ko");
    expect(canonical.map((message) => result.current(message))).toEqual(canonical);
  });
});
