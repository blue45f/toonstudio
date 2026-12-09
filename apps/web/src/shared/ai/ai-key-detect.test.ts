import { describe, expect, it } from "vitest";

import { i18nDict, useI18n } from "@/shared/lib/i18n";

import { detectAiKeyProvider, maskAiKey, normalizePastedAiKey, splitPastedAiKeys } from "./ai-key-detect";
import { addQuickKey, chooseQuickKeyModel, findQuickKeyConnection, isQuickKeyRegistered, quickKeyProviderOf, removeQuickKey } from "./ai-quick-key";
import { userAiConnectionsForCapability, userAiPersonalFirstConnectionsForCapability } from "./user-ai-store";
import { EMPTY_AI_CONFIGURATION, normalizeUserAiConfiguration, userAiRoutingSettings } from "./user-ai-types";
import { TEST_OPENROUTER_PRIVACY } from "./ai-data-transfer.test-fixtures";

// 실제 키가 아니라 형식만 맞춘 가짜 값이다.
const GEMINI = `AIza${"A".repeat(35)}`;
const GROQ = `gsk_${"b".repeat(52)}`;
const CLAUDE = `sk-ant-api03-${"c".repeat(40)}`;
const OPENROUTER = `sk-or-v1-${"d".repeat(64)}`;
const confirmedOpenRouterKey = { openRouterFreeBillingConfirmed: true };

describe("detectAiKeyProvider", () => {
  it.each([
    [CLAUDE, ["anthropic"], true],
    [OPENROUTER, ["openrouter"], true],
    [`sk-proj-${"e".repeat(48)}`, ["openai"], true],
    [GROQ, ["groq"], true],
    [GEMINI, ["gemini"], true],
    [`hf_${"f".repeat(34)}`, ["huggingface"], true],
    [`csk-${"g".repeat(40)}`, ["cerebras"], true],
    [`xai-${"h".repeat(60)}`, ["xai"], true],
    [`github_pat_${"i".repeat(70)}`, ["github"], true],
    [`${"0".repeat(32)}.${"Ab".repeat(8)}`, ["zai"], true],
  ] as const)("접두사가 고유한 키는 하나로 확정한다 (%#)", (key, candidates, exact) => {
    expect(detectAiKeyProvider(key)).toEqual({ candidates, exact });
  });

  it("형식이 겹치는 키는 후보를 여러 개 돌려주고 확정하지 않는다", () => {
    expect(detectAiKeyProvider(`sk-${"a1".repeat(16)}`)).toEqual({ candidates: ["deepseek", "openai"], exact: false });
    expect(detectAiKeyProvider(`sk-${"q".repeat(48)}`)).toEqual({ candidates: ["siliconflow", "openai"], exact: false });
    expect(detectAiKeyProvider("A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6")).toEqual({ candidates: ["mistral"], exact: false });
    expect(detectAiKeyProvider("01234567-89ab-cdef-0123-456789abcdef")).toEqual({ candidates: ["sambanova"], exact: false });
    expect(detectAiKeyProvider(`01234567-89ab-cdef-0123-456789abcdef:${"f".repeat(32)}`)).toEqual({ candidates: ["fal"], exact: false });
  });

  it("모르는 형식이나 너무 짧은 값은 후보 없이 돌려준다", () => {
    expect(detectAiKeyProvider("not a key")).toEqual({ candidates: [], exact: false });
    expect(detectAiKeyProvider("abc")).toEqual({ candidates: [], exact: false });
    expect(detectAiKeyProvider("zzzzzzzzzzzzzzzzzzzzzzzzzz-unknown-format")).toEqual({ candidates: [], exact: false });
  });
});

