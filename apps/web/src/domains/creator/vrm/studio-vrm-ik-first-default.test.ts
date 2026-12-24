import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const stateSource = readFileSync(new URL("./useStudioVrmPoserState.ts", import.meta.url), "utf8");
const jointTextSource = readFileSync(new URL("./studio-vrm-joint-i18n.ts", import.meta.url), "utf8");
const rigTextSource = readFileSync(new URL("./studio-vrm-rig-assist-i18n.ts", import.meta.url), "utf8");
const rigAssistSource = readFileSync(new URL("./StudioVrmRigAssistPanel.tsx", import.meta.url), "utf8");

describe("셰이퍼 1단계 — IK 우선 기본 동선", () => {
  it("opens the poser with full-body IK assistance and foot planting on by default", () => {
    expect(stateSource).toContain("const [fullBodyIkEnabled, setFullBodyIkEnabled] = useState(true);");
    expect(stateSource).toContain("const [footPlantEnabled, setFootPlantEnabled] = useState(true);");
  });

  it("keeps the rig joint profile default pinned to neutral", () => {
    expect(stateSource).toContain(
      "const [rigJointProfile, setRigJointProfile] = useState<StudioVrmRigProfileId>(\"neutral\");",
    );
  });

  it("demotes FK rotation handles to fine-tuning labels instead of primary rotation", () => {
    expect(jointTextSource).toContain('"studio.vrmJoint.handle.rotation": "{joint} 관절 미세 조정"');
    expect(jointTextSource).toContain('"studio.vrmJoint.handle.rotation": "{joint}: fine-tune the joint"');
    expect(jointTextSource).not.toContain("끌어서 회전");
  });

  it("exposes the IK-first toggles in the rig assist panel so users can turn them off", () => {
    for (const [key, text] of [
      ["wholeBody", "전신 IK 보조"], ["plantFeet", "양발 바닥 고정"], ["plantFeetHint", "손·발 편집 중 두 발을 동시 제약"],
    ]) {
      expect(rigAssistSource).toContain(`t("studio.vrmRigAssist.${key}")`);
      expect(rigTextSource).toContain(`"studio.vrmRigAssist.${key}": "${text}"`);
    }
  });
});
