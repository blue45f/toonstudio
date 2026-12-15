import { evaluateDynamicMapping } from "@toonstudio/studio-project-model";
import { describe, expect, it } from "vitest";

import {
  buildAuthoredSutFixture,
  buildPressureGraph,
  readAuthoredSutWithNodeSqlite,
} from "../../../../tests/corpus/formats/illustration-sut-fixtures";
import {
  CspToolFileError,
  importCspToolFile,
  inspectCspToolFile,
  parseCspPressureGraph,
} from "../sut-brush";

function base64Bytes(base64: string): Uint8Array {
  return new Uint8Array(Buffer.from(base64, "base64"));
}

function mutationOffsets(byteLength: number, count: number): number[] {
  const offsets = new Set<number>();
  let state = 0x7d_29_41_b3;
  while (offsets.size < Math.min(count, byteLength)) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    offsets.add(state % byteLength);
  }
  return [...offsets];
}

describe("CSP pressure-graph clean-room subset", () => {
  it("decodes the explicit v1 big-endian header and finite normalized taps", () => {
    const bytes = buildPressureGraph([0, 0.1, 0.4, 0.75, 1]);
    expect(parseCspPressureGraph(bytes)).toEqual({
      version: 1,
      count: 5,
      stride: 8,
      curve: [0, 0.1, 0.4, 0.75, 1],
    });
  });

  it("rejects version, stride/length, reserved words, non-finite, and out-of-range taps", () => {
    expect(() => parseCspPressureGraph(buildPressureGraph([0, 1], 2))).toThrow(/version 2/u);
    expect(() => parseCspPressureGraph(buildPressureGraph([0, 1]).slice(0, -1))).toThrow(
      /shorter|length/u,
    );
    const reserved = buildPressureGraph([0, 1]);
    new DataView(reserved.buffer).setUint32(12, 1, false);
    expect(() => parseCspPressureGraph(reserved)).toThrow(/reserved/u);
    const nan = buildPressureGraph([0, 1]);
    new DataView(nan.buffer).setFloat64(28, Number.NaN, false);
    expect(() => parseCspPressureGraph(nan)).toThrow(/outside/u);
    const high = buildPressureGraph([0, 1.1]);
    expect(() => parseCspPressureGraph(high)).toThrow(/outside/u);
  });

  it("emits structured codes for every pressure-graph rejection (R21)", () => {
    const codeOf = (bytes: Uint8Array): string => {
      try {
        parseCspPressureGraph(bytes);
      } catch (error) {
        expect(error).toBeInstanceOf(CspToolFileError);
        return (error as CspToolFileError).code;
      }
      throw new Error("expected parseCspPressureGraph to throw");
    };
    expect(codeOf(buildPressureGraph([0, 1], 2))).toBe("pressure-graph-unsupported-version");
    expect(codeOf(buildPressureGraph([0, 1]).slice(0, -1))).toBe("pressure-graph-truncated");
    // stride ≠ 8 is a header-shape rejection (a count<2 graph is shorter
    // than 44 bytes, so it is claimed by the truncated check first).
    const badStride = buildPressureGraph([0, 1]);
    new DataView(badStride.buffer).setUint32(8, 4, false);
    expect(codeOf(badStride)).toBe("pressure-graph-invalid-header");
    const reserved = buildPressureGraph([0, 1]);
    new DataView(reserved.buffer).setUint32(12, 1, false);
    expect(codeOf(reserved)).toBe("pressure-graph-invalid-header");
    const nan = buildPressureGraph([0, 1]);
    new DataView(nan.buffer).setFloat64(28, Number.NaN, false);
    expect(codeOf(nan)).toBe("pressure-graph-value-out-of-range");
    expect(codeOf(buildPressureGraph([0, 1.1]))).toBe("pressure-graph-value-out-of-range");
  });

  it("absorbs snapshot validation failures into the read-failed issue with the original message (R21)", async () => {
    const result = await importCspToolFile(buildAuthoredSutFixture(), {
      kind: "sut",
      sqliteReader: async () => ({
        tables: [{ name: "T", columns: ["A"], rows: [{ B: 1 }] }],
      }),
    });
    expect(result.supportLevel).toBe("preserve-only");
    expect(result.unsupported).toContainEqual(
      expect.objectContaining({
        code: "sut-sqlite-read-failed",
        message: expect.stringContaining("undeclared column B"),
      }),
    );
  });
});

