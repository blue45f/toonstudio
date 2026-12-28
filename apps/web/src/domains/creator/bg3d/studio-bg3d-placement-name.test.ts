import { afterEach, describe, expect, it } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { studioBg3dPlacementName } from "./studio-bg3d-import-source-binding";
import { potteryWheel } from "./studio-bg3d-pottery-wheel";
import { STUDIO_BG3D_REVIEWED_PROPS } from "./studio-bg3d-reviewed-prop-catalog";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const initialLang = useI18n.getState().lang;
afterEach(() => { useI18n.setState({ lang: initialLang }); });

describe("검수 원본을 새로 배치할 때의 표시 이름", () => {
  it.each([
    ["eunha", "은하", "Eunha"],
    ["rooftop", "바람 부는 옥상", "Breezy rooftop"],
    ["linden-stool", "청자빛 스툴", "Sage stool"],
  ] as const)("%s의 기기별 파일명과 카탈로그에서 지정한 기본 ID만 현재 언어의 이름으로 표시한다", (model, ko, en) => {
    for (const profile of ["desktop", "mobile"] as const) {
      const entry = webtoonStageModel(model, profile);
      const source = { source: "local-library", hash: "sha256:" + entry.sha256, byteSize: entry.byteLength } as const;
      const stem = model + "-" + profile;
      useI18n.setState({ lang: "ko" });
      expect(studioBg3dPlacementName("private", stem, source)).toBe(ko);
      expect(studioBg3dPlacementName("private", entry.id, source)).toBe(ko);
      expect(studioBg3dPlacementName("private", "내가 지은 이름", source)).toBe("내가 지은 이름");
      useI18n.setState({ lang: "en" });
      expect(studioBg3dPlacementName("private", stem, { ...source, source: "upload" })).toBe(en);
    }
  });

  it("동명 파일과 크기·출처가 다른 첨부, 신규 선택이 보류된 원본의 표시명을 유지한다", () => {
    const actor = webtoonStageModel("eunha", "mobile");
    const held = STUDIO_STAGE_TRIPO_SET_PACK.find(item => item.id === "tripo-stage-convenience-store");
    if (!held) throw new Error("선택 보류 원본이 없습니다.");
    const source = { source: "local-library", hash: "sha256:" + actor.sha256, byteSize: actor.byteLength } as const;
    for (const change of [
      { hash: "sha256:" + "a".repeat(64) }, { byteSize: source.byteSize + 1 }, { source: "bundled" },
    ] as const) {
      expect(studioBg3dPlacementName("private", "eunha-mobile", { ...source, ...change })).toBe("eunha-mobile");
    }
    expect(studioBg3dPlacementName("private", "eunha-desktop", source)).toBe("eunha-desktop");
    expect(studioBg3dPlacementName("private", held.id, {
      source: "local-library", hash: "sha256:" + held.sha256, byteSize: held.byteLength,
    })).toBe(held.id);
  });

  it("번들 소품은 등록된 ID·해시·크기·기본 이름이 일치해야만 검수명을 쓴다", () => {
    const asset = STUDIO_BG3D_REVIEWED_PROPS.find(item => item.fileName === "study-desk-desktop.glb");
    if (!asset) throw new Error("책상 원본이 없습니다.");
    const source = { source: "bundled", hash: asset.sha256, byteSize: asset.byteSize } as const;
    const stem = "study-desk-desktop";
    expect(studioBg3dPlacementName(asset.id, stem, source)).toBe("원목 서랍 책상");
    expect(studioBg3dPlacementName("private", stem, source)).toBe(stem);
    expect(studioBg3dPlacementName(asset.id, stem, { ...source, byteSize: asset.byteSize + 1 })).toBe(stem);
    expect(studioBg3dPlacementName(asset.id, stem, { ...source, hash: "sha256:" + "b".repeat(64) })).toBe(stem);
    expect(studioBg3dPlacementName(asset.id, "아빠 책상", source)).toBe("아빠 책상");
    expect(studioBg3dPlacementName("private", stem, { ...source, source: "local-library" })).toBe("원목 서랍 책상");
  });

  it("번들과 장면 소품에 함께 등록된 물레는 같은 번역을 쓴다", () => {
    const { id, sha256: hash, byteSize } = potteryWheel;
    const source = { source: "bundled", hash, byteSize } as const;
    useI18n.setState({ lang: "ko" });
    expect(studioBg3dPlacementName(id, "pottery-wheel", source)).toBe("탁상형 도예 물레");
    useI18n.setState({ lang: "en" });
    expect(studioBg3dPlacementName(id, "pottery-wheel", source)).toBe("Mini Electric Pottery Wheel");
  });

  it("VRM의 원본과 동일한 첨부도 새 선택이 허용된 배역만 표시명을 쓴다", () => {
    const lead = findStudioStageActorCatalogEntry("stage-vrm-lumi");
    const hidden = findStudioStageActorCatalogEntry("stage-vrm-erika");
    if (!lead || !hidden) throw new Error("검수 대상 VRM이 없습니다.");
    useI18n.setState({ lang: "ko" });
    expect(studioBg3dPlacementName("private", "sample", {
      source: "local-library", hash: "sha256:" + lead.sha256, byteSize: lead.byteLength,
    })).toBe(lead.labelKo);
    expect(studioBg3dPlacementName("private", hidden.id, {
      source: "local-library", hash: "sha256:" + hidden.sha256, byteSize: hidden.byteLength,
    })).toBe(hidden.id);
  });
});
