import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { AVATAR_PRESETS } from "@toonstudio/contracts/avatar";

import { AUTH_AVATAR_EN, AUTH_FORM_EN, AUTH_FORM_MESSAGE_EN, authAvatarCopy, authFormCopy, authFormMessage } from "./auth-form-copy";

import { AUTH_SERVICE_UNAVAILABLE_MESSAGE } from "@/shared/lib/auth-service-availability";
import { useI18n } from "@/shared/lib/i18n";

const SCOPE = "domains.auth.components.auth.modal";
const FORM_SOURCE = ["auth-form.tsx", "auth-form-schema.ts", "auth-mode-tabs.tsx", "auth-signup-validation.ts"]
  .map((file) => readFileSync(resolve(__dirname, file), "utf8"))
  .join("\n");

/** 폼과 전환 탭의 authFormCopy(scope, "ko", "원문") 원문을 모두 모은다. */
function formSources(): string[] {
  return [...FORM_SOURCE.matchAll(/authFormCopy\(\s*"[^"]+",\s*"ko",\s*"((?:[^"\\]|\\.)*)"/gu)].map((match) => match[1] ?? "");
}

afterEach(() => {
  useI18n.setState({ lang: "ko" });
});

describe("로그인 폼 문구 ko/en 쌍", () => {
  it("폼의 모든 한국어 원문에 영어 짝이 있고, 영어 짝에는 한글이 없다", () => {
    const sources = formSources();
    expect(sources.length).toBeGreaterThan(40);
    expect(FORM_SOURCE).not.toMatch(/translateCurrentStaticSourceText\(/u);
    expect(sources.filter((source) => !(source in AUTH_FORM_EN))).toEqual([]);
    for (const en of Object.values(AUTH_FORM_EN)) expect(en).not.toMatch(/[가-힣]/u);
  });

  it("영어 화면에서는 번역 묶음 없이도 영어로, 한국어 화면에서는 원문으로 나온다", () => {
    useI18n.setState({ lang: "en" });
    expect(authFormCopy(SCOPE, "ko", "회사 계정으로 로그인")).toBe("Sign in with a company account");
    for (const source of formSources()) {
      expect(authFormCopy(SCOPE, "ko", source), source).not.toMatch(/[가-힣]/u);
    }
    useI18n.setState({ lang: "ko" });
    expect(authFormCopy(SCOPE, "ko", "회사 계정으로 로그인")).toBe("회사 계정으로 로그인");
  });

  it("폼이 상태·검증으로 들고 있다가 그리는 오류 원문에도 모두 영어 짝이 있다", () => {
    const literal = String.raw`"((?:[^"\\]|\\.)*[가-힣](?:[^"\\]|\\.)*)"`;
    const patterns = [
      new RegExp(String.raw`set(?:Err|ImageErr)\(\s*` + literal, "gu"),
      new RegExp(String.raw`\breturn\s+` + literal, "gu"),
      new RegExp(String.raw`\.(?:min|max|email)\((?:\s*\d+,)?\s*` + literal, "gu"),
      new RegExp(String.raw`"auth-failed"\s*\?\s*` + literal, "gu"),
    ];
    const messages = patterns.flatMap((pattern) => [...FORM_SOURCE.matchAll(pattern)].map((match) => match[1] ?? ""));
    expect(messages.length).toBeGreaterThanOrEqual(12);
    expect(messages.filter((message) => !(message in AUTH_FORM_MESSAGE_EN))).toEqual([]);
    // 렌더 지점은 원문을 그대로 그리지 않고 authFormMessage로 푼다.
    for (const raw of ["{err}", "{imageErr}", "{errors.email.message}", "{errors.password.message}"]) {
      expect(FORM_SOURCE).not.toContain(raw);
    }
  });

  it("영어 화면에서 오류 문구(서비스 중단 포함)는 영어로, 한국어 화면에서는 원문으로 나온다", () => {
    useI18n.setState({ lang: "en" });
    for (const source of Object.keys(AUTH_FORM_MESSAGE_EN)) {
      expect(authFormMessage(source), source).not.toMatch(/[가-힣]/u);
    }
    expect(authFormMessage(AUTH_SERVICE_UNAVAILABLE_MESSAGE)).toBe(
      "The sign-in service is temporarily down. Please try again in a moment.",
    );
    expect(authFormMessage("server said this")).toBe("server said this");
    useI18n.setState({ lang: "ko" });
    expect(authFormMessage("이메일을 입력해 주세요.")).toBe("이메일을 입력해 주세요.");
  });

  it("가입 아바타 프리셋의 이름·설명은 영어 화면에서 한글이 없고, 한국어 화면에서는 원문 그대로다", () => {
    expect(AVATAR_PRESETS.map((preset) => preset.id).filter((id) => !(id in AUTH_AVATAR_EN))).toEqual([]);
    expect(FORM_SOURCE).not.toMatch(/preset\.(?:name|tone)\}|String\(preset\.name\)/u);
    useI18n.setState({ lang: "en" });
    for (const preset of AVATAR_PRESETS) {
      const copy = authAvatarCopy(preset);
      expect(`${copy.name} ${copy.tone}`, preset.id).not.toMatch(/[가-힣]/u);
    }
    useI18n.setState({ lang: "ko" });
    const first = AVATAR_PRESETS[0];
    expect(authAvatarCopy(first)).toEqual({ name: first.name, tone: first.tone });
  });
});
