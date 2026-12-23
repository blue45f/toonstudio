import { describe, expect, it } from "vitest";

import {
  detectStudioImportFormat,
  planStudioImport,
} from "./import-compatibility";

describe("Studio import compatibility", () => {
  it("opens native and raster sources without asking technical questions", () => {
    const plan = planStudioImport([
      { name: "project.toonstudio", sizeBytes: 1024, mimeType: "application/octet-stream" },
      { name: "cover.png", sizeBytes: 2048, mimeType: "image/png" },
    ]);
    expect(plan).toMatchObject({
      status: "accepted",
      acceptedCount: 2,
      reviewCount: 0,
      blockedCount: 0,
    });
    expect(plan.items.every((item) => item.safeAction === "open")).toBe(true);
  });

  it("explains conversion losses while preserving the original file", () => {
    const plan = planStudioImport([
      { name: "episode.psd", sizeBytes: 50_000, mimeType: "image/vnd.adobe.photoshop" },
      { name: "pitch.pptx", sizeBytes: 80_000, mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
    ]);
    expect(plan.status).toBe("review");
    expect(plan.items[0]).toMatchObject({
      format: "psd",
      fidelity: "converted",
      safeAction: "convert-copy",
      requiresConfirmation: true,
    });
    expect(plan.items[0]?.losses).toContain("unsupported smart filters");
    expect(plan.items[1]?.preservedFeatures).toContain("slides");
  });

  it("blocks executables, unsupported files and oversized sources", () => {
    const plan = planStudioImport([
      { name: "helper.exe", sizeBytes: 1024, mimeType: "application/octet-stream" },
      { name: "notes.xyz", sizeBytes: 1024, mimeType: "application/octet-stream" },
      { name: "huge.psd", sizeBytes: 9 * 1024 * 1024 * 1024, mimeType: "image/vnd.adobe.photoshop" },
    ]);
    expect(plan).toMatchObject({ status: "blocked", blockedCount: 3 });
    expect(plan.items.map((item) => item.safeAction)).toEqual([
      "reject",
      "reject",
      "reject",
    ]);
  });

  it("recognizes .clip as a convertible document import with a loss review", () => {
    const plan = planStudioImport([
      { name: "Episode.CLIP", sizeBytes: 1024, mimeType: "image/png" },
      { name: "episode.psd", sizeBytes: 1024, mimeType: "application/octet-stream" },
    ]);
    expect(plan.items[0]).toMatchObject({
      format: "clip",
      status: "review",
      destination: "document",
      safeAction: "convert-copy",
      requiresConfirmation: true,
    });
    expect(plan.items[0]?.preservedFeatures).toContain("layers");
    expect(plan.items[0]?.preservedFeatures).toContain("layer effects");
    expect(plan.items[0]?.losses).toContain("textured stroke editing");
    expect(plan.items[0]?.warnings).toEqual([expect.stringContaining("손실은 가져오기 전에 확인")]);
    expect(plan.items[1]).toMatchObject({ format: "psd", status: "review", safeAction: "convert-copy" });
  });

  it("uses trusted MIME fallbacks only when the extension is absent", () => {
    expect(detectStudioImportFormat({ name: "clipboard", mimeType: "image/png" })).toBe("png");
    expect(detectStudioImportFormat({ name: "voice", mimeType: "audio/mpeg" })).toBe("mp3");
    expect(detectStudioImportFormat({ name: "project-archive", mimeType: "application/vnd.toonstudio.project+zip" })).toBe("json");
    expect(detectStudioImportFormat({ name: "project-package", mimeType: "application/vnd.toonstudio.package+zip" })).toBe("toonstudio");
    expect(detectStudioImportFormat({ name: "unknown", mimeType: "application/octet-stream" })).toBe("unknown");
  });

  it("accepts .toonproject.zip archives instead of rejecting them as generic .zip", () => {
    const plan = planStudioImport([
      { name: "episode-01.toonproject.zip", sizeBytes: 4096, mimeType: "application/zip" },
    ]);
    expect(plan.status).toBe("accepted");
    expect(plan.items[0]).toMatchObject({
      format: "json",
      safeAction: "open",
    });
  });

  it("iOS 파일 앱이 확장자 뒤에 붙인 번호를 인식하고 그 밖의 접미사는 거른다", () => {
    const names = ["작업.TOONSTUDIO 2", "작업.toonstudio 13", "작업.toonstudio draft", "작업.toonstudio 2.exe"];
    const plan = planStudioImport(names.map(name => ({ name, mimeType: "", sizeBytes: 1024 })));
    expect(plan.items.map(({ format, status }) => [format, status])).toEqual([
      ["toonstudio", "accepted"], ["toonstudio", "accepted"], ["unknown", "blocked"], ["unknown", "blocked"],
    ]);
    expect(plan.items.map(({ file }) => file.name)).toEqual(names);
  });

  it("rejects malformed descriptors and empty batches", () => {
    expect(() => planStudioImport([])).toThrow("at least one file");
    expect(() => planStudioImport([
      { name: "", sizeBytes: 0, mimeType: "" },
    ])).toThrow("positive byte size");
  });
});
