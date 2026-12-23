// @vitest-environment jsdom

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { monetizationI18nBuiltins } from "../../monetization-i18n-builtins";
import { CreatorEarlyAccessPage } from "./CreatorEarlyAccessPage";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null, ready: true, status: "unauthenticated" }),
}));

const initial = useI18n.getState();

afterEach(() => {
  cleanup();
  useI18n.setState(initial);
});

const MONETIZATION_ROOT = resolve(process.cwd(), "apps/web/src/domains/monetization");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/u.test(name) && !/\.test\.tsx?$/u.test(name))
    .map((name) => join(directory, name));
}

describe("선공개 화면 문구", () => {
  it.each([
    ["ko", monetizationI18nBuiltins.ko],
    ["en", monetizationI18nBuiltins.en],
  ] as const)("이 주소로 바로 들어와도 %s 문구가 나온다", (lang, dictionary) => {
    useI18n.setState({ lang });
    render(<CreatorEarlyAccessPage />);

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(dictionary["paywall.creatorPage.title"]);
    expect(screen.getByRole("button", { name: dictionary["paywall.creatorPage.login"] })).toBeTruthy();
  });

  it("코드에 적힌 paywall 열쇠가 두 언어 사전에 모두 있다", () => {
    const used = new Set<string>();
    for (const file of sourceFiles(join(MONETIZATION_ROOT, "paywall"))) {
      for (const match of readFileSync(file, "utf8").matchAll(/["'`](paywall\.[A-Za-z.]+[A-Za-z])["'`]/gu)) used.add(match[1]);
    }
    for (const key of ["titleRequired", "daysOutOfRange"]) used.add(`paywall.creatorPage.error.${key}`);

    expect(used.size).toBeGreaterThan(20);
    for (const dictionary of [monetizationI18nBuiltins.ko, monetizationI18nBuiltins.en]) {
      expect([...used].filter((key) => !(key in dictionary))).toEqual([]);
    }
  });

  it("수익화 화면은 저마다 사전을 등록한다", () => {
    const pages = sourceFiles(MONETIZATION_ROOT).filter((file) => /[\\/]pages[\\/]\w+Page\.tsx$/u.test(file));

    expect(pages.length).toBeGreaterThanOrEqual(4);
    expect(pages.filter((file) => !readFileSync(file, "utf8").includes('import "../../monetization-i18n";'))).toEqual([]);
  });
});
