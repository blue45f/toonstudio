import { pathToFileURL } from "node:url";

const GROUPS = {
  cloudflare: [
    ["HAS_CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID"],
    ["HAS_CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_TOKEN"],
  ],
  onpod: [["HAS_ONPOD_DEPLOY_TOKEN", "ONPOD_DEPLOY_TOKEN"]],
};

export function requiredCloudDeploymentInputs(target, env) {
  if (!Object.hasOwn(GROUPS, target)) throw new Error("알 수 없는 운영 배포 대상입니다.");
  const required = [...GROUPS[target]];
  if (target === "onpod") {
    if (env.SYNC_API_ENV !== "true" && env.SYNC_API_ENV !== "false") {
      throw new Error("API 환경 동기화 여부가 배포 계획에서 결정되지 않았습니다.");
    }
    if (env.SYNC_API_ENV === "true") required.push(["HAS_ONPOD_API_ENV_JSON", "ONPOD_API_ENV_JSON"]);
  }
  return required.filter(([presence]) => env[presence] !== "true").map(([, name]) => name);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const missing = requiredCloudDeploymentInputs(process.argv[2], process.env);
    for (const name of missing) {
      console.error(`::error::GitHub production-deploy 환경 설정 누락: ${name}`);
    }
    if (missing.length) process.exitCode = 1;
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
