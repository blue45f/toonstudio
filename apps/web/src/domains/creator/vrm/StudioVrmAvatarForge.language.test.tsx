// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AVATAR_FORGE_PRESETS, AVATAR_FORGE_SEMANTIC_FACE_MORPH_IDS, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { avatarForgeNameNow } from "./studio-vrm-avatar-forge-names-i18n";
import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import { inspectStudioVrmSemanticFaceMorphProfile } from "./studio-vrm-semantic-face-morph";
import { StudioVrmAvatarForgePanel } from "./StudioVrmAvatarForgePanel";
import { describeStudioVrmAvatarForgeState } from "./StudioVrmAvatarForgePreview";
import { studioVrmAvatarReferenceCatalogueDiagnosticMessage } from "./useStudioVrmAvatarReferenceCatalogue";

import type { VRM } from "@pixiv/three-vrm";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("en");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

/** 모든 얼굴 모양 항목이 목록에 나오는 모델. */
function modelWithFaceMorphs(): VRM {
  const names = ["eyeSizeBig", "eyeSpacingWide", "eyeTiltUp", "irisBig", "noseHigh", "noseWide", "mouthWide", "lipFull", "earBig"];
  const scene = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial());
  mesh.morphTargetDictionary = Object.fromEntries(names.map((name, index) => [name, index]));
  mesh.morphTargetInfluences = names.map(() => 0);
  scene.add(mesh);
  return { scene } as unknown as VRM;
}

/** 새 VRM 구역과 숫자 조절기는 각자의 시험이 본다. */
function ownHangul(root: Element): string[] {
  const copy = root.cloneNode(true) as Element;
  copy.querySelectorAll("[data-studio-vrm-generate]").forEach((node) => node.remove());
  copy.querySelectorAll("[data-forge-range-control]").forEach((node) => {
    const label = node.querySelector("p");
    if (label) node.replaceChildren(label);
  });
  return hangulTexts(copy);
}

describe("아바타 조형의 언어", () => {
  it("네 단계가 모두 고른 언어로 나온다", () => {
    const profile = inspectStudioVrmSemanticFaceMorphProfile(modelWithFaceMorphs());
    const view = (style: "comma" | "wavy", ready: boolean) => (
      <StudioVrmAvatarForgePanel
        state={{ ...createAvatarForgeState("wave-diva"), hair: { ...createAvatarForgeState("wave-diva").hair, style } }}
        detectedOriginalHairCount={ready ? 2 : 0}
        semanticFaceMorphProfile={ready ? profile : { ...profile, status: "unavailable", controls: [] }}
        onChange={vi.fn()}
      />
    );
    const { container, rerender } = render(view("wavy", true));
    fireEvent.click(screen.getByRole("button", { name: "Fine edit" }));
    for (const ready of [true, false]) {
      rerender(view(ready ? "wavy" : "comma", ready));
      for (const tab of ["Style", "Body", "Hair", "Face"]) {
        fireEvent.click(screen.getByRole("tab", { name: tab }));
        expect(ownHangul(container), `${tab} ${ready}`).toEqual([]);
        expect(container.innerHTML, `${tab} ${ready}`).not.toContain("studio.vrm");
      }
    }
  });

  it("보이는 이름과 한국어 이름, id로 모두 찾는다", () => {
    render(<StudioVrmAvatarForgePanel state={createAvatarForgeState()} onChange={vi.fn()} />);
    const search = screen.getByRole("searchbox", { name: "Search avatar styles" });
    for (const query of ["cherry blossom", "벚꽃", "sakura-bun"]) {
      fireEvent.change(search, { target: { value: query } });
      expect(screen.getByText("Styles: 1")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Apply style Cherry blossom bun: A pink-toned updo" })).toBeTruthy();
    }
  });

  it("얼굴 모양 항목의 한국어가 모델 검사 결과의 이름과 같다", () => {
    setTestLanguage("ko");
    const { controls } = inspectStudioVrmSemanticFaceMorphProfile(modelWithFaceMorphs());
    expect(controls.map(({ id }) => id)).toEqual([...AVATAR_FORGE_SEMANTIC_FACE_MORPH_IDS]);
    for (const { id, label, hint } of controls) {
      expect(avatarForgeNameNow(`faceMorph.${id}.label`)).toBe(label);
      expect(avatarForgeNameNow(`faceMorph.${id}.hint`)).toBe(hint);
    }
  });

  it("짧은 커트의 앞머리 요약과 불러오기 안내도 지금 언어로 만든다", () => {
    const state = createAvatarForgeState("natural-short");
    const comma = { ...state, hair: { ...state.hair, style: "comma" as const, bangStyle: "side-swept" as const } };
    const english = AVATAR_FORGE_PRESETS.map((preset) => describeStudioVrmAvatarForgeState(preset.state));
    expect(JSON.stringify([...english, describeStudioVrmAvatarForgeState(comma)])).not.toMatch(/[가-힣]|studio\.vrm/u);
    expect(studioVrmAvatarReferenceCatalogueDiagnosticMessage("network")).toContain("network connection");
    setTestLanguage("ko");
    expect(describeStudioVrmAvatarForgeState(comma).hair).toBe("쉼표 가르마");
  });
});
