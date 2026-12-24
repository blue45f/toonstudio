// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioTextPrefixes } from "../status-i18n/studio-text-dictionary";
import { hangulTexts, setTestLanguage } from "../vrm/studio-vrm-language.test-fixture";
import * as recovery from "../publishing/publish-recovery";

import * as catalog from "./destructive-command-catalog";
import * as editor from "./destructive-editor-requests";
import {
  formatStudioDestructivePreview,
  getStudioDestructiveActionRecord,
  recordStudioDestructiveOutcome,
  resetStudioDestructiveActionLedger,
} from "./destructive-action-preview";
import { StudioDestructiveConfirmDialog } from "./StudioDestructiveConfirmDialog";
import { destructiveRequestSamples, destructivePoseShareSample } from "./destructive-confirm-test-support";

import { i18nDict } from "@/shared/lib/i18n";

const HANGUL = /[가-힣]/u;
const allRequests = () => Object.values(destructiveRequestSamples).flatMap((make) => make());

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("en");
});
afterEach(() => {
  cleanup();
  resetStudioDestructiveActionLedger();
  vi.unstubAllGlobals();
  setTestLanguage("ko");
});

describe("확인 창의 언어", () => {
  it("요청을 만드는 함수를 빠짐없이 본다", () => {
    const makers = [catalog, editor, recovery].flatMap((module) => Object.keys(module)).filter((name) => /^studio\w+Request$/u.test(name));
    expect(Object.keys(destructiveRequestSamples).sort()).toEqual(makers.sort());
  });

  it("영어 화면에서는 묻는 말 · 단추 · 결과 알림에 한국어나 빈 자리표시자가 남지 않는다", () => {
    for (const request of allRequests()) {
      const { container, unmount } = render(<StudioDestructiveConfirmDialog request={request} queuedCount={1} onConfirm={vi.fn()} onCancel={vi.fn()} onDismiss={vi.fn()} />);
      const dialog = screen.getByRole("alertdialog");
      expect(hangulTexts(dialog), request.id).toEqual([]);
      expect(container.ownerDocument.body.textContent, request.id).not.toMatch(/\{\w+\}/u);
      unmount();
      expect(formatStudioDestructivePreview(request), request.id).not.toMatch(HANGUL);
      for (const outcome of ["committed", "refused", "failed"] as const) {
        recordStudioDestructiveOutcome({ request, outcome });
        expect(getStudioDestructiveActionRecord()?.summary, request.id).not.toMatch(HANGUL);
      }
    }
  });

  it("두 저장 선택의 묻는 창에서 Escape와 닫기 단추는 아무 저장도 시작하지 않는다", () => {
    const request = catalog.studioExportSplitChoiceRequest({ scale: 3, maxCanvasDimLabel: "16,384", partCount: 4, fittingScale: 2 });
    const onConfirm = vi.fn(), onCancel = vi.fn(), onDismiss = vi.fn();
    render(<StudioDestructiveConfirmDialog request={request} onConfirm={onConfirm} onCancel={onCancel} onDismiss={onDismiss} />);
    const noSave = screen.getByRole("button", { name: "Don’t save" });
    expect(noSave.getAttribute("data-autofocus")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(noSave);
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it("사용자가 붙인 이름은 어느 언어에서도 그대로 보인다", () => {
    expect(catalog.studioDeleteWorkRequest("달빛 {name}").title).toBe("Delete the work “달빛 {name}”");
    expect(catalog.studioSharePoseConsentRequest(destructivePoseShareSample).intro).toContain("the terms of the ToonStudio standard license");
  });

  it("문구 묶음마다 두 언어의 키와 자리표시자가 짝이 맞는다", () => {
    const prefixes = studioTextPrefixes().filter((prefix) => /^studio\.(destructive|publishRecovery)\./u.test(prefix));
    expect(prefixes).toHaveLength(4);
    const holders = (text: string | undefined) => [...new Set(text?.match(/\{\w+\}/gu))].sort();
    for (const prefix of prefixes) {
      const keys = (lang: "ko" | "en") => Object.keys(i18nDict[lang] ?? {}).filter((key) => key.startsWith(prefix)).sort();
      expect(keys("en")).toEqual(keys("ko"));
      for (const key of keys("ko")) expect(holders(i18nDict.en?.[key]), key).toEqual(holders(i18nDict.ko?.[key]));
    }
  });
});
