// Local evidence for explicitly selected web build files, not a signed attestation
// or a statement that all chunks/R2 assets are identical.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const FIXED_PATHS = ["index.html", ".vite/manifest.json", ".vite/build-meta.json", "sw.js", ".assetsignore"];
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const SHA = /^[a-f0-9]{40}$/u;
const ENTRY_PATH = /^assets\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.m?js$/u;
const SCHEMA = "toonstudio.web-artifact-receipt.v1";

function readRegularFile(root, name, limit = MAX_FILE_BYTES) {
  const parts = name.split("/");
  let current = root;
  let bytes;
  try {
    for (const [index, part] of parts.entries()) {
      current = join(current, part);
      const info = lstatSync(current);
      if (index < parts.length - 1) {
        if (!info.isDirectory()) throw new Error();
      } else {
        if (!info.isFile() || info.size === 0 || info.size > limit) throw new Error();
        bytes = readFileSync(current);
      }
    }
  } catch {
    // Do not log filesystem paths or file content.
    throw new Error("Receipt input missing, unsupported, or too large.");
  }
  if (!bytes?.length || bytes.length > limit) throw new Error("Receipt input size is invalid.");
  return bytes;
}

function parseJson(bytes) {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("Receipt input contains invalid JSON.");
  }
}

export function buildWebArtifactReceipt({ distDirectory, releaseSha }) {
  if (!SHA.test(releaseSha ?? "")) throw new Error("Release SHA must be 40 lowercase hexadecimal characters.");
  const files = new Map(FIXED_PATHS.map((name) => [name, readRegularFile(distDirectory, name)]));
  const meta = parseJson(files.get(".vite/build-meta.json"));
  if (meta?.gitSha !== releaseSha) throw new Error("Build metadata does not match the requested release SHA.");
  const manifest = parseJson(files.get(".vite/manifest.json"));
  const entry = manifest?.["index.html"];
  if (entry?.isEntry !== true || typeof entry.file !== "string" || !ENTRY_PATH.test(entry.file)) {
    throw new Error("Vite index entry is missing or uses an unsupported file path.");
  }
  const html = files.get("index.html").toString("utf8");
  if (!html.includes(`src="/${entry.file}"`)) throw new Error("HTML does not reference the Vite index entry.");
  files.set(entry.file, readRegularFile(distDirectory, entry.file));
  return {
    schemaVersion: SCHEMA,
    scope: "selected-web-entry-and-sidecars",
    releaseSha,
    files: Array.from(files, ([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    })),
  };
}

export function verifyWebArtifactReceipt(receipt, options) {
  if (!isDeepStrictEqual(receipt, buildWebArtifactReceipt(options))) {
    throw new Error("Selected artifact bytes or receipt metadata do not match.");
  }
}

function main([operation, distDirectory, releaseSha, receiptFilename, ...extra]) {
  if (!distDirectory || !releaseSha || extra.length
    || (operation === "create" ? Boolean(receiptFilename) : operation !== "verify" || !receiptFilename)) {
    throw new Error("Usage: node scripts/web-artifact-receipt.mjs {create|verify} <dist> <release-sha> [receipt.json for verify]");
  }
  const options = { distDirectory, releaseSha };
  if (operation === "create") {
    process.stdout.write(`${JSON.stringify(buildWebArtifactReceipt(options), null, 2)}\n`);
  } else {
    const receipt = parseJson(readRegularFile(".", resolveRelativeReceipt(receiptFilename), 8192));
    verifyWebArtifactReceipt(receipt, options);
    process.stdout.write("Selected web artifact receipt matched.\n");
  }
}

// Receipts are evidence files in the checkout, never absolute or a traversal path.
function resolveRelativeReceipt(filename) {
  if (!/^(?:[\w.-]+\/)*[\w.-]+\.json$/u.test(filename) || filename.split("/").some((part) => part === ".." || part === ".")) {
    throw new Error("Use a relative receipt JSON path in the current checkout.");
  }
  return filename;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
