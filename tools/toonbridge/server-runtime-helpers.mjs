import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

import { operationById, toolById } from "./catalog.mjs";

export const MAX_JSON_BYTES = 64 * 1024;
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_LOG_BYTES = 8 * 1024 * 1024;

export function safeEqual(left, right) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function sha256(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

export function plainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function safeName(value, fallback = "input.bin") {
  const raw = String(value || fallback);
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const name = basename(decoded).normalize("NFKC").replace(/[^\p{L}\p{N}._ -]+/gu, "_").slice(0, 180);
  return name && name !== "." && name !== ".." ? name : fallback;
}

export function assertInside(root, candidate) {
  const absoluteRoot = resolve(root);
  const absoluteCandidate = resolve(candidate);
  if (absoluteCandidate !== absoluteRoot && !absoluteCandidate.startsWith(`${absoluteRoot}${sep}`)) {
    throw new Error("PATH_ESCAPE_REJECTED");
  }
  return absoluteCandidate;
}

export function corsHeaders(allowedOrigins, origin, allowPrivateNetwork = false) {
  const headers = {
    "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
    "access-control-allow-headers": "authorization,content-type,x-toonbridge-version,x-toonbridge-filename",
    "access-control-max-age": "600", "cache-control": "no-store", vary: "Origin", "x-content-type-options": "nosniff",
  };
  if (allowedOrigins.has(origin)) {
    headers["access-control-allow-origin"] = origin;
    if (allowPrivateNetwork) headers["access-control-allow-private-network"] = "true";
  }
  return headers;
}

export function sendJson(allowedOrigins, response, origin, status, payload) {
  response.writeHead(status, { ...corsHeaders(allowedOrigins, origin), "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

export function sendError(allowedOrigins, response, origin, status, code, message) {
  sendJson(allowedOrigins, response, origin, status, { code, message });
}

export async function readJson(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_JSON_BYTES) throw Object.assign(new Error("JSON body is too large"), { status: 413, code: "BODY_TOO_LARGE" });
    chunks.push(chunk);
  }
  if (total === 0) return {};
  const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!plainObject(value)) throw Object.assign(new Error("JSON body must be an object"), { status: 400, code: "INVALID_JSON" });
  return value;
}

export function isoNow() {
  return new Date().toISOString();
}

export function remoteJobId() {
  return `job_${randomUUID().replaceAll("-", "")}`;
}

export function validateOptions(value) {
  if (!plainObject(value)) throw Object.assign(new Error("Job options must be a JSON object"), { status: 400, code: "INVALID_OPTIONS" });
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized) > MAX_JSON_BYTES) {
    throw Object.assign(new Error("Job options are too large"), { status: 413, code: "OPTIONS_TOO_LARGE" });
  }
  return JSON.parse(serialized);
}

export function validateInputs(value) {
  if (!Array.isArray(value) || value.length > 16) {
    throw Object.assign(new Error("A job may declare at most 16 inputs"), { status: 400, code: "INVALID_INPUTS" });
  }
  const ids = new Set();
  return value.map((entry) => {
    if (!plainObject(entry) || !/^[a-z0-9][a-z0-9_-]{0,79}$/u.test(entry.id || "")) {
      throw Object.assign(new Error("Invalid input descriptor"), { status: 400, code: "INVALID_INPUTS" });
    }
    if (ids.has(entry.id)) throw Object.assign(new Error("Duplicate input id"), { status: 400, code: "INVALID_INPUTS" });
    ids.add(entry.id);
    const bytes = Number(entry.bytes);
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > MAX_FILE_BYTES) {
      throw Object.assign(new Error("Invalid input size"), { status: 400, code: "INVALID_INPUTS" });
    }
    const digest = entry.sha256 === null || entry.sha256 === undefined ? null : String(entry.sha256);
    if (digest !== null && !/^sha256:[0-9a-f]{64}$/u.test(digest)) {
      throw Object.assign(new Error("Invalid input digest"), { status: 400, code: "INVALID_INPUTS" });
    }
    return {
      id: entry.id,
      name: safeName(entry.name, `${entry.id}.bin`),
      mime: String(entry.mime || "application/octet-stream").slice(0, 160),
      bytes,
      sha256: digest,
      uploaded: false,
    };
  });
}