describe("SUT/SUTG preserve-first importer", () => {
  it("recognizes the real SQLite header and preserves without a semantic reader", async () => {
    const bytes = buildAuthoredSutFixture();
    const inspection = inspectCspToolFile(bytes);
    expect(inspection).toMatchObject({
      container: "sqlite3",
      pageSize: 4096,
      schemaFormat: 4,
      textEncoding: "utf-8",
      userVersion: 12,
      applicationId: 0x54535453,
    });
    const result = await importCspToolFile(bytes, { kind: "sut" });
    expect(result.supportLevel).toBe("preserve-only");
    expect(result.programs).toEqual([]);
    expect(result.unsupported).toContainEqual(
      expect.objectContaining({ code: "sut-sqlite-reader-unavailable" }),
    );
    expect(base64Bytes(result.sourcePayload.base64)).toEqual(bytes);
  });

  it("lowers only verified brush fields, keeps rights, and surfaces every other column", async () => {
    const bytes = buildAuthoredSutFixture();
    const result = await importCspToolFile(bytes, {
      kind: "sut",
      sqliteReader: readAuthoredSutWithNodeSqlite,
    });
    expect(result.supportLevel).toBe("structured-partial");
    expect(result.programs).toHaveLength(1);
    const program = result.programs[0]!;
    expect(program).toMatchObject({
      name: "Authored CSP Ink",
      stabilizer: { strength: 0.42 },
      tip: { hardness: 0.82, spacingPct: 12 },
      output: { target: "raster-tiles", bake: "flatten" },
      providerPreference: ["hokusai-natural-media"],
    });
    expect(program.sizeDynamics).toHaveLength(2);
    expect(program.flowDynamics).toHaveLength(2);
    expect(program.sizeDynamics[1]?.curve).toEqual([0.05, 0.18, 0.42, 0.72, 1]);
    expect(result.rights).toEqual({
      authors: ["ToonStudio QA"],
      licenses: ["CC0-1.0"],
      websites: ["https://example.invalid/toonstudio"],
      emails: ["qa@example.invalid"],
    });
    expect(result.unsupported).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "sut-column-unmapped", message: expect.stringContaining("FutureCspField") }),
      ]),
    );
    // Matched Material PNG auto-links to brush tip and resolves `sut-material-link-unverified`.
    expect(result.unsupported.some((issue) => issue.code === "sut-material-link-unverified")).toBe(false);
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0]).toMatchObject({ mimeType: "image/png", width: 1, height: 1 });
    expect(program.tip.kind).toBe("image");
    expect(program.tip.imageAssetId).toBe(result.assets[0]!.id);
    expect(base64Bytes(program.sourcePayload?.base64 ?? "")).toEqual(bytes);
  });

  it("preserves group order and produces deterministic, unique SUTG programs", async () => {
    const bytes = buildAuthoredSutFixture({ group: true });
    const first = await importCspToolFile(bytes, {
      kind: "sutg",
      sqliteReader: readAuthoredSutWithNodeSqlite,
    });
    const second = await importCspToolFile(bytes, {
      kind: "sutg",
      sqliteReader: readAuthoredSutWithNodeSqlite,
    });
    expect(first.programs.map((program) => program.name)).toEqual([
      "Authored CSP Ink",
      "Authored CSP Wash",
    ]);
    expect(new Set(first.programs.map((program) => program.id)).size).toBe(2);
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("retains pressure precision as a monotone high-correlation IR curve", async () => {
    const result = await importCspToolFile(buildAuthoredSutFixture(), {
      kind: "sut",
      sqliteReader: readAuthoredSutWithNodeSqlite,
    });
    const pressure = result.programs[0]?.sizeDynamics.find(
      (mapping) => mapping.input === "pressure",
    );
    expect(pressure).toBeDefined();
    const sampled = Array.from({ length: 101 }, (_, index) =>
      evaluateDynamicMapping(pressure!, index / 100),
    );
    for (let index = 1; index < sampled.length; index += 1) {
      expect(sampled[index]).toBeGreaterThanOrEqual(sampled[index - 1] ?? 0);
    }
    const input = sampled.map((_, index) => index / 100);
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const meanInput = mean(input);
    const meanSample = mean(sampled);
    let covariance = 0;
    let varianceInput = 0;
    let varianceSample = 0;
    for (let index = 0; index < input.length; index += 1) {
      const left = (input[index] ?? 0) - meanInput;
      const right = (sampled[index] ?? 0) - meanSample;
      covariance += left * right;
      varianceInput += left * left;
      varianceSample += right * right;
    }
    expect(covariance / Math.sqrt(varianceInput * varianceSample)).toBeGreaterThan(0.98);
  });

  it("surfaces an unknown pressure graph version instead of guessing", async () => {
    const result = await importCspToolFile(
      buildAuthoredSutFixture({ pressureVersion: 9 }),
      { kind: "sut", sqliteReader: readAuthoredSutWithNodeSqlite },
    );
    expect(result.programs).toHaveLength(1);
    expect(result.programs[0]?.sizeDynamics.filter((mapping) => mapping.input === "pressure"))
      .toEqual([]);
    expect(result.unsupported).toContainEqual(
      expect.objectContaining({
        code: "sut-pressure-graph-unsupported",
        message: expect.stringContaining("version 9"),
      }),
    );
  });

  it("preserves opaque/truncated variants and fails closed on adapter limits", async () => {
    const opaque = Uint8Array.from([0x53, 0x55, 0x54, 0x00, 1, 2, 3]);
    const opaqueResult = await importCspToolFile(opaque, { kind: "sut" });
    expect(opaqueResult).toMatchObject({
      supportLevel: "preserve-only",
      inspection: { container: "opaque" },
    });
    expect(opaqueResult.unsupported).toContainEqual(
      expect.objectContaining({ code: "sut-container-unverified" }),
    );

    const valid = buildAuthoredSutFixture();
    const truncated = await importCspToolFile(valid.slice(0, 60), { kind: "sut" });
    expect(truncated.unsupported).toContainEqual(
      expect.objectContaining({ code: "sqlite-header-truncated" }),
    );

    const limited = await importCspToolFile(valid, {
      kind: "sut",
      sqliteReader: readAuthoredSutWithNodeSqlite,
      limits: { maxRows: 0 },
    });
    expect(limited.supportLevel).toBe("preserve-only");
    expect(limited.unsupported).toContainEqual(
      expect.objectContaining({ code: "sut-sqlite-read-failed" }),
    );
  });

  it("has a deterministic authored SQLite corpus and rejects source/abort violations", async () => {
    expect(buildAuthoredSutFixture()).toEqual(buildAuthoredSutFixture());
    const bytes = buildAuthoredSutFixture();
    await expect(
      importCspToolFile(bytes, { kind: "sut", limits: { maxBytes: 100 } }),
    ).rejects.toMatchObject({ code: "source-too-large" } satisfies Partial<CspToolFileError>);

    const controller = new AbortController();
    controller.abort();
    await expect(
      importCspToolFile(bytes, { kind: "sut", signal: controller.signal }),
    ).rejects.toMatchObject({ code: "aborted" } satisfies Partial<CspToolFileError>);
  });

  it("imports CSP Node + Variant split schema with 0..100 integer scales and effector columns", async () => {
    const bytes = buildAuthoredSutFixture();
    const pressureBlob = buildPressureGraph([0.1, 0.35, 0.7, 1]);
    const flowBlob = buildPressureGraph([0.2, 0.5, 0.85, 1]);
    const result = await importCspToolFile(bytes, {
      kind: "sut",
      sqliteReader: async () => ({
        sqliteVersion: "3.45.0",
        tables: [
          {
            name: "Node",
            columns: ["NodeName", "NodeOutputProcess", "NodeVariantId", "NodeInitVariantId"],
            rows: [
              {
                NodeName: "둥근펜",
                NodeOutputProcess: "direct-draw",
                NodeVariantId: 101,
                NodeInitVariantId: 102,
              },
            ],
          },
          {
            name: "Variant",
            columns: [
              "VariantId",
              "BrushSize",
              "BrushHardness",
              "BrushInterval",
              "Opacity",
              "BrushRevision",
              "BrushSizeEffector",
              "BrushFlowEffector",
              "BrushRotation",
              "BrushUseWaterColor",
              "BrushColorMixingMode",
              "BrushLMSLinearity",
              "BrushUseWaterEdge",
              "UseDualBrush",
              "TextureDensity",
            ],
            rows: [
              {
                VariantId: 101,
                BrushSize: 50,
                BrushHardness: 80,
                BrushInterval: 15,
                Opacity: 90,
                BrushRevision: 60,
                BrushSizeEffector: pressureBlob,
                BrushFlowEffector: flowBlob,
                BrushRotation: 25,
                BrushUseWaterColor: 1,
                BrushColorMixingMode: 2,
                BrushLMSLinearity: 75,
                BrushUseWaterEdge: 1,
                UseDualBrush: 1,
                TextureDensity: 40,
              },
              {
                VariantId: 102,
                BrushSize: 50,
                BrushHardness: 80,
                BrushInterval: 15,
                Opacity: 100,
                BrushRevision: 0,
                BrushSizeEffector: pressureBlob,
                BrushFlowEffector: flowBlob,
                BrushRotation: 0,
                BrushUseWaterColor: 0,
                BrushColorMixingMode: 0,
                BrushLMSLinearity: 0,
                BrushUseWaterEdge: 0,
                UseDualBrush: 0,
                TextureDensity: 0,
              },
            ],
          },
        ],
      }),
    });

    expect(result.supportLevel).toBe("structured-partial");
    expect(result.programs).toHaveLength(1);
    expect(result.programs[0]).toMatchObject({
      name: "둥근펜",
      stabilizer: { strength: 0.6 },
      tip: { kind: "stamp", hardness: 0.8, spacingPct: 15, angleJitterDeg: 25 },
      mixing: { kind: "wet", strength: 0.75 },
    });
    expect(result.programs[0]?.providerPreference).toEqual(
      expect.arrayContaining([
        "hokusai-natural-media",
        "csp:watercolor",
        "csp:water-edge",
        "csp:dual-brush",
        "csp:texture",
      ]),
    );
    expect(result.programFeatures?.[result.programs[0]!.id]).toMatchObject({
      waterColor: { enabled: true, mixingMode: 2, lmsLinearity: 0.75 },
      waterEdge: { enabled: true },
      dualBrush: { enabled: true },
      texture: { enabled: true, density: 0.4 },
    });
    expect(result.programs[0]?.sizeDynamics).toHaveLength(2);
    expect(result.programs[0]?.flowDynamics).toHaveLength(2);
    expect(result.unsupported.filter((issue) => issue.code === "sut-column-unmapped")).toEqual([]);
  });

  it("emits taper geometry and flags genuinely unlinked orphan PNG materials", async () => {
    const bytes = buildAuthoredSutFixture();
    const pngFixture = buildAuthoredSutFixture();
    const seeded = await importCspToolFile(pngFixture, {
      kind: "sut",
      sqliteReader: readAuthoredSutWithNodeSqlite,
    });
    const pngBytes = base64Bytes(seeded.assets[0]!.base64);
    const result = await importCspToolFile(bytes, {
      kind: "sut",
      sqliteReader: async () => ({
        sqliteVersion: "3.45.0",
        tables: [
          {
            name: "Variant",
            columns: ["VariantId", "Name", "BrushSize", "BrushUseIn", "BrushInLength", "BrushUseOut", "BrushOutLength"],
            rows: [
              {
                VariantId: 1,
                Name: "G펜 테이퍼",
                BrushSize: 300,
                BrushUseIn: 1,
                BrushInLength: 18,
                BrushUseOut: 1,
                BrushOutLength: 32,
              },
            ],
          },
          {
            name: "MaterialFile",
            columns: ["_PW_ID", "FileData"],
            rows: [
              { _PW_ID: 99, FileData: pngBytes },
              { _PW_ID: 100, FileData: pngBytes },
            ],
          },
        ],
      }),
    });
    expect(result.programs).toHaveLength(1);
    expect(result.programs[0]!.geometry).toMatchObject({ capStart: false, capEnd: false });
    expect(result.programFeatures?.[result.programs[0]!.id]?.taper).toEqual({
      useIn: true,
      inLength: 18,
      useOut: true,
      outLength: 32,
    });
    // Two unmatched assets vs one brush row → orphan assets still surface `sut-material-link-unverified`.
    expect(result.unsupported).toContainEqual(
      expect.objectContaining({ code: "sut-material-link-unverified" }),
    );
  });

  it("preserves every deterministic SQLite byte mutation or reports a bounded read failure", async () => {
    const valid = buildAuthoredSutFixture({ group: true });
    for (const offset of mutationOffsets(valid.byteLength, 48)) {
      const mutated = valid.slice();
      mutated[offset] = (mutated[offset] ?? 0) ^ 0x5a;
      const result = await importCspToolFile(mutated, {
        kind: "sutg",
        sqliteReader: readAuthoredSutWithNodeSqlite,
      });
      expect(base64Bytes(result.sourcePayload.base64), `mutation at byte ${offset}`).toEqual(mutated);
      expect(["preserve-only", "structured-partial"]).toContain(result.supportLevel);
      if (result.supportLevel === "preserve-only") {
        expect(result.unsupported.length).toBeGreaterThan(0);
      }
    }
  });
});