describe("붙여넣기 정리", () => {
  it("따옴표·Bearer를 벗기고 공백이 섞인 값은 키로 보지 않는다", () => {
    expect(normalizePastedAiKey(`"${GROQ}"`)).toBe(GROQ);
    expect(normalizePastedAiKey(`Bearer ${GROQ}`)).toBe(GROQ);
    expect(normalizePastedAiKey("two words here and more")).toBe("");
  });

  it("여러 줄·쉼표·환경 변수 줄을 키 목록으로 나누고 중복을 뺀다", () => {
    const pasted = [
      `GEMINI_API_KEY=${GEMINI}`,
      `export GROQ_API_KEY="${GROQ}"`,
      `${CLAUDE}, ${OPENROUTER}`,
      GEMINI,
      "",
    ].join("\n");
    expect(splitPastedAiKeys(pasted)).toEqual([GEMINI, GROQ, CLAUDE, OPENROUTER]);
  });

  it("값 뒤 메모·주석 줄·Windows·PowerShell·JSON 형식에서도 값만 키로 잡는다", () => {
    const openai = `sk-proj-${"e".repeat(48)}`;
    const pasted = [
      "# 개인 키 모음",
      `GEMINI_API_KEY=${GEMINI} # personal`,
      `$env:GROQ_API_KEY="${GROQ}"`,
      `set "ANTHROPIC_API_KEY=${CLAUDE}"`,
      `  "OPENROUTER_API_KEY": "${OPENROUTER}",`,
      `setx OPENAI_API_KEY "${openai}"`,
    ].join("\n");
    expect(splitPastedAiKeys(pasted)).toEqual([GEMINI, GROQ, CLAUDE, OPENROUTER, openai]);
  });

  it("가린 표기에는 앞뒤 4자만 남긴다", () => {
    expect(maskAiKey(GROQ)).toBe("gsk_…bbbb");
    expect(maskAiKey("short")).toBe("••••");
  });
});

