import { describe, expect, it, vi } from "vitest";
import { buildLocalCharacterVoiceHonorificAudit, classifyKoreanHonorificRegister, runCharacterVoiceHonorificAuditor } from "./ai-character-voice-honorific-auditor";

describe("modern 오다 and archaic honorific suffix distinction", () => {
  it.each(["손님이 옵니다.", "저는 내일 돌아옵니다.", "차가 들어옵니다.", "친구를 데려옵니다.", "바람이 불어옵니다."])("classifies modern polite 오다 inflections", line => {
    expect(classifyKoreanHonorificRegister(line, "hasipsio")).toBe("hasipsio");
  });
  it.each(["왕께 아뢰옵니다.", "삼가 인사드리옵니다.", "비급을 찾았사옵니다.", "신이 하옵니다."])("preserves explicit archaic endings", line => {
    expect(classifyKoreanHonorificRegister(line, "sageuk")).toBe("sageuk");
  });
  it("does not force ambiguous endings into critical mismatch and still detects a later real register change", () => {
    expect(classifyKoreanHonorificRegister("사옵니다.")).toBe("neutral");
    expect(classifyKoreanHonorificRegister("받옵니다.")).toBe("neutral");
    expect(classifyKoreanHonorificRegister("손님이 옵니다. 저도 돌아옵니다.", "hasipsio")).toBe("hasipsio");
    expect(classifyKoreanHonorificRegister("손님이 옵니다. 같이 가요?", "hasipsio")).toBe("haeyo");
    expect(classifyKoreanHonorificRegister("손님이 옵니다. 왕께 아뢰옵니다.", "hasipsio")).toBe("sageuk");
  });
  it("does not inject false deterministic hard violations into a valid mocked provider response", async () => {
    const input = {
      characters: [
        { id: "a", name: "A", voiceSignatureKo: "격식 높임", defaultRegister: "hasipsio" as const },
        { id: "b", name: "B", voiceSignatureKo: "격식 높임", defaultRegister: "hasipsio" as const },
      ],
      relationMatrix: [{ speakerId: "a", listenerId: "b", expectedRegister: "hasipsio" as const, relationLabelKo: "동료" }],
      dialogueCuts: ["손님이 옵니다.", "저는 내일 돌아옵니다.", "왕께 아뢰옵니다.", "받옵니다."].map((line, i) => ({ cutNumber: i + 1, speakerId: "a", listenerId: "b", line })),
    };
    const local = buildLocalCharacterVoiceHonorificAudit(input);
    expect(local.violations.filter(v => v.issueKind === "honorific-mismatch").map(v => v.cutNumber)).toEqual([3]);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...local, violations: [] }) } }] }), { status: 200 }));
    const result = await runCharacterVoiceHonorificAuditor(input, { env: { OPENAI_API_KEY: "fixture-not-a-key" }, preferredOrder: ["openai"], fetchImpl });
    expect(result.providerUsed).toBe("openai");
    expect(result.data.violations.filter(v => v.issueKind === "honorific-mismatch").map(v => v.cutNumber)).toEqual([3]);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
