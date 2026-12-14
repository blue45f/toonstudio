import crypto from "node:crypto";
import { inspectRenderEvidence } from "./render-evidence-decoder.mjs";

export const GENERATION_EVIDENCE_SCHEMA = "toonstudio.3d-generation-evidence/1";
export const RIGHTS_EVIDENCE_SCHEMA = "toonstudio.3d-rights-evidence/1";
export const POSTPROCESS_EVIDENCE_SCHEMA = "toonstudio.3d-postprocess-evidence/1";

const SHA = /^(?:sha256:)?([a-f0-9]{64})$/iu;
const PLACEHOLDER = /^(?:offline|fixture|mock|example|sample|test|unknown|none)(?:[-_: ]|$)/iu;
const sha256 = (bytes) => `sha256:${crypto.createHash("sha256").update(bytes).digest("hex")}`;
const normalizeSha = (value) => typeof value === "string" && SHA.test(value) ? `sha256:${SHA.exec(value)[1].toLowerCase()}` : null;
const text = (value) => typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 512;
const timestamp = (value) => text(value) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value) && Number.isFinite(Date.parse(value));

function isPolicyUrl(value, provider) {
  try {
    const url = new URL(value);
    const domain = provider === "meshy" ? "meshy.ai" : "tripo3d.ai";
    return url.protocol === "https:" && !url.username && !url.password && !url.search
      && (url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  } catch { return false; }
}

/**
 * 보존된 증빙의 SHA·식별자·상태를 검사한다. 서명 없는 로컬 보고서는 제공자나
 * Blender 실행의 독립적인 증명이 아니므로 원격 조회/실행 완료로 표시하지 않는다.
 */
export function verifyAssetReleaseEvidence(asset, {
  assetId, glbSha256, inputArtworkSha256, outputHashes, readFile, validateSourceGlb, detectLeaks = () => [],
}) {
  const violations = [];
  const fail = (message) => violations.push(`${assetId}: ${message}`);
  const check = (condition, message) => { if (!condition) fail(message); };
  const references = {};

  const readVerified = (reference, label, json = true) => {
    const expected = normalizeSha(reference?.sha256);
    if (!reference || !text(reference.file) || !expected) {
      fail(`${label}: 파일 경로와 SHA-256 증빙이 필수입니다.`);
      return null;
    }
    try {
      const bytes = readFile(reference.file, json ? 1_048_576 : 33_554_432);
      if (bytes.length === 0 || sha256(bytes) !== expected) {
        fail(`${label}: 보존한 증빙 파일의 SHA-256이 불일치하거나 비어 있습니다.`);
        return null;
      }
      const safeReference = { file: reference.file, sha256: expected };
      if (!json) return { bytes, reference: safeReference };
      let report;
      try { report = JSON.parse(bytes.toString("utf8")); }
      catch { fail(`${label}: 증빙 JSON을 읽을 수 없습니다.`); return null; }
      if (!report || typeof report !== "object" || Array.isArray(report)) {
        fail(`${label}: 증빙 JSON 객체가 필요합니다.`); return null;
      }
      violations.push(...detectLeaks(report, `${assetId}.${label}`));
      references[label] = safeReference;
      return report;
    } catch {
      fail(`${label}: 안전한 팩 내부 증빙 파일을 읽을 수 없습니다.`);
      return null;
    }
  };

  check(["meshy", "tripo", "tripo3d"].includes(asset.provider), "명시적인 지원 provider가 필요합니다.");
  check(text(asset.providerModel) && !PLACEHOLDER.test(asset.providerModel), "실제 providerModel 식별자가 필요합니다.");
  check(text(asset.providerTaskId) && !PLACEHOLDER.test(asset.providerTaskId), "실제 providerTaskId가 필요하며 오프라인·예제 식별자는 사용할 수 없습니다.");
  check(asset.licenseClass === "paid-api-commercial", "명시적인 licenseClass=paid-api-commercial이 필요합니다.");
  check(asset.no3dAiTrainingClause === true, "no3dAiTrainingClause=true 권리 선언이 필요합니다.");
  const generation = readVerified(asset.generationEvidence, "generationEvidence");
  const rights = readVerified(asset.rightsEvidence, "rightsEvidence");
  const postprocess = readVerified(asset.blenderPostprocessEvidence, "blenderPostprocessEvidence");

  const identity = (report, label) => {
    check(report.assetId === assetId, `${label}: assetId가 불일치합니다.`);
    check(report.provider === asset.provider && report.providerModel === asset.providerModel, `${label}: provider/model이 불일치합니다.`);
    check(report.providerTaskId === asset.providerTaskId, `${label}: 생성 task 식별자가 불일치합니다.`);
    check(normalizeSha(report.inputArtworkSha256) === inputArtworkSha256, `${label}: 입력 아트워크 SHA-256이 불일치합니다.`);
  };

  let generatedGlbSha256 = null;
  if (generation) {
    check(generation.schema === GENERATION_EVIDENCE_SCHEMA, "generationEvidence: 지원하는 증빙 schema가 필요합니다.");
    identity(generation, "generationEvidence");
    check(generation.origin === "provider-response" && generation.status === "succeeded" && timestamp(generation.completedAt), "generationEvidence: 완료된 제공자 작업의 보존 기록이 필요합니다.");
    const source = readVerified(generation.sourceGlb, "generationSource", false);
    if (source) {
      try {
        validateSourceGlb(source.bytes);
        generatedGlbSha256 = source.reference.sha256;
        references.generationSource = source.reference;
      } catch { fail("generationEvidence: 원본 GLB 구조 검증에 실패했습니다."); }
    }
  }

  if (rights) {
    check(rights.schema === RIGHTS_EVIDENCE_SCHEMA, "rightsEvidence: 지원하는 증빙 schema가 필요합니다.");
    identity(rights, "rightsEvidence");
    check(rights.status === "approved" && text(rights.reviewedBy) && timestamp(rights.reviewedAt), "rightsEvidence: 검토자와 검토 시각이 있는 명시적인 권리 승인이 필요합니다.");
    check(rights.basis === "paid-provider-plan" && rights.paidPlanAtGeneration === true
      && text(rights.accountPlan) && !/^(?:free|trial|unknown|none)$/iu.test(rights.accountPlan), "rightsEvidence: 생성 시점의 유료 플랜 근거가 필요합니다.");
    check(rights.licenseClass === asset.licenseClass && rights.commercialUse === true
      && rights.redistributionAllowed === true && rights.inputRightsConfirmed === true
      && rights.no3dAiTrainingClause === true, "rightsEvidence: 상업 이용·재배포·입력 권리·학습 금지 승인이 미충족입니다.");
    check(isPolicyUrl(rights.policyUrl, asset.provider), "rightsEvidence: 해당 제공자의 공식 HTTPS 권리 정책 출처가 필요합니다.");
    check(generatedGlbSha256 !== null && normalizeSha(rights.generatedGlbSha256) === generatedGlbSha256
      && normalizeSha(rights.glbSha256) === glbSha256, "rightsEvidence: 원본/출력 GLB SHA-256이 불일치합니다.");
  }

  const renderReferences = [];
  if (postprocess) {
    check(postprocess.schema === POSTPROCESS_EVIDENCE_SCHEMA && postprocess.assetId === assetId, "blenderPostprocessEvidence: 증빙 schema/assetId가 불일치합니다.");
    check(postprocess.tool === "blender" && text(postprocess.toolVersion) && postprocess.executed === true
      && postprocess.exitCode === 0 && timestamp(postprocess.completedAt), "blenderPostprocessEvidence: 성공한 실제 Blender 실행 기록이 필요합니다.");
    check(generatedGlbSha256 !== null && normalizeSha(postprocess.inputGlbSha256) === generatedGlbSha256, "blenderPostprocessEvidence: 처리한 원본 GLB SHA-256이 불일치합니다.");
    const outputs = Array.isArray(postprocess.outputs) ? postprocess.outputs : [];
    const renders = Array.isArray(postprocess.renders) ? postprocess.renders : [];
    for (const outputHash of new Set(outputHashes)) {
      const matches = outputs.filter((output) => normalizeSha(output?.glbSha256) === outputHash);
      check(matches.length === 1, "blenderPostprocessEvidence: 각 출력과 LOD에 대응하는 단일 검사 기록이 필요합니다.");
      const output = matches[0];
      if (output) {
        check(output.groundingZ0 === true && output.metricScaleMeters === 1
          && output.delightAlbedo === true && output.partPivotHierarchy === true, "blenderPostprocessEvidence: 접지·미터 단위·재질·파트 후처리 결과가 미충족입니다.");
        check(output.manifoldGate?.executed === true && ["nonManifoldEdges", "looseVertices", "zeroAreaFaces"].every((key) => output.manifoldGate[key] === 0), "blenderPostprocessEvidence: 실행된 토폴로지 검사와 0결함 결과가 필요합니다.");
      }
      const views = renders.filter((render) => normalizeSha(render?.glbSha256) === outputHash);
      check(views.length > 0, "blenderPostprocessEvidence: 각 출력과 LOD의 실제 렌더 증빙이 필요합니다.");
      for (const render of views) {
        check(render.executed === true && render.passed === true && text(render.view), "blenderPostprocessEvidence: 렌더 실행 및 검토 결과가 미충족입니다.");
        const image = readVerified(render, "renderEvidence", false);
        if (image) {
          try {
            const decoded = inspectRenderEvidence(image.bytes);
            renderReferences.push({ ...image.reference, glbSha256: outputHash, view: render.view, ...decoded });
          } catch (error) { fail(`renderEvidence: ${error.message}`); }
        }
      }
    }
  }

  return {
    status: violations.length === 0 ? "reviewable" : "quarantined", violations,
    rightsBom: rights && violations.length === 0 ? {
      licenseClass: rights.licenseClass, commercialUse: rights.commercialUse, no3dAiTrainingClause: rights.no3dAiTrainingClause,
      provider: asset.provider, providerModel: asset.providerModel, providerTaskId: asset.providerTaskId,
      inputArtworkSha256, generatedGlbSha256, glbSha256, policyUrl: rights.policyUrl,
      evidence: references.rightsEvidence, verification: "hash-bound-owner-reviewed-evidence", providerContacted: false,
    } : null,
    blenderPostprocess: postprocess && violations.length === 0 ? {
      verification: "hash-bound-supplied-execution-report", executedByVerifier: false,
      blenderVersion: postprocess.toolVersion, evidence: references.blenderPostprocessEvidence,
      outputs: postprocess.outputs, renders: renderReferences,
    } : null,
    evidence: { method: "offline-file-and-sha256-consistency", providerContacted: false, toolsExecutedByVerifier: [], references },
  };
}
