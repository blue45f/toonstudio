import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioVrmPoserImplementationSource } from "./studio-vrm-poser-implementation-source";

const poserSource = readStudioVrmPoserImplementationSource();
const libraryPanelSource = readFileSync(
  new URL("./StudioVrmCharacterLibraryPanel.tsx", import.meta.url),
  "utf8",
);
const jointHandleSource = readFileSync(new URL("./StudioVrmJointHandles.tsx", import.meta.url), "utf8");
const viewportLayoutCss = readFileSync(new URL("./studio-vrm-viewport-layout.css", import.meta.url), "utf8");

describe("Studio VRM poser accessibility boundary", () => {
  it("names file, search, state, expression, joint, and color controls", () => {
    expect(libraryPanelSource).toContain('aria-label={text("chooseFile")}');
    expect(libraryPanelSource).toContain('aria-label={text("search")}');
    expect(poserSource).toContain('aria-label={t("studio.vrmPoseLibrary.search")}');
    expect(poserSource).toContain('aria-label={text("stateNameLabel")}');
    expect(poserSource).toContain('aria-label={text("strength", { name: label })}');
    expect(poserSource).toContain('aria-label={t("studio.vrmJoint.fine.bendLabel", { joint })}');
    expect(poserSource).toContain('aria-label={t("studio.vrmJoint.fine.twistLabel", { joint })}');
    expect(poserSource).toContain('aria-label={t("studio.vrmJoint.fine.sideLabel", { joint })}');
    expect(poserSource).toContain('aria-label={text("partColor", { part: entry.label })}');
    expect(poserSource).toContain("aria-label={text(colorKey)}");
  });

  it("uses visible focus styling and label ownership for webcam options", () => {
    const librarySearchLine = libraryPanelSource
      .split("\n")
      .find((line) => line.includes('placeholder={text("searchPlaceholder")}'));
    const librarySearchClassLine = libraryPanelSource
      .slice(libraryPanelSource.indexOf(librarySearchLine ?? ""))
      .split("\n")
      .find((line) => line.includes('className="'));

    expect(librarySearchClassLine).toContain("focus-visible:outline");
    expect(`${poserSource}\n${libraryPanelSource}`).not.toMatch(
      /(?:^|\s)(?:focus:)?outline-none(?![^"\n]*focus-visible:outline)/u,
    );
    expect(poserSource).toMatch(/<label[^>]*>[\s\S]*?webcamText\("mirrorMode"\)[\s\S]*?trackingOptions\.mirrorMode[\s\S]*?<\/label>/u);
    expect(poserSource).toMatch(/<label[^>]*>[\s\S]*?webcamText\("gazeLock"\)[\s\S]*?trackingOptions\.gazeLock[\s\S]*?<\/label>/u);
    expect(poserSource).toMatch(/<label[^>]*>[\s\S]*?webcamText\("fingerTracking"\)[\s\S]*?trackingOptions\.fingerTracking[\s\S]*?<\/label>/u);
  });

  it("keeps the undo and camera buttons above the joint handles", () => {
    // 좁은 화면에서 손을 들면 손 핸들이 단추 자리까지 온다.
    const handleLayers = [...jointHandleSource.matchAll(/zIndexRange=\{\[(\d+), \d+\]\}/gu)].map(([, top]) => Number(top));
    expect(poserSource).toContain('className="studio-vrm-history-tools"');
    expect(poserSource).toContain('className="studio-vrm-camera-tools"');
    const sharedRule = viewportLayoutCss.match(
      /\.studio-vrm-history-tools,\s*\.studio-vrm-camera-tools\s*\{([^}]*)\}/u,
    )?.[1];
    const buttonLayer = Number(sharedRule?.match(/z-index:\s*(\d+)/u)?.[1]);
    expect(handleLayers.length).toBeGreaterThan(0);
    expect(Number.isFinite(buttonLayer)).toBe(true);
    expect(buttonLayer).toBeGreaterThan(Math.max(...handleLayers));
  });

  it("composes the library panel without moving VRM persistence or renderer ownership", () => {
    expect(poserSource).toContain('from "./StudioVrmCharacterLibraryPanel"');
    expect(poserSource).toContain("<StudioVrmCharacterLibraryPanel");
    expect(poserSource).not.toContain("useCharacterLibraryText");
    expect(poserSource).not.toContain('aria-label={text("chooseFile")}');
    expect(libraryPanelSource).not.toMatch(/from "\.\/StudioVrmPoser"|from "three"|@react-three|indexedDB/u);
    expect(libraryPanelSource).toContain("onChange={onFileChange}");
    expect(libraryPanelSource).toContain("onSelect(entry)");
    expect(libraryPanelSource).toContain("onDelete(entry)");
  });

  it("blocks photo analysis while another poser transaction owns the scene", () => {
    expect(poserSource).toContain("disabled={poseMaterialRuntimeDisabled}");
    expect(poserSource).toContain("jointHandleInteracting ||");
    expect(poserSource).toContain("isViewportHandIkDragging;");
    expect(poserSource).toContain("pendingPersistentIkCommandRef.current");
    expect(poserSource).toContain("!persistentIkCaptureIsReady()");
  });
});
