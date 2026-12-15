import { spawnSync } from "node:child_process";

const tests = [
  "apps/web/src/domains/creator/assets/marketplace-cc0.test.ts",
  "apps/web/src/domains/creator/assets/marketplace-cc0-model.test.ts",
  "apps/web/src/domains/market/components/MarketCc0AssetPreview.test.tsx",
  "apps/web/src/domains/creator/workspace/community-marketplace.test.ts",
  "apps/web/src/domains/creator/studio-creator-pack-runtime.test.ts",
  "apps/web/src/domains/creator/assets/marketplace-deep-link.test.ts",
  "apps/web/src/domains/creator/StudioCommunityMarketplacePanel.test.tsx",
  "apps/web/src/domains/creator/workspace/StudioCommunityMarketplacePanel.race.test.tsx",
  "apps/web/src/domains/creator/studio-host-architecture-ratchet.test.ts",
  "apps/web/src/domains/market/components/MarketResourceDetailArticle.test.tsx",
  "apps/web/src/domains/market/models/market-studio-handoff.test.ts",
];
const commands = [
  ["exec", "vitest", "run", ...tests],
  ["scripts/ci-shared-typecheck.mjs", "reuse-or-run"],
  ["exec", "tsx", "scripts/verify-market-cc0-bytes.mts"],
  ["exec", "tsx", "scripts/verify-market-cc0-browser.mts"],
];
const testEnv = { ...process.env };
delete testEnv.GITHUB_TOKEN;
for (const args of commands) {
  const isTypecheck = args[0] === "scripts/ci-shared-typecheck.mjs";
  const command = isTypecheck ? process.execPath : "pnpm";
  console.log(`\n> ${isTypecheck ? "node" : "pnpm"} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", env: isTypecheck ? process.env : testEnv });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
