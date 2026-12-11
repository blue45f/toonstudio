import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { createIllustrationArchetypeTool } from "./illustration-archetypes.mjs";

const catalogPath = "apps/web/public/assets/ai-starter-pack/distilled/character-archetypes-50.json";
const catalogUrl = new URL(`../../${catalogPath}`, import.meta.url);
const loadSource = async () => JSON.parse(await readFile(catalogUrl, "utf8"));

async function standalone(t) {
  const root = await mkdtemp(join(tmpdir(), "toonstudio-archetypes-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const modulePath = join(root, "tools/toonstudio-mcp/illustration-archetypes.mjs");
  await mkdir(dirname(modulePath), { recursive: true });
  await copyFile(new URL("./illustration-archetypes.mjs", import.meta.url), modulePath);
  const { createIllustrationArchetypeTool: create } = await import(pathToFileURL(modulePath).href);
  return { root, tool: create(), path: join(root, catalogPath) };
}

test("웹 정본 50종을 같은 순서와 원문으로 반환하며 호출 간 변경을 공유하지 않는다", async () => {
  const tool = createIllustrationArchetypeTool();
  assert.equal(tool.name, "studio.comic.list_archetypes");
  assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema, { type: "object", properties: {}, additionalProperties: false });
  const response = tool.handler({});
  const source = await loadSource();
  assert.equal(response.ok, true);
  assert.equal(response.totalArchetypes, 50);
  assert.deepEqual(response.execution, { status: "prepared", kind: "none", aiExecuted: false });
  const expected = source.archetypes.map(({ id, labelKo, speechEndings, sampleLines, forbiddenLines, visualCueKo }) =>
    ({ id, labelKo, speechEndings, sampleLines, forbiddenLines, visualCueKo }));
  assert.deepEqual(response.archetypes, expected);
  assert.equal(new Set(response.archetypes.map(({ id }) => id)).size, 50);
  response.archetypes[0].sampleLines[0] = "이번 응답만 변경";
  assert.deepEqual(tool.handler().archetypes, expected);
});

test("정본이 없어도 도구를 등록하며 잘못된 입력은 파일을 읽기 전에 거절한다", async (t) => {
  const { root, tool, path } = await standalone(t);
  const unreadable = Object.defineProperty({}, "extra", { get() { throw new Error("속성 접근 금지"); } });
  for (const args of [null, false, "", 1, [], { path }, { query: "" }, JSON.parse('{"__proto__":{}}'),
    Object.create({ inherited: 1 }), { [Symbol("extra")]: 1 }, unreadable]) {
    const result = tool.handler(args);
    assert.equal(result.error.code, "invalid_arguments");
    assert.equal(JSON.stringify(result).includes(root), false);
  }
  const missing = tool.handler(Object.create(null));
  assert.equal(missing.error.code, "archetype_catalog_unavailable");
  assert.match(missing.error.message, /저장소/);
  assert.deepEqual(missing.execution, { status: "failed", kind: "none", aiExecuted: false });
  assert.equal(JSON.stringify(missing).includes(root), false);
  assert.deepEqual(await readdir(root), ["tools"]);

  await mkdir(dirname(path), { recursive: true });
  const source = await loadSource();
  source.privateMetadata = "응답 제외";
  source.archetypes[0].extra = { raw: "응답 제외" };
  await writeFile(path, JSON.stringify(source));
  const restored = tool.handler();
  assert.equal(restored.totalArchetypes, 50);
  assert.equal(JSON.stringify(restored).includes("응답 제외"), false);
  assert.equal(Object.hasOwn(restored, "model"), false);
  assert.equal(Object.hasOwn(restored, "generatedAt"), false);
});

test("수량·중복 ID·본문·인코딩 문제가 있으면 일부 유형이나 원본 오류를 노출하지 않는다", async (t) => {
  const { tool, path } = await standalone(t);
  await mkdir(dirname(path), { recursive: true });
  const source = await loadSource();
  const altered = (patch) => JSON.stringify({
    ...source, archetypes: [...source.archetypes.slice(0, -1), { ...source.archetypes.at(-1), ...patch }],
  });
  for (const contents of [
    '{"raw":"손상된 비공개 내용"', Uint8Array.of(0xff, 0xfe), " ".repeat(256 * 1024 + 1), "null",
    JSON.stringify({ ...source, totalArchetypes: 49 }), JSON.stringify({ ...source, archetypes: source.archetypes.slice(1) }),
    altered({ id: source.archetypes[0].id }), altered({ id: "../other" }), altered({ labelKo: "  " }),
    altered({ speechEndings: ["\u0000"] }), altered({ forbiddenLines: ["\ud800"] }),
    altered({ sampleLines: [{ raw: "손상된 비공개 내용" }] }), altered({ sampleLines: [] }),
    altered({ visualCueKo: "가".repeat(1_001) }), altered({ speechEndings: Array(9).fill("~요") }),
  ]) {
    await writeFile(path, contents);
    const result = tool.handler({});
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "archetype_catalog_invalid");
    assert.equal(result.execution.aiExecuted, false);
    assert.equal(Object.hasOwn(result, "archetypes"), false);
    assert.equal(JSON.stringify(result).includes("손상된 비공개 내용"), false);
  }
});
