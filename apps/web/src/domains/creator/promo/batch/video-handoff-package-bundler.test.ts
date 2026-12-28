import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { ExportRightsGateBlockedError } from "../../export/studio-export-rights-gate";
import { emptyPromoProject, type PromoProject } from "../promo-model";
import {
  buildCmx3600Edl,
  buildDialogueLinesCsv,
  buildScreenplayFountain,
  buildVideoHandoffPackageFiles,
  buildVideoHandoffPackageZip,
  extractProjectKeyframeAssets,
} from "./video-handoff-package-bundler";

import type { PromoTranslationBundle } from "../promo-translation-drafts";

const PNG = "data:image/png;base64,aGVsbG8=";

function sampleProject(): PromoProject {
  return {
    ...emptyPromoProject(),
    title: "Rainy Rooftop",
    synopsis: "두 주인공의 재회 예고편",
    cta: "지금 감상하기",
    ratio: "9:16",
    seconds: 15,
    panels: [
      { id: "cut-1", src: PNG, description: "빗방울이 떨어지는 옥상", caption: "=위험 수식 테스트", motion: "impact", fit: "contain", weight: 1, effect: "rain" },
      { id: "cut-2", src: PNG, description: "시선이 마주치는 순간", caption: "다시 만났어", motion: "push-in", fit: "contain", weight: 1 },
    ],
    audio: { src: "data:audio/wav;base64,UklGRg==", volume: 0.3 },
  };
}

function translationBundle(): PromoTranslationBundle {
  return {
    documentId: "doc-1",
    revision: 1,
    rows: [{ pageId: "p1", elementId: "e1", source: "다시 만났어" }],
    drafts: [
      { id: "d1", pageId: "p1", elementId: "e1", source: "다시 만났어", locale: "en", text: "We met again", approved: true, updatedAt: "2026-12-28T00:00:00Z" },
    ],
  };
}

describe("video-handoff-package-bundler", () => {
  it("Fountain 대본, 수식 방어 대사 CSV, CMX 3600 EDL을 표준 형식으로 생성한다", () => {
    const project = sampleProject();
    const fountain = buildScreenplayFountain(project);
    expect(fountain).toContain("Title: Rainy Rooftop");
    expect(fountain).toContain("INT. CUT 01 -");
    expect(fountain).toContain("빗방울이 떨어지는 옥상");
    expect(fountain).toContain("INT. ENDING CARD - CTA");

    const csv = buildDialogueLinesCsv(project);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험 수식 테스트");

    const edl = buildCmx3600Edl(project);
    expect(edl).toContain("TITLE: Rainy Rooftop");
    expect(edl).toContain("FCM: NON-DROP FRAME");
    expect(edl).toContain("001  AX       V     C");
    expect(edl).toContain("* FROM CLIP NAME: ending-cta-card");
    expect(edl).toContain("* FROM CLIP NAME: bgm-track");
  });

  it("샷리스트 CSV/JSON·다국어 자막·3D 프리비즈 참조·빈 권리 메타데이터 안내를 포함한 ZIP을 조립한다", async () => {
    const project = sampleProject();
    const packed = await buildVideoHandoffPackageZip(project, {
      locales: ["ko", "en"],
      translationBundle: translationBundle(),
      previsRef: { sceneId: "rooftop-01", glbFileName: "rooftop.glb" },
      keyframes: [{ panelId: "cut-1", pngBytes: new Uint8Array([137, 80, 78, 71]) }],
    });
    const unzipped = unzipSync(packed.zipBytes);
    const decode = (name: string) => new TextDecoder().decode(unzipped[name]);

    expect(unzipped["script/screenplay.fountain"]).toBeTruthy();
    expect(unzipped["script/dialogue-lines.csv"]).toBeTruthy();
    expect(decode("shotlist/shotlist.csv")).toContain("SH01");
    expect(decode("shotlist/shotlist.json")).toContain("dialoguePacingHint");
    expect(decode("timeline/markers.edl")).toContain("FCM: NON-DROP FRAME");
    expect(decode("timeline/project-handoff.json")).toContain("toonstudio.video-handoff");
    expect(decode("subtitles/captions.ko.srt")).toContain("다시 만났어");
    expect(decode("subtitles/captions.en.srt")).toContain("We met again");
    expect(decode("previs-3d/camera-reference.json")).toContain("rooftop.glb");
    expect(unzipped["animatic/keyframes/cut-1.png"]).toEqual(new Uint8Array([137, 80, 78, 71]));

    const rights = JSON.parse(decode("rights-manifest.json")) as { decision: string; metadataStatus: string; emptyNoticeKo: string };
    expect(rights.decision).toBe("allow");
    expect(rights.metadataStatus).toBe("empty");
    expect(rights.emptyNoticeKo).toContain("통과로 간주하지 않음");
  });

  it("상업 출고 모드에서 비상업/미확인 소재가 있으면 fail-closed 차단하고 개인 백업 확인 후 허용한다", async () => {
    const project = sampleProject();
    const restricted = {
      assetId: "bg-nc",
      name: "외부 배경",
      licenseCode: "CC-BY-NC",
      commercialAllowed: false,
      verified: true,
    };

    const preview = buildVideoHandoffPackageFiles(project, {
      rightsMode: "commercial",
      rightsAssets: [restricted],
    });
    expect(preview.rightsGate.decision).toBe("block");

    await expect(
      buildVideoHandoffPackageZip(project, {
        rightsMode: "commercial",
        rightsAssets: [restricted],
        enforceRightsGate: true,
      }),
    ).rejects.toBeInstanceOf(ExportRightsGateBlockedError);

    await expect(
      buildVideoHandoffPackageZip(project, {
        rightsMode: "personal-backup",
        rightsAssets: [restricted],
        personalBackupAcknowledged: false,
        enforceRightsGate: true,
      }),
    ).rejects.toBeInstanceOf(ExportRightsGateBlockedError);

    const backupZip = await buildVideoHandoffPackageZip(project, {
      rightsMode: "personal-backup",
      rightsAssets: [restricted],
      personalBackupAcknowledged: true,
      enforceRightsGate: true,
    });
    expect(backupZip.rightsGate.decision).toBe("require-override");
    expect(backupZip.rightsGate.canExport).toBe(true);
  });

  it("extractProjectKeyframeAssets가 PNG·JPEG·WebP 컷 이미지를 실제 바이트와 확장자로 추출한다", () => {
    const project = sampleProject();
    project.panels[1] = { ...project.panels[1]!, src: "data:image/webp;base64,V0VCUA==" };
    const keyframes = extractProjectKeyframeAssets(project);
    expect(keyframes).toHaveLength(2);
    expect(keyframes[0]).toMatchObject({ panelId: "cut-1", extension: "png" });
    expect(new TextDecoder().decode(keyframes[0]!.pngBytes)).toBe("hello");
    expect(keyframes[1]).toMatchObject({ panelId: "cut-2", extension: "webp" });
    expect(new TextDecoder().decode(keyframes[1]!.pngBytes)).toBe("WEBP");
  });
});
