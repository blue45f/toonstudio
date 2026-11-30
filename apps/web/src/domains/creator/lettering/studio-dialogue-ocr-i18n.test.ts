import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STUDIO_COMIC_OCR_ERROR_CODES } from "../onnx-comic-ocr/studio-comic-ocr-types";

import { OCR_IMPORT_BLOCK_REASON_LABEL } from "./studio-dialogue-ocr-import";

import { findForbiddenAliases, findToneViolations, violatesErrorPattern } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-dialogue-ocr-i18n";

// 대사 OCR 가져오기 문구 사전의 계약: ko/en 키가 짝을 이루고(en 에 한글 없음, 자리표시 같음), 오류 사유마다 문구가 있으며,
// 화면·상태 훅이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰인다. 화면의 한국어 폴백은 사전의 ko 값과 같다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-dialogue-ocr-i18n.ts");
const CONSUMERS: Readonly<Record<string, string>> = {
  section: read("./StudioDialogueOcrImportSection.tsx"),
  device: read("./StudioDialogueOcrDeviceControls.tsx"),
  hook: read("./useStudioDialogueOcrImport.ts"),
  popover: read("../ai/StudioAiToolPopoverBody.tsx"),
};
const ALL_CONSUMERS = Object.values(CONSUMERS).join("\n");
/** 이 사전이 소유하는 키: studio.dialogueOcr.* 전부와 AI 도구 팝오버의 "그림 속 글자 번역" 세 키. */
const OWNED_KEY = /^studio\.(?:dialogueOcr\.[A-Za-z0-9.]+|aiToolPopover\.comicOcr(?:Hint|Opened)?)$/u;
const OWNED_KEY_LITERAL = /"(studio\.(?:dialogueOcr\.[A-Za-z0-9.]+|aiToolPopover\.comicOcr(?:Hint|Opened)?))"/gu;

/** 소스에 적힌 문자열 리터럴 내용(이스케이프 포함)을 실제 문자열로 바꾼다. */
function unescapeLiteral(raw: string): string {
  const value: unknown = JSON.parse(`"${raw}"`);
  if (typeof value !== "string") throw new Error(`문자열이 아니에요: ${raw}`);
  return value;
}

