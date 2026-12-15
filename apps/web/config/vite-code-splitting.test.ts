// @vitest-environment node
import { build } from "vite";
import { describe, expect, it } from "vitest";

import { createWebCodeSplittingGroups } from "./vite-code-splitting";

describe("public and Studio production chunk ownership", () => {
  it.each([
    "/fixture/node_modules/zod/v4/classic/schemas.js",
    "/fixture/node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/classic/schemas.js",
  ])("keeps Studio code outside the public schema closure for %s", async (schemaPath) => {
    const publicEntryId = "\0fixture/public-entry.js";
    const studioEntryId = "\0fixture/studio-entry.js";
    const schemaId = `\0${schemaPath}`;
    const studioId = "\0fixture/src/domains/creator/studio-page-orchestration-runtime.ts";
    const privateId = "\0fixture/src/domains/creator/catalog/private-catalog.ts";
    const studioSchemaId = "\0fixture/node_modules/.pnpm/zod@4.6.6/node_modules/zod/v4/classic/schemas.js";
    const modules = new Map([
      [publicEntryId, `import { parse } from ${JSON.stringify(schemaId)}; globalThis.readPublic = (value) => parse(value);`],
      [studioEntryId, `import { openStudio } from ${JSON.stringify(studioId)}; globalThis.openStudio = openStudio;`],
      [schemaId, "export function parse(value) { return JSON.parse(value); }"],
      [studioSchemaId, "export function parseStudio(value) { return JSON.parse(value); }"],
      [studioId, `import { parse } from ${JSON.stringify(schemaId)}; import { assets } from ${JSON.stringify(privateId)}; export function openStudio(value) { return { document: parse(value), assets }; }`],
      [privateId, `import { parseStudio } from ${JSON.stringify(studioSchemaId)}; export const assets = { payload: "STUDIO_PRIVATE_CATALOG".repeat(256), settings: parseStudio('{}') };`],
    ]);
    const result = await build({
      configFile: false,
      envFile: false,
      publicDir: false,
      logLevel: "silent",
      plugins: [{
        name: "public-studio-schema-fixture",
        resolveId: (id) => modules.has(id) ? id : undefined,
        load: (id) => modules.get(id),
      }],
      build: {
        write: false,
        minify: false,
        modulePreload: false,
        rolldownOptions: {
          input: { public: publicEntryId, studio: studioEntryId },
          optimization: { inlineConst: { mode: "all" } },
          output: {
            codeSplitting: {
              groups: createWebCodeSplittingGroups({
                isInitialIconModule: () => false,
                isStudioCoreIconModule: () => false,
                isStudioWorkspaceIconModule: () => false,
              }),
            },
          },
        },
      },
    });
    if (Array.isArray(result) || !("output" in result)) throw new Error("Expected a single generated bundle");
    const chunks = result.output.filter((output) => output.type === "chunk");
    const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    function staticClosure(entryName: string) {
      const entry = chunks.find((chunk) => chunk.isEntry && chunk.name === entryName);
      if (!entry) throw new Error(`Missing ${entryName} entry`);
      const visited = new Set<string>();
      const pending = [entry.fileName];
      const moduleIds: string[] = [];
      const sources: string[] = [];
      while (pending.length) {
        const fileName = pending.pop();
        if (!fileName || visited.has(fileName)) continue;
        const chunk = byFile.get(fileName);
        if (!chunk) throw new Error(`Missing emitted chunk ${fileName}`);
        visited.add(fileName);
        moduleIds.push(...Object.keys(chunk.modules));
        sources.push(chunk.code);
        pending.push(...chunk.imports);
      }
      return { moduleIds, code: sources.join("\n") };
    }
    const publicGraph = staticClosure("public");
    expect(publicGraph.moduleIds).toContain(schemaId);
    expect(publicGraph.moduleIds.some((id) => id.includes("/src/domains/creator/"))).toBe(false);
    expect(publicGraph.moduleIds).not.toContain(studioSchemaId);
    expect(publicGraph.code).not.toContain("STUDIO_PRIVATE_CATALOG");
    const studioGraph = staticClosure("studio");
    expect(studioGraph.moduleIds).toContain(privateId);
    expect(studioGraph.moduleIds).toContain(studioSchemaId);
  });
});
