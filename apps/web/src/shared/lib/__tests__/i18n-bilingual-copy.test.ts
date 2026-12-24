import { describe, expect, it, vi } from "vitest";

import { formatI18nTemplate, translateAuthoredSourceText, translateBilingualText } from "../i18n-bilingual-copy";
import { translateLocaleBranchForLocale, translateParallelBilingualCopy } from "../i18n-bilingual-tree";

describe("legacy bilingual copy bridge", () => {
  it("keeps exact locale branches and existing Korean/English fallback in the route tree helper", () => {
    const branches = { ko: { title: "원고" }, en: { title: "Manuscript" }, ja: { title: "原稿" } };
    expect(translateLocaleBranchForLocale("ja-JP", "tree", branches)).toEqual(branches.ja);
    expect(translateLocaleBranchForLocale("ko", "tree", branches)).toEqual(branches.ko);
    expect(translateLocaleBranchForLocale("en", "tree", branches)).toEqual(branches.en);
    expect(translateLocaleBranchForLocale("en", "tree", undefined)).toBeUndefined();
  });

  it("preserves locale-invariant tokens without invoking the translator", () => {
    const t = vi.fn((key: string) => key);
    expect(translateBilingualText(t, "test", { ko: "3D", en: "3D" })).toBe("3D");
    expect(t).not.toHaveBeenCalled();
  });

  it("preserves invariant leaves inside parallel copy trees", () => {
    const t = vi.fn((key: string) => `translated:${key}`);
    const copy = translateParallelBilingualCopy(t, "testTree", {
      ko: { format: "PSD", title: "프로젝트" },
      en: { format: "PSD", title: "Project" },
    });
    expect(copy.format).toBe("PSD");
    expect(copy.title).toMatch(/^translated:legacyUi\./u);
    expect(t).toHaveBeenCalledTimes(1);
  });


  it("registers source-only UI copy for the active locale", () => {
    const result = translateAuthoredSourceText("fr", "ko", "testSourceOnly", "필터 관리");
    expect(result).toBe("필터 관리");
  });

  it("keeps placeholders explicit until runtime interpolation", () => {
    expect(formatI18nTemplate("Saved {project} to {provider}.", {
      project: "Episode 01",
      provider: "Drive",
    })).toBe("Saved Episode 01 to Drive.");
  });
  it("preserves literal interpolated names while resolving only the authored particles", () => {
    const values = { first: "원고은(는)", second: "말풍선", literal: "{second} ‘책이(가)’" };
    expect(formatI18nTemplate("{first} / {second}을(를) / {literal}", values))
      .toBe("원고은(는) / 말풍선을 / {second} ‘책이(가)’");
    expect(formatI18nTemplate("Saved {first} to {literal}.", values))
      .toBe("Saved 원고은(는) to {second} ‘책이(가)’.");
    expect(formatI18nTemplate("{first}  {missing}", { first: "원고은(는) " })).toBe("원고은(는)   {missing}");
    expect(formatI18nTemplate("{name}을(를) 옮겼어요", { name: "$& 판" })).toBe("$& 판을 옮겼어요");
  });

});