function blocks(): Record<"ko" | "en", Record<string, string>> {
  const result: Record<string, Record<string, string>> = {};
  for (const match of DICTIONARY.matchAll(/registerI18nLocaleEntries\("(ko|en)", \{([\s\S]*?)\}\);/gu)) {
    const entries: Record<string, string> = {};
    for (const entry of (match[2] ?? "").matchAll(/"([^"]+)":\s*"((?:[^"\\]|\\.)*)"/gu)) {
      entries[entry[1] ?? ""] = unescapeLiteral(entry[2] ?? "");
    }
    result[match[1] ?? ""] = entries;
  }
  return { ko: result.ko ?? {}, en: result.en ?? {} };
}

const placeholders = (text: string) => [...text.matchAll(/\{([A-Za-z0-9_]+)\}/gu)].map((match) => match[1]).sort();

/** 화면의 t("키", …, "폴백") 호출과 ["키", "폴백"] 문구 표 항목에서 (키, 폴백) 쌍을 모은다. */
function consumerFallbacks(): Array<{ key: string; fallback: string }> {
  const pairs: Array<{ key: string; fallback: string }> = [];
  const callPattern = /\bt\(\s*"(studio\.[A-Za-z0-9.]+)",(?:[^"\n]*?)"((?:[^"\\]|\\.)*)"\s*\)/gu;
  const copyPattern = /\["(studio\.[A-Za-z0-9.]+)",\s*"((?:[^"\\]|\\.)*)"\]/gu;
  for (const pattern of [callPattern, copyPattern]) {
    for (const match of ALL_CONSUMERS.matchAll(pattern)) {
      const key = match[1] ?? "";
      if (OWNED_KEY.test(key)) pairs.push({ key, fallback: unescapeLiteral(match[2] ?? "") });
    }
  }
  return pairs;
}

const camelCase = (value: string) => value.replace(/-([a-z])/gu, (_match, letter: string) => letter.toUpperCase());

describe("대사 OCR 가져오기 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en 에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThan(100);
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const key of Object.keys(ko)) {
      expect(OWNED_KEY.test(key), `소유하지 않는 키: ${key}`).toBe(true);
      expect((ko[key] ?? "").trim(), `빈 ko: ${key}`).not.toBe("");
      expect((en[key] ?? "").trim(), `빈 en: ${key}`).not.toBe("");
      expect(HANGUL.test(en[key] ?? ""), `en 한글: ${key}`).toBe(false);
      expect(placeholders(en[key] ?? ""), `자리표시: ${key}`).toEqual(placeholders(ko[key] ?? ""));
    }
  });

  it("ko 문구는 해요체·정본 용어를 쓰고, 실패를 알리는 문구는 다음 행동을 함께 안내한다", () => {
    for (const [key, text] of Object.entries(ko)) {
      expect(findToneViolations(text, "polite").map((entry) => entry.sentence), `합니다체: ${key}`).toEqual([]);
      expect(findForbiddenAliases(text), `금지 별칭: ${key}`).toEqual([]);
    }
    // 반영 보류 사유는 "· 반영 보류: {reason}" 안에 들어가는 이름표라 행동 안내를 붙이지 않는다(코어 이름표와 같다).
    const failureWithoutAction = Object.keys(ko).filter(
      (key) => !key.startsWith("studio.dialogueOcr.blockReason.") && violatesErrorPattern(ko[key] ?? ""),
    );
    expect(failureWithoutAction).toEqual([]);
  });

  it("오류 사유마다 문구가 있고, tooLong 은 줄 수, modelLoad 는 HTTP 상태 갈래 문구가 따로 있다", () => {
    for (const code of STUDIO_COMIC_OCR_ERROR_CODES) {
      expect(ko[`studio.dialogueOcr.error.${code}`], code).toBeTruthy();
      expect(en[`studio.dialogueOcr.error.${code}`], code).toBeTruthy();
    }
    // 런타임이 주는 detail 이름만 자리표시로 쓴다(값이 없는 자리표시는 화면에 {이름}으로 남는다).
    expect(placeholders(ko["studio.dialogueOcr.error.tooLong"] ?? "")).toEqual(["limit", "slices"]);
    expect(placeholders(ko["studio.dialogueOcr.error.tooLongLines"] ?? "")).toEqual(["limit", "lines"]);
    expect(placeholders(ko["studio.dialogueOcr.error.tooLargeRead"] ?? "")).toEqual(["limit", "pixels"]);
    expect(placeholders(ko["studio.dialogueOcr.error.tooLargeErase"] ?? "")).toEqual(["limit"]);
    expect(placeholders(ko["studio.dialogueOcr.error.modelLoadStatus"] ?? "")).toEqual(["status"]);
    expect(placeholders(ko["studio.dialogueOcr.error.noText"] ?? "")).toEqual([]);
    expect(Object.keys(ko).filter((key) => key.startsWith("studio.dialogueOcr.error.")).sort()).toEqual(
      [...STUDIO_COMIC_OCR_ERROR_CODES.map((code) => `studio.dialogueOcr.error.${code}`), "studio.dialogueOcr.error.modelLoadStatus", "studio.dialogueOcr.error.tooLongLines"].sort(),
    );
  });

  it("상태 훅이 부르는 세 키가 정해진 이름과 값으로 등록된다", () => {
    expect(ko["studio.dialogueOcr.translate.nothing"]).toBe("번역할 OCR 초안이 없어요.");
    expect(ko["studio.dialogueOcr.backup.layerName"]).toBe("OCR 전 원본");
    expect(ko["studio.dialogueOcr.layerName"]).toBe("OCR 대사 {n}");
    expect(en["studio.dialogueOcr.layerName"]).toBe("OCR line {n}");
    for (const key of ["studio.dialogueOcr.translate.nothing", "studio.dialogueOcr.backup.layerName", "studio.dialogueOcr.layerName"]) {
      expect(CONSUMERS.hook).toContain(`"${key}"`);
    }
  });

  it("모듈을 불러오면 ko·en 사전에 그대로 등록된다", () => {
    for (const key of Object.keys(ko)) {
      expect(resolveI18nValue("ko", key), key).toBe(ko[key]);
      expect(resolveI18nValue("en", key), key).toBe(en[key]);
    }
  });

  it("화면이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰인다", () => {
    const referenced = new Set([...ALL_CONSUMERS.matchAll(OWNED_KEY_LITERAL)].map((match) => match[1] ?? ""));
    expect([...referenced].filter((key) => !(key in ko)).sort(), "등록되지 않은 키").toEqual([]);
    expect(Object.keys(ko).filter((key) => !referenced.has(key)).sort(), "쓰이지 않는 키").toEqual([]);
  });

  it("화면의 한국어 폴백은 사전의 ko 값과 같다", () => {
    const pairs = consumerFallbacks();
    expect(pairs.length).toBeGreaterThan(90);
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    // 폴백 없이 부르는 키가 없다 — 반영 보류 사유만 키 표(BLOCK_REASON_KEYS)와 코어 이름표를 짝지어 부른다.
    const compared = new Set(pairs.map((pair) => pair.key));
    expect(Object.keys(ko).filter((key) => !compared.has(key) && !key.startsWith("studio.dialogueOcr.blockReason.")), "폴백을 비교하지 못한 키").toEqual([]);
    // 반영 보류 사유는 코어의 한국어 이름표(OCR_IMPORT_BLOCK_REASON_LABEL)를 폴백으로 쓴다.
    for (const [reason, label] of Object.entries(OCR_IMPORT_BLOCK_REASON_LABEL)) {
      expect(ko[`studio.dialogueOcr.blockReason.${camelCase(reason)}`], reason).toBe(label);
    }
  });
});
