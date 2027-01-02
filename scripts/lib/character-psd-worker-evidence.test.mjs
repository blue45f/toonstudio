import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { isCharacterPsdAssemblyWorkerUrl, requireSingleCharacterPsdAssemblyWorker } from "./character-psd-worker-evidence.mjs";

const dev = "http://127.0.0.1:5173/src/domains/creator/character-platform/sculpt-workspace/studio-character-sculpt-psd.worker.ts?worker_file&type=module";
const built = "http://127.0.0.1:4173/assets/studio-character-sculpt-psd.worker-CR2rKXLY.js";
const unrelated = [
  "http://127.0.0.1:4173/assets/studio-bg3d-shot-psd.worker-COuHiXKp.js",
  "http://127.0.0.1:4173/assets/character-shaper-psd.worker-CR2rKXLY.js",
  "http://127.0.0.1:4173/assets/other.worker.js?name=studio-character-sculpt-psd.worker-CR2rKXLY.js",
  "http://127.0.0.1:4173/assets/studio-character-sculpt-psd.worker-CR2rKXLY.js.map",
  "blob:http://127.0.0.1:4173/assets/studio-character-sculpt-psd.worker-CR2rKXLY.js",
  "not a worker URL",
];

test("actual source and hashed production assembly Worker paths are accepted", () => {
  assert.equal(isCharacterPsdAssemblyWorkerUrl(dev), true);
  assert.equal(isCharacterPsdAssemblyWorkerUrl(built), true);
  assert.ok(unrelated.every(url => !isCharacterPsdAssemblyWorkerUrl(url)));
});

test("the assembly Worker gate requires exactly one matching event", () => {
  assert.doesNotThrow(() => requireSingleCharacterPsdAssemblyWorker([dev, ...unrelated]));
  assert.doesNotThrow(() => requireSingleCharacterPsdAssemblyWorker([built]));
  for (const urls of [[], unrelated, [dev, built], [built, built]]) {
    assert.throws(() => requireSingleCharacterPsdAssemblyWorker(urls), /exactly one dedicated assembly Worker/u);
  }
});

test("matcher tracks the production worker entry and the shaper listens to actual Worker events", () => {
  const client = readFileSync(new URL("../../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-sculpt-psd-worker-client.ts", import.meta.url), "utf8");
  const verifier = readFileSync(new URL("../verify-studio-character-sculpt.mts", import.meta.url), "utf8");
  assert.match(client, /new Worker\(new URL\("\.\/studio-character-sculpt-psd\.worker\.ts", import\.meta\.url\)/u);
  assert.match(verifier, /page\.on\("worker", \(worker\) => \{\s*if \(isCharacterPsdAssemblyWorkerUrl\(worker\.url\(\)\)\) psdWorkerUrls\.push/u);
  assert.match(verifier, /requireSingleCharacterPsdAssemblyWorker\(psdWorkerUrls\)/u);
});