export function validateNewJob(value) {
  const tool = toolById(String(value.toolId || ""));
  const operation = operationById(String(value.toolId || ""), String(value.operationId || ""));
  if (!tool || !operation) throw Object.assign(new Error("Unknown tool or operation"), { status: 404, code: "UNKNOWN_TOOL" });
  if (tool.deployment !== "local-toonbridge" || !operation.executable) {
    throw Object.assign(new Error("This operation cannot run in ToonBridge"), { status: 409, code: "TOOL_NOT_EXECUTABLE" });
  }
  if (["manual-adapter", "research-only"].includes(tool.maturity)) {
    throw Object.assign(new Error("This adapter is not executable"), { status: 409, code: "TOOL_NOT_EXECUTABLE" });
  }
  const profile = String(value.profile || "open");
  if (!["open", "community-gpl", "research-nc"].includes(profile)) {
    throw Object.assign(new Error("Unknown license profile"), { status: 400, code: "INVALID_PROFILE" });
  }
  if (tool.licenseClass === "noncommercial" && profile !== "research-nc") {
    throw Object.assign(new Error("Noncommercial tools require the Research NC profile"), { status: 403, code: "LICENSE_REJECTED" });
  }
  const id = remoteJobId();
  const timestamp = isoNow();
  return {
    schemaVersion: 1,
    id,
    remoteId: id,
    projectId: typeof value.projectId === "string" && value.projectId.trim() ? value.projectId.trim().slice(0, 160) : null,
    profile,
    toolId: tool.id,
    operationId: operation.id,
    status: "preparing",
    createdAt: timestamp,
    updatedAt: timestamp,
    progress: { value: 0, phase: "입력 파일 준비" },
    inputs: validateInputs(value.inputs || []),
    outputs: [],
    options: validateOptions(value.options || {}),
    failure: null,
    receipt: null,
  };
}

export function patternExpression(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`^${escaped.replaceAll("%04d", "[0-9]{4}").replaceAll("####", "[0-9]{4}")}$`, "u");
}

export function resolvedOutputFiles(record, outputSpec) {
  const directory = dirname(outputSpec.localPath);
  const name = basename(outputSpec.localPath);
  if (!name.includes("%04d") && !name.includes("####")) {
    return existsSync(outputSpec.localPath) ? [outputSpec.localPath] : [];
  }
  const expression = patternExpression(name);
  return readdirSync(directory)
    .filter((entry) => expression.test(entry))
    .sort()
    .map((entry) => assertInside(record.directory, join(directory, entry)));
}

export function sanitizedCommandDigest(record, plan) {
  const payload = JSON.stringify({
    toolId: record.job.toolId,
    operationId: record.job.operationId,
    binary: basename(plan.binary),
    args: plan.args.map((value) => value.replaceAll(record.directory, "$JOB")),
  });
  return sha256(payload);
}

export function processEnvironment(record) {
  const runtime = assertInside(record.directory, join(record.directory, "runtime"));
  const home = assertInside(runtime, join(runtime, "home"));
  const temporary = assertInside(runtime, join(runtime, "tmp"));
  const config = assertInside(runtime, join(runtime, "config"));
  const cache = assertInside(runtime, join(runtime, "cache"));
  const data = assertInside(runtime, join(runtime, "data"));
  const state = assertInside(runtime, join(runtime, "state"));
  const blenderConfig = assertInside(config, join(config, "blender"));
  const blenderScripts = assertInside(data, join(data, "blender-scripts"));
  const blenderData = assertInside(data, join(data, "blender-data"));
  const qgisConfig = assertInside(config, join(config, "qgis"));
  const inkscapeProfile = assertInside(config, join(config, "inkscape"));
  for (const directory of [
    home,
    temporary,
    config,
    cache,
    data,
    state,
    blenderConfig,
    blenderScripts,
    blenderData,
    qgisConfig,
    inkscapeProfile,
  ]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }
  return {
    PATH: process.env.PATH || "",
    HOME: home,
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: cache,
    XDG_DATA_HOME: data,
    XDG_STATE_HOME: state,
    BLENDER_USER_CONFIG: blenderConfig,
    BLENDER_USER_SCRIPTS: blenderScripts,
    BLENDER_USER_DATAFILES: blenderData,
    QGIS_CUSTOM_CONFIG_PATH: qgisConfig,
    INKSCAPE_PROFILE_DIR: inkscapeProfile,
    PYTHONNOUSERSITE: "1",
    LANG: process.env.LANG || "C.UTF-8",
    LC_ALL: process.env.LC_ALL || "C.UTF-8",
    TOONBRIDGE_JOB_DIR: record.directory,
    NO_COLOR: "1",
  };
}

export function writeBoundedLog(stream, chunk, state) {
  const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
  const remaining = Math.max(0, MAX_LOG_BYTES - state.bytes);
  if (remaining > 0) stream.write(buffer.subarray(0, remaining));
  state.bytes += buffer.length;
}