describe("addQuickKey / removeQuickKey", () => {
  it("새 서비스 키는 공식 주소·기본 모델로 연결을 만들고 텍스트 기본 연결로 둔다", () => {
    const { configuration, connectionId, duplicate } = addQuickKey(EMPTY_AI_CONFIGURATION, "gemini", GEMINI, { model: "gemini-3.8-flash" });

    expect(duplicate).toBe(false);
    const normalized = normalizeUserAiConfiguration(configuration);
    const connection = normalized.connections.find((item) => item.id === connectionId);
    expect(connection).toMatchObject({
      label: "Google Gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      textModel: "gemini-3.8-flash",
      costPolicy: "provider-free-tier",
      apiKey: GEMINI,
    });
    expect(normalized.assignments.text).toBe(connectionId);
    expect(quickKeyProviderOf(connection!)).toBe("gemini");
  });

  it("같은 서비스 키를 더 붙이면 그 연결의 키 목록에 쌓이고, 같은 키는 다시 넣지 않는다", () => {
    const first = addQuickKey(EMPTY_AI_CONFIGURATION, "groq", GROQ);
    const secondKey = `gsk_${"z".repeat(52)}`;
    const second = addQuickKey(first.configuration, "groq", secondKey);
    const again = addQuickKey(second.configuration, "groq", secondKey);

    expect(second.connectionId).toBe(first.connectionId);
    expect(again.duplicate).toBe(true);
    const normalized = normalizeUserAiConfiguration(again.configuration);
    expect(normalized.connections).toHaveLength(1);
    expect(normalized.connections[0]?.apiKeys?.map((item) => item.apiKey)).toEqual([GROQ, secondKey]);
  });

  it("유료 키는 비용 청구를 확인했을 때만 자동 경로에서도 쓰도록 켜고, 동의는 그 키의 연결에만 남긴다", () => {
    const withoutConsent = addQuickKey(EMPTY_AI_CONFIGURATION, "anthropic", CLAUDE);
    expect(userAiRoutingSettings(withoutConsent.configuration).allowPaidFallback).toBe(false);
    expect(findQuickKeyConnection(withoutConsent.configuration, "anthropic")?.paidAutoUse).toBeUndefined();

    const withConsent = addQuickKey(EMPTY_AI_CONFIGURATION, "anthropic", CLAUDE, { allowPaid: true });
    expect(userAiRoutingSettings(withConsent.configuration).allowPaidFallback).toBe(true);
    const claude = findQuickKeyConnection(withConsent.configuration, "anthropic");
    expect(claude).toMatchObject({ id: "claude-byok", costPolicy: "user-funded-byok", paidAutoUse: true });

    // 같은 설정에 동의 없이 더한 다른 유료 키에는 동의가 번지지 않는다.
    const deepseek = addQuickKey(withConsent.configuration, "deepseek", `sk-${"d".repeat(32)}`);
    expect(normalizeUserAiConfiguration(deepseek.configuration).connections.find((item) => item.id === deepseek.connectionId)?.paidAutoUse)
      .toBeUndefined();
  });

  it("주소가 같아도 재확인이 필요한 옛 연결이나 이미지 전용 연결에는 키를 붙이지 않고, 텍스트에 쓰일 새 연결을 만든다", () => {
    const legacy = addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", `sk-or-v1-${"0".repeat(64)}`, confirmedOpenRouterKey);
    const migrated = normalizeUserAiConfiguration({
      ...legacy.configuration,
      connections: legacy.configuration.connections.map((item) => ({ ...item, id: "migrated", costPolicy: "unverified" as const })),
      assignments: { ...legacy.configuration.assignments, text: "migrated" },
      routeAssignments: { ...legacy.configuration.routeAssignments!, text: { connectionId: "migrated", apiKeyId: null, modelId: null } },
    });
    expect(findQuickKeyConnection(migrated, "openrouter")).toBeUndefined();

    const added = addQuickKey(migrated, "openrouter", OPENROUTER, confirmedOpenRouterKey);
    expect(added.connectionId).not.toBe("migrated");
    const normalized = normalizeUserAiConfiguration(added.configuration);
    expect(normalized.connections.find((item) => item.id === added.connectionId)?.costPolicy).toBe("openrouter-free");
    // 텍스트에 쓰이지 않던 옛 배정을 새 연결로 바꾼다.
    expect(normalized.assignments.text).toBe(added.connectionId);
    // 이후 같은 서비스 키는 새 연결에 쌓인다.
    expect(findQuickKeyConnection(normalized, "openrouter")?.id).toBe(added.connectionId);
  });

  it("같은 주소에 유료 BYOK로 정해 둔 키를 다시 붙여 넣으면 중복으로 보고, 무료 정책 연결을 새로 만들지 않는다", () => {
    const base = addQuickKey(EMPTY_AI_CONFIGURATION, "gemini", GEMINI);
    // 고급 설정에서 같은 Gemini 주소의 연결을 "사용자 결제 BYOK"로 바꿔 둔 상태.
    const paid = normalizeUserAiConfiguration({
      ...base.configuration,
      connections: base.configuration.connections.map((item) => ({ ...item, costPolicy: "user-funded-byok" as const })),
    });

    const again = addQuickKey(paid, "gemini", GEMINI);
    expect(again.duplicate).toBe(true);
    expect(again.connectionId).toBe(base.connectionId);
    expect(again.configuration).toBe(paid);

    // 다른 새 키는 무료 정책 연결로 따로 등록한다.
    const other = addQuickKey(paid, "gemini", `AIza${"B".repeat(35)}`);
    expect(other.duplicate).toBe(false);
    expect(normalizeUserAiConfiguration(other.configuration).connections.find((item) => item.id === other.connectionId)?.costPolicy)
      .toBe("provider-free-tier");
  });

  it("OpenRouter 무료 빠른 등록은 계정 확인과 무료 모델을 요구하고 기존 키에 확인을 전파하지 않는다", () => {
    expect(() => addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER, { allowPaid: true })).toThrow(/추가 과금|additional charges/iu);
    expect(() => addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER, {
      ...confirmedOpenRouterKey, model: "vendor/model:online:free",
    })).toThrow(/무료 모델|free OpenRouter model/iu);
    const original = addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER, confirmedOpenRouterKey).configuration;
    const legacy = normalizeUserAiConfiguration({
      ...original,
      connections: original.connections.map((entry) => ({
        ...entry, apiKeys: entry.apiKeys?.map((key) => ({ ...key, openRouterFreeBillingConfirmed: undefined })),
      })),
    });
    const replacement = `sk-or-v1-${"2".repeat(64)}`;
    const added = addQuickKey(legacy, "openrouter", replacement, confirmedOpenRouterKey);
    const saved = normalizeUserAiConfiguration(added.configuration);
    expect(saved.connections[0]?.apiKeys?.map((key) => key.openRouterFreeBillingConfirmed === true)).toEqual([false, true]);
    expect(userAiConnectionsForCapability("text", saved)).toHaveLength(0);
    const reviewed = normalizeUserAiConfiguration({ ...saved, connections: saved.connections.map((entry) => ({
      ...entry, apiKeys: entry.apiKeys?.map((key) => key.apiKey === replacement ? { ...key, openRouterPrivacy: TEST_OPENROUTER_PRIVACY } : key),
    })) });
    expect(userAiConnectionsForCapability("text", reviewed).map((route) => route.apiKey)).toEqual([replacement]);
  });

  it("무료 OpenRouter 빠른 등록으로 꺼 둔 유료 BYOK 연결을 다시 켜지 않는다", () => {
    const original = addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER, confirmedOpenRouterKey).configuration;
    const paid = normalizeUserAiConfiguration({
      ...original,
      connections: original.connections.map((entry) => ({ ...entry, enabled: false, costPolicy: "user-funded-byok" as const })),
    });
    expect(() => addQuickKey(paid, "openrouter", OPENROUTER, confirmedOpenRouterKey)).toThrow(/BYOK/u);
    expect(paid.connections[0]?.enabled).toBe(false);
  });

  it.each(["ko", "en", "fr-CA"])("OpenRouter 빠른 등록은 %s에서 실패 원인에 맞는 번역을 반환한다", (lang) => {
    const previous = useI18n.getState().lang;
    const messages = i18nDict[lang === "ko" ? "ko" : "en"];
    const add = (model: string) => addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER, { ...confirmedOpenRouterKey, model });
    try {
      useI18n.setState({ lang });
      expect(() => addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER))
        .toThrow(new Error(messages["shared.aiStatus.settings.openRouterFreeCheckRequired"]));
      expect(() => add("vendor/paid"))
        .toThrow(new Error(messages["shared.aiStatus.settings.openRouterFreeModelRequired"]));
      const original = add("openrouter/free").configuration;
      const paid = normalizeUserAiConfiguration({
        ...original,
        connections: original.connections.map((entry) => ({ ...entry, enabled: false, costPolicy: "user-funded-byok" as const })),
      });
      expect(() => addQuickKey(paid, "openrouter", OPENROUTER, confirmedOpenRouterKey))
        .toThrow(new Error(messages["shared.aiStatus.settings.openRouterPaidConnection"]));
    } finally {
      useI18n.setState({ lang: previous });
    }
  });

  it("텍스트에 쓰이는 기존 배정은 다른 서비스 키를 더해도 그대로 둔다", () => {
    const first = addQuickKey(EMPTY_AI_CONFIGURATION, "groq", GROQ);
    const second = addQuickKey(first.configuration, "gemini", GEMINI);
    expect(normalizeUserAiConfiguration(second.configuration).assignments.text).toBe(first.connectionId);

    // 유료 Claude 연결도 텍스트에 쓰이는 배정이라 그대로 둔다.
    const claude = addQuickKey(EMPTY_AI_CONFIGURATION, "anthropic", CLAUDE, { allowPaid: true });
    const withGemini = addQuickKey(claude.configuration, "gemini", GEMINI);
    expect(normalizeUserAiConfiguration(withGemini.configuration).assignments.text).toBe(claude.connectionId);
  });

  it("텍스트에 쓰이는 연결에 있는 키만 이미 등록한 키로 본다(재확인 필요 연결의 키는 다시 등록할 수 있다)", () => {
    const added = addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER, confirmedOpenRouterKey);
    expect(isQuickKeyRegistered(added.configuration, OPENROUTER)).toBe(true);
    expect(isQuickKeyRegistered(added.configuration, GROQ)).toBe(false);

    const legacy = normalizeUserAiConfiguration({
      ...added.configuration,
      connections: added.configuration.connections.map((item) => ({ ...item, costPolicy: "unverified" as const })),
    });
    expect(isQuickKeyRegistered(legacy, OPENROUTER)).toBe(false);
  });

  it("꺼 둔 같은 키를 다시 붙여 넣으면 새로 만들지 않고 그 키를 다시 켠다", () => {
    const first = addQuickKey(EMPTY_AI_CONFIGURATION, "groq", GROQ);
    const otherKey = `gsk_${"z".repeat(52)}`;
    const second = addQuickKey(first.configuration, "groq", otherKey);
    // 고급 설정에서 첫 키만 꺼 둔 상태.
    const keyOff = normalizeUserAiConfiguration({
      ...second.configuration,
      connections: second.configuration.connections.map((item) => ({
        ...item,
        apiKeys: item.apiKeys?.map((entry) => (entry.id === first.keyId ? { ...entry, enabled: false } : entry)),
      })),
    });
    // 꺼 둔 키는 지금 쓰이지 않으므로 붙여 넣을 때 "이미 등록한 키"로 막지 않는다.
    expect(isQuickKeyRegistered(keyOff, GROQ)).toBe(false);
    expect(isQuickKeyRegistered(keyOff, otherKey)).toBe(true);

    const again = addQuickKey(keyOff, "groq", GROQ);
    expect(again).toMatchObject({ duplicate: false, reenabled: true, connectionId: first.connectionId, keyId: first.keyId });
    const normalized = normalizeUserAiConfiguration(again.configuration);
    expect(normalized.connections).toHaveLength(1);
    expect(normalized.connections[0]?.apiKeys?.map((item) => [item.apiKey, item.enabled])).toEqual([[GROQ, true], [otherKey, true]]);
    expect(isQuickKeyRegistered(again.configuration, GROQ)).toBe(true);
  });

  it("연결을 통째로 꺼 둔 키도 다시 붙이면 그 연결을 다시 켜고, 비용 정책은 그대로 두며 텍스트 배정을 되살린다", () => {
    const base = addQuickKey(EMPTY_AI_CONFIGURATION, "gemini", GEMINI);
    const off = normalizeUserAiConfiguration({
      ...base.configuration,
      connections: base.configuration.connections.map((item) => ({ ...item, enabled: false, costPolicy: "user-funded-byok" as const })),
      assignments: { ...base.configuration.assignments, text: null },
      routeAssignments: { ...base.configuration.routeAssignments!, text: null },
    });
    expect(isQuickKeyRegistered(off, GEMINI)).toBe(false);

    const revived = addQuickKey(off, "gemini", GEMINI);
    expect(revived).toMatchObject({ duplicate: false, reenabled: true, connectionId: base.connectionId });
    const normalized = normalizeUserAiConfiguration(revived.configuration);
    expect(normalized.connections).toHaveLength(1);
    // 사용자가 정해 둔 유료 BYOK 정책은 바꾸지 않는다.
    expect(normalized.connections[0]).toMatchObject({ enabled: true, costPolicy: "user-funded-byok" });
    expect(normalized.assignments.text).toBe(base.connectionId);
  });

  it("동의한 유료 키는 동의하지 않은 같은 서비스 연결(AI 보조 카드의 키 등)에 섞지 않고 그 키만 든 연결로 둔다", () => {
    // 비용 동의 없이 연결한 Claude 키(대화상자 전용).
    const dialogOnly = addQuickKey(EMPTY_AI_CONFIGURATION, "anthropic", CLAUDE);
    const consentedKey = `sk-ant-api03-${"q".repeat(40)}`;
    const consented = addQuickKey(dialogOnly.configuration, "anthropic", consentedKey, { allowPaid: true });

    expect(consented.connectionId).not.toBe(dialogOnly.connectionId);
    const normalized = normalizeUserAiConfiguration(consented.configuration);
    const dialog = normalized.connections.find((item) => item.id === dialogOnly.connectionId);
    expect(dialog?.paidAutoUse).toBeUndefined();
    expect(dialog?.apiKeys?.map((item) => item.apiKey)).toEqual([CLAUDE]);
    expect(normalized.connections.find((item) => item.id === consented.connectionId)).toMatchObject({ paidAutoUse: true, apiKey: consentedKey });
    // 자동 경로에서 먼저 쓰는 유료 키는 이번에 동의한 키 하나뿐이다(대화상자용 키는 비용이 생기지 않는다).
    expect(userAiPersonalFirstConnectionsForCapability("text", normalized).map((route) => route.apiKey)).toEqual([consentedKey]);

    // 이미 동의한 연결이 있으면 그 연결의 키 목록에 쌓는다.
    const third = addQuickKey(consented.configuration, "anthropic", `sk-ant-api03-${"r".repeat(40)}`, { allowPaid: true });
    expect(third.connectionId).toBe(consented.connectionId);
  });

  it("동의하지 않은 연결에서 꺼 둔 유료 키를 동의와 함께 다시 붙이면, 같은 연결의 다른 키는 그대로 두고 그 키만 따로 켠다", () => {
    const openaiA = `sk-proj-${"a".repeat(48)}`;
    const openaiB = `sk-proj-${"b".repeat(48)}`;
    const first = addQuickKey(EMPTY_AI_CONFIGURATION, "openai", openaiA, { allowPaid: true });
    const both = addQuickKey(first.configuration, "openai", openaiB, { allowPaid: true });
    // 사용자가 B 키를 끄고, 유료 키 자동 사용도 꺼 두었다(동의 철회).
    const optedOut = normalizeUserAiConfiguration({
      ...both.configuration,
      connections: both.configuration.connections.map((item) => ({
        ...item,
        paidAutoUse: false,
        apiKeys: item.apiKeys?.map((entry) => (entry.apiKey === openaiB ? { ...entry, enabled: false } : entry)),
      })),
      routing: { ...userAiRoutingSettings(both.configuration), allowPaidFallback: false, preferPaidKeys: false },
    });

    const revived = addQuickKey(optedOut, "openai", openaiB, { allowPaid: true });
    expect(revived.connectionId).not.toBe(first.connectionId);
    const normalized = normalizeUserAiConfiguration(revived.configuration);
    const old = normalized.connections.find((item) => item.id === first.connectionId);
    expect(old?.paidAutoUse).toBeUndefined();
    expect(old?.apiKeys?.map((item) => item.apiKey)).toEqual([openaiA]);
    expect(userAiPersonalFirstConnectionsForCapability("text", normalized).map((route) => route.apiKey)).toEqual([openaiB]);
  });

  it("켜진 마지막 키를 지워도 꺼 둔 키는 잃지 않고, 그 연결을 꺼 둔 채로 남긴다", () => {
    const first = addQuickKey(EMPTY_AI_CONFIGURATION, "groq", GROQ);
    const offKey = `gsk_${"x".repeat(52)}`;
    const second = addQuickKey(first.configuration, "groq", offKey);
    const withOffKey = normalizeUserAiConfiguration({
      ...second.configuration,
      connections: second.configuration.connections.map((item) => ({
        ...item,
        apiKeys: item.apiKeys?.map((entry) => (entry.apiKey === offKey ? { ...entry, enabled: false } : entry)),
      })),
    });

    const removed = normalizeUserAiConfiguration(removeQuickKey(withOffKey, first.connectionId, first.keyId));
    expect(removed.connections).toHaveLength(1);
    expect(removed.connections[0]).toMatchObject({ enabled: false });
    expect(removed.connections[0]?.apiKeys?.map((item) => item.apiKey)).toEqual([offKey]);
    // 꺼 둔 연결이라 어떤 경로에도 쓰이지 않는다. 그 키를 다시 붙이면 다시 켠다.
    expect(userAiPersonalFirstConnectionsForCapability("text", removed)).toEqual([]);
    expect(addQuickKey(removed, "groq", offKey)).toMatchObject({ reenabled: true, connectionId: first.connectionId });
  });

  describe("켜진 마지막 키를 지운 뒤 같은 서비스 키를 붙여도 사용자가 꺼 둔 키는 쓰이지 않는다", () => {
    const K2 = `gsk_${"x".repeat(52)}`;
    const K3 = `gsk_${"w".repeat(52)}`;

    /** keys를 한 연결에 차례로 등록하고, offKeys는 고급 설정에서 키마다 꺼 둔 상태로 만든다. */
    function registered(
      provider: "groq" | "openai",
      keys: readonly string[],
      offKeys: readonly string[],
      allowPaid = false,
    ) {
      let configuration = EMPTY_AI_CONFIGURATION;
      for (const key of keys) configuration = addQuickKey(configuration, provider, key, { allowPaid }).configuration;
      const connection = configuration.connections[0];
      if (!connection) throw new Error("연결이 없어요.");
      return {
        connectionId: connection.id,
        keyIdOf: (key: string) => connection.apiKeys?.find((item) => item.apiKey === key)?.id ?? "",
        configuration: normalizeUserAiConfiguration({
          ...configuration,
          connections: configuration.connections.map((item) => ({
            ...item,
            apiKeys: item.apiKeys?.map((entry) => (offKeys.includes(entry.apiKey) ? { ...entry, enabled: false } : entry)),
          })),
        }),
      };
    }

    const textKeys = (configuration: Parameters<typeof normalizeUserAiConfiguration>[0]) => {
      const normalized = normalizeUserAiConfiguration(configuration);
      return {
        routes: userAiConnectionsForCapability("text", normalized).map((route) => route.apiKey),
        first: userAiPersonalFirstConnectionsForCapability("text", normalized).map((route) => route.apiKey),
      };
    };

    it("(무료) 지운 키를 다시 등록하거나 새 키를 붙이면, 붙인 키만 켜지고 꺼 둔 키는 꺼진 채로 남는다", () => {
      const groq = registered("groq", [GROQ, K2], [K2]);
      const removed = removeQuickKey(groq.configuration, groq.connectionId, groq.keyIdOf(GROQ));

      for (const pasted of [GROQ, K3]) {
        const added = addQuickKey(removed, "groq", pasted);
        expect(added.connectionId).toBe(groq.connectionId);
        expect(textKeys(added.configuration)).toEqual({ routes: [pasted], first: [pasted] });
        const kept = normalizeUserAiConfiguration(added.configuration).connections[0]?.apiKeys;
        expect(kept?.find((item) => item.apiKey === K2)?.enabled).toBe(false);
      }
    });

    it("(유료) 동의한 연결에서 지운 뒤 새 키를 동의와 함께 붙이면 그 키만 먼저 쓰고, 꺼 둔 키에는 청구되지 않는다", () => {
      const openaiA = `sk-proj-${"a".repeat(48)}`;
      const openaiB = `sk-proj-${"b".repeat(48)}`;
      const openaiC = `sk-proj-${"c".repeat(48)}`;
      const openai = registered("openai", [openaiA, openaiB], [openaiB], true);
      const removed = removeQuickKey(openai.configuration, openai.connectionId, openai.keyIdOf(openaiA));

      const added = addQuickKey(removed, "openai", openaiC, { allowPaid: true });
      expect(textKeys(added.configuration)).toEqual({ routes: [openaiC], first: [openaiC] });
    });

    it("꺼 둔 다른 키를 다시 붙이면 그 키만 켜진다", () => {
      const groq = registered("groq", [GROQ, K2, K3], [K2, K3]);
      const removed = removeQuickKey(groq.configuration, groq.connectionId, groq.keyIdOf(GROQ));

      const revived = addQuickKey(removed, "groq", K3);
      expect(revived).toMatchObject({ reenabled: true, connectionId: groq.connectionId });
      expect(textKeys(revived.configuration)).toEqual({ routes: [K3], first: [K3] });
    });

    it("연결을 끄지 않고 키만 꺼 둔 연결에 새 키를 붙이면 다른 키의 켜짐 상태는 그대로 둔다", () => {
      const groq = registered("groq", [GROQ, K2], [K2]);

      const added = addQuickKey(groq.configuration, "groq", K3);
      expect(textKeys(added.configuration).routes).toEqual([GROQ, K3]);
    });
  });

  describe("꺼 둔 연결을 키 등록으로 다시 켤 때 기능 배정이 고정한 키", () => {
    const K2 = `gsk_${"x".repeat(52)}`;

    /** keys를 한 연결에 등록하고, "하나만 고정"으로 텍스트를 pinnedKey에 고정한 뒤 연결을 끈다(고급 설정의 연결 활성 해제). */
    function pinnedAndSwitchedOff(provider: "groq" | "openai", keys: readonly string[], pinnedKey: string, allowPaid = false) {
      let configuration = EMPTY_AI_CONFIGURATION;
      for (const key of keys) configuration = addQuickKey(configuration, provider, key, { allowPaid }).configuration;
      const connection = configuration.connections[0];
      const pinnedKeyId = connection?.apiKeys?.find((item) => item.apiKey === pinnedKey)?.id;
      if (!connection || !pinnedKeyId) throw new Error("고정할 키가 없어요.");
      return normalizeUserAiConfiguration({
        ...configuration,
        connections: configuration.connections.map((item) => ({ ...item, enabled: false })),
        assignments: { ...configuration.assignments, text: connection.id },
        routeAssignments: {
          ...configuration.routeAssignments!,
          text: { connectionId: connection.id, apiKeyId: pinnedKeyId, modelId: "text-1" },
        },
        routing: { ...userAiRoutingSettings(configuration), mode: "manual" },
      });
    }

    const pinnedRouteKeys = (configuration: Parameters<typeof normalizeUserAiConfiguration>[0]) =>
      userAiConnectionsForCapability("text", normalizeUserAiConfiguration(configuration)).map((route) => route.apiKey);

    it("새 키를 붙이면 꺼진 키에 걸린 고정을 풀고 붙인 키를 쓴다(보관함 검증이 설정을 거부하지 않는다)", () => {
      const added = addQuickKey(pinnedAndSwitchedOff("groq", [GROQ], GROQ), "groq", K2);
      expect(added.configuration.routeAssignments?.text).toMatchObject({ apiKeyId: null, modelId: "text-1" });
      expect(pinnedRouteKeys(added.configuration)).toEqual([K2]);
    });

    it("고정하지 않은 꺼진 키를 다시 붙이면 고정했던 키는 꺼지고 고정 경로는 다시 붙인 키를 쓴다", () => {
      const revived = addQuickKey(pinnedAndSwitchedOff("groq", [GROQ, K2], K2), "groq", GROQ);
      expect(revived.reenabled).toBe(true);
      expect(pinnedRouteKeys(revived.configuration)).toEqual([GROQ]);
    });

    it("동의한 유료 연결을 고정해 둔 채 꺼 두었다가 새 유료 키를 동의와 함께 붙여도 등록되고, 고정 경로가 그 키를 쓴다", () => {
      const openaiA = `sk-proj-${"a".repeat(48)}`;
      const openaiC = `sk-proj-${"c".repeat(48)}`;
      const added = addQuickKey(pinnedAndSwitchedOff("openai", [openaiA], openaiA, true), "openai", openaiC, { allowPaid: true });
      expect(pinnedRouteKeys(added.configuration)).toEqual([openaiC]);
    });
  });

  it("키를 지운 뒤 더한 키는 남은 키와 이름·ID가 겹치지 않는 다음 번호를 받는다", () => {
    const first = addQuickKey(EMPTY_AI_CONFIGURATION, "groq", GROQ);
    const second = addQuickKey(first.configuration, "groq", `gsk_${"y".repeat(52)}`);
    const removed = removeQuickKey(second.configuration, first.connectionId, first.keyId);
    const third = addQuickKey(removed, "groq", `gsk_${"z".repeat(52)}`);

    const keys = normalizeUserAiConfiguration(third.configuration).connections[0]?.apiKeys;
    expect(keys?.map((item) => [item.id, item.label])).toEqual([["key-2", "키 2"], ["key-3", "키 3"]]);
    expect(third.keyId).toBe("key-3");
  });

  it("마지막 키를 지우면 연결과 그 연결을 가리키던 배정도 함께 지운다", () => {
    const added = addQuickKey(EMPTY_AI_CONFIGURATION, "openrouter", OPENROUTER, confirmedOpenRouterKey);
    const removed = removeQuickKey(added.configuration, added.connectionId, added.keyId);

    const normalized = normalizeUserAiConfiguration(removed);
    expect(normalized.connections).toHaveLength(0);
    expect(normalized.assignments.text).toBeNull();
    expect(normalized.routeAssignments?.text).toBeNull();
  });

  it("키가 남아 있으면 연결은 두고 그 키만 지운다", () => {
    const first = addQuickKey(EMPTY_AI_CONFIGURATION, "groq", GROQ);
    const second = addQuickKey(first.configuration, "groq", `gsk_${"y".repeat(52)}`);
    const removed = removeQuickKey(second.configuration, second.connectionId, first.keyId);

    const normalized = normalizeUserAiConfiguration(removed);
    expect(normalized.connections[0]?.apiKeys?.map((item) => item.id)).toEqual([second.keyId]);
  });
});

describe("chooseQuickKeyModel", () => {
  it("모델 목록에서 선호 순서대로 처음 있는 모델을 고르고, 목록이 없으면 기본 모델을 쓴다", () => {
    expect(chooseQuickKeyModel("openai", ["gpt-4o-mini", "gpt-4.1-mini"])).toBe("gpt-4.1-mini");
    expect(chooseQuickKeyModel("gemini", ["models/gemini-2.5-flash"])).toBe("gemini-2.5-flash");
    expect(chooseQuickKeyModel("groq", null)).toBe("openai/gpt-oss-120b");
  });

  it("무료 정책이 모델을 묶어 둔 서비스는 목록과 상관없이 정해진 모델을 쓴다", () => {
    expect(chooseQuickKeyModel("zai", ["glm-5.1", "glm-4.7-flash"])).toBe("glm-4.7-flash");
    expect(chooseQuickKeyModel("openrouter", ["some/paid-model"])).toBe("openrouter/free");
  });
});
