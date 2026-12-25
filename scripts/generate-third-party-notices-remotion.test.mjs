import { describe, expect, it } from "vitest";

import { parsePnpmLicenseInventory } from "./generate-third-party-notices.mjs";

function packageRecord(name, version = "4.0.536") {
  return {
    name,
    versions: [version],
    paths: [`/virtual/node_modules/${name}`],
    license: "Unknown",
  };
}

describe("Remotion production license boundary", () => {
  it.each(["Unknown", "SEE LICENSE IN LICENSE.md"].flatMap((detectedLicense) =>
    ["4.0.536", "4.0.548", "4.0.549", "4.0.550", "4.0.551"].map((version) => ({ detectedLicense, version })),
  ))("검토한 $version의 $detectedLicense 메타데이터만 정본 라이선스로 분류한다", ({ detectedLicense, version }) => {
    const inventory = parsePnpmLicenseInventory(JSON.stringify({
      [detectedLicense]: [
        packageRecord("@remotion/player", version),
        packageRecord("remotion", version),
      ],
    }));

    expect(inventory.map(({ name, license, versions }) => ({
      name,
      license,
      versions,
    }))).toEqual([
      {
        name: "@remotion/player",
        license: "Remotion License",
        versions: [version],
      },
      {
        name: "remotion",
        license: "Remotion License",
        versions: [version],
      },
    ]);
  });

  it.each(["4.0.515", "4.0.552"])("검토하지 않은 Remotion %s 버전을 거부한다", (version) => {
    expect(() => parsePnpmLicenseInventory(JSON.stringify({
      Unknown: [packageRecord("@remotion/player", version)],
    }))).toThrow(/Reviewed license metadata changed/u);
  });

  it("does not turn unrelated unknown licenses into an approved expression", () => {
    expect(() => parsePnpmLicenseInventory(JSON.stringify({
      Unknown: [packageRecord("unreviewed-package", "1.0.0")],
    }))).toThrow(
      /Unreviewed production license expression: Unknown \(unreviewed-package@1\.0\.0\)/u,
    );
  });
});
