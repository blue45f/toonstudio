#!/usr/bin/env node

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CLOUDFLARE_R2_LARGE_ASSET_BUCKET } from "../deploy/cloudflare-static/src/large-static-assets";

import { isCloudflareAccountId, readLocalWranglerOAuthToken } from "./lib/cloudflare-local-oauth.mjs";
import { estimateStandardMonthlyCost, planR2StorageBudget } from "./lib/r2-storage-budget.mjs";
import { listR2Objects } from "./sync-cloudflare-r2-assets.mts";

/** 객체 본문을 읽거나 변경하지 않고 공개 에셋 버킷의 목록만 집계한다. */
export async function auditCloudflareR2Storage(useLocalOAuth = false) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!isCloudflareAccountId(accountId)) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID에 점검할 계정 ID를 지정해 주세요.");
  }
  const token = useLocalOAuth ? readLocalWranglerOAuthToken() : process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!token) throw new Error("R2 목록 읽기 권한이 있는 인증 또는 --wrangler-oauth가 필요합니다.");
  const observedAt = new Date().toISOString();
  const objects = await listR2Objects(accountId!, token);
  const storage = planR2StorageBudget({ remoteObjects: objects, uploads: [] });
  const storageClasses: Record<string, { objects: number; payloadBytes: number }> = {};
  for (const object of objects.values()) {
    const name = object.storageClass === "Standard" || object.storageClass === "InfrequentAccess"
      ? object.storageClass : "unknown";
    const group = storageClasses[name] ?? { objects: 0, payloadBytes: 0 };
    group.objects += 1;
    group.payloadBytes += object.size;
    storageClasses[name] = group;
  }
  const storageGbMonths = storage.currentBytes / 1_000_000_000;
  const scenario = { storageGbMonths, usageKind: "inventory-scenario" as const };
  return {
    observedAt,
    completedAt: new Date().toISOString(),
    bucket: CLOUDFLARE_R2_LARGE_ASSET_BUCKET,
    objectCount: objects.size,
    inventoryComplete: true,
    storageClasses,
    storage,
    monthlyStorageScenario: {
      assumptions: [
        "목록의 모든 객체가 Standard이고 같은 용량을 한 달 유지한다고 가정합니다.",
        "계정의 다른 버킷과 서비스가 무료 할당을 사용하지 않는다고 가정합니다.",
        "메타데이터·요청 횟수·IA 회수·multipart·동시 쓰기와 실제 월별 청구량은 측정하지 않았습니다.",
      ],
      beforeIncrease: estimateStandardMonthlyCost({ ...scenario, storageRateUsdPerGbMonth: 0.015 }),
      afterIncrease: estimateStandardMonthlyCost({ ...scenario, storageRateUsdPerGbMonth: 0.0185 }),
      existingPayAsYouGoEffectiveDate: "2027-03-15",
      newPayAsYouGoEffectiveDate: "2027-01-01",
      accountSubscriptionVerified: false,
      allObjectsStandard: (storageClasses.Standard?.objects ?? 0) === objects.size,
    },
    actionsPerformed: ["ListObjects"],
    automaticDeletionEnabled: false,
  };
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--wrangler-oauth")) {
    throw new Error("사용법: pnpm exec tsx scripts/audit-cloudflare-r2-storage.mts [--wrangler-oauth]");
  }
  // 로컬 인증 CLI가 저장소 의존성을 찾도록 호출 위치를 고정한다.
  process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
  const report = await auditCloudflareR2Storage(args.includes("--wrangler-oauth"));
  console.log(JSON.stringify(report, null, 2));
}
