#!/usr/bin/env node
/** 읽기 전용 운영 전환 검사. 실패 증거도 저장하고 종료 코드 1로 반환한다. */
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  auditLiveRelease, buildLocalRelease, captureLiveRelease, DEFAULT_CONCURRENCY,
  normalizeReleaseBaseUrl, RELEASE_SCHEMA, stageRetainedWebAssets, verifyWebReleaseTransition,
} from "./lib/web-release-transition.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function writeJson(filename, value) {
  mkdirSync(dirname(filename), { recursive: true });
  const temporary = `${filename}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, filename);
}

function readSnapshot(filename) {
  try {
    const info = lstatSync(filename);
    if (!info.isFile() || info.size > 32 * 1024 * 1024) throw new Error();
    return JSON.parse(readFileSync(filename, "utf8"));
  } catch {
    throw new Error("배포 전 증거 JSON이 없거나 손상됐거나 크기 한도를 초과했습니다. capture를 다시 실행하세요.");
  }
}

export async function runWebReleaseCheck(argv) {
  const { positionals, values } = parseArgs({ args: argv, allowPositionals: true, options: {
    dist: { type: "string", default: "dist" }, sha: { type: "string" },
    snapshot: { type: "string" }, report: { type: "string" }, "previous-dist": { type: "string" },
    "previous-sha": { type: "string" }, "base-url": { type: "string", default: "https://www.toonstudio.cloud" },
    "timeout-ms": { type: "string", default: "20000" }, concurrency: { type: "string" },
    help: { type: "boolean" },
  } });
  if (values.help) {
    console.log(`사용법: node scripts/verify-web-release-transition.mjs capture|stage|preview|verify --dist dist --sha <40자리 SHA> --snapshot artifacts/cloud-deploy/web-before.json --report artifacts/cloud-deploy/web-transition.json [--concurrency ${DEFAULT_CONCURRENCY}]\nstage는 --previous-dist에 이전 빌드 보관본 경로가 필요합니다.\n배포 전 preview는 --base-url에 loopback 주소가 필요합니다.\n운영 읽기 점검: node scripts/verify-web-release-transition.mjs audit --report artifacts/cloud-deploy/web-audit.json\n상대 경로는 저장소 루트 기준이다. 실제 배포·원고 쓰기·브라우저 동작은 실행하지 않는다.`);
    return 0;
  }
  const operation = positionals[0];
  if (positionals.length !== 1 || !["capture", "stage", "preview", "verify", "audit"].includes(operation) || !values.report) {
    throw new Error("capture|stage|preview|verify|audit와 --report 경로가 필요합니다. --help로 사용법을 확인하세요.");
  }
  const reportPath = resolve(ROOT, values.report);
  const snapshotPath = values.snapshot ? resolve(ROOT, values.snapshot) : null;
  if (snapshotPath === reportPath) throw new Error("snapshot과 report는 다른 파일이어야 합니다.");
  let result = { schema: RELEASE_SCHEMA, scope: operation === "stage" ? "local-release-staged-assets" : operation === "preview" ? "local-http-release-preview" : "public-http-release-transition", operation, ok: false,
    browserVerified: false, fullStudioVerified: false, checkedAt: new Date().toISOString(), checks: [] };
  try {
    const baseUrl = normalizeReleaseBaseUrl(values["base-url"]);
    const options = { baseUrl, timeoutMs: Number(values["timeout-ms"]) };
    if (values.concurrency !== undefined) {
      const rawConcurrency = values.concurrency.trim();
      const parsedConcurrency = Number(rawConcurrency);
      if (!rawConcurrency || !Number.isFinite(parsedConcurrency)) {
        throw new Error("동시 요청 수(--concurrency)는 1~64 사이의 숫자여야 합니다.");
      }
      options.concurrency = parsedConcurrency;
    }
    if (operation === "audit") {
      result = { ...result, ...await auditLiveRelease(options) };
    } else {
      if (!snapshotPath) throw new Error("capture·stage·preview·verify에는 --snapshot이 필요합니다.");
      const distDirectory = resolve(ROOT, values.dist);
      const target = buildLocalRelease({ distDirectory, releaseSha: values.sha });
      if (operation === "capture") {
        const archiveDirectory = `${snapshotPath}.${process.pid}.prev-dist`;
        rmSync(archiveDirectory, { recursive: true, force: true });
        mkdirSync(archiveDirectory, { recursive: true, mode: 0o700 });
        try {
          const previous = await captureLiveRelease({
            ...options,
            expectedSha: values["previous-sha"],
            targetSha: target.releaseSha,
            archiveDirectory,
          });
          // 이전 운영 JS/CSS 청크를 후보 dist/assets/에 보존해 롤링 전환 중 열린 탭의 청크 404를 방지한다.
          const staged = stageRetainedWebAssets({
            previous,
            target,
            previousDist: archiveDirectory,
            distDirectory,
          });
          // 입력 산출물과 이전 운영 증거를 결합하여 다음 단계의 파일 바꿔치기를 탐지한다.
          writeJson(snapshotPath, { ...previous, target });
          result = { ...result, ok: true, baseUrl, previousReleaseSha: previous.releaseSha,
            previousBuildId: previous.buildId, targetReleaseSha: target.releaseSha, targetBuildId: target.buildId,
            coverage: previous.coverage, ...staged, checks: previous.observations };
        } finally {
          rmSync(archiveDirectory, { recursive: true, force: true });
        }
      } else {
        const previous = readSnapshot(snapshotPath);
        if (JSON.stringify(previous.target) !== JSON.stringify(target)) throw new Error("배포 전 검사 이후 로컬 산출물이 변경됐습니다. 다시 빌드·검사하세요.");
        if (operation === "stage") {
          if (!values["previous-dist"]) throw new Error("stage에는 --previous-dist가 필요합니다.");
          const staged = stageRetainedWebAssets({ previous, target, previousDist: resolve(ROOT, values["previous-dist"]), distDirectory });
          result = { ...result, ok: true, previousReleaseSha: previous.releaseSha, targetReleaseSha: target.releaseSha, ...staged };
        } else {
          result = { ...result, ...await verifyWebReleaseTransition({ ...options, previous, target, preview: operation === "preview" }) };
        }
      }
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message : "운영 전환 검사를 완료하지 못했습니다.";
    result.checks = error.observations ?? result.checks;
  }
  writeJson(reportPath, result);
  console.log(`[web-release-transition] ${operation}: ${result.ok ? "통과" : "실패"}; HTTP 관측 ${result.checks.length}개; 보고서 ${reportPath}`);
  if (!result.ok) console.error(result.error ?? "전환 검사 실패: 보고서의 실패 항목을 확인하세요.");
  return result.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runWebReleaseCheck(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((error) => {
    console.error(error instanceof Error ? error.message : "운영 전환 검사 입력 오류");
    process.exitCode = 1;
  });
}
