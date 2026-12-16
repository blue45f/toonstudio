import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

import { build, type InlineConfig, type Plugin } from "vite";

export const ADMIN_AI_OPERATIONS_BASE = "/admin/platform/ai-operations/";
export const ADMIN_QUALITY_BASE = "/admin/platform/quality/";
export const ADMIN_WORKSPACE_BASE = "/admin/workspace/";
export const ADMIN_BUSINESS_PLAN_BASE = "/admin/growth/business-plan/";
export const ADMIN_PRODUCTION_CHANGES_BASE = "/admin/production/changes/";

const ADMIN_CONSOLE_ENTRY_BASES = [
  "/admin/",
  "/admin/overview/",
  "/admin/analytics/traffic/",
  "/admin/analytics/web-vitals/",
  "/admin/users/members/",
  "/admin/trust/cases/",
  "/admin/trust/community/",
  "/admin/monetization/plans/",
  "/admin/monetization/revenue/",
  "/admin/monetization/supporters/",
  "/admin/monetization/creator-support/",
  "/admin/monetization/funding/",
  "/admin/growth/inquiries/",
  "/admin/growth/promotions/",
  "/admin/engagement/announcements/",
  "/admin/platform/operations/",
  "/admin/security/access/",
  "/admin/security/audit/",
  "/admin/members/",
  "/admin/community/",
  "/admin/integrations/",
  "/admin/web-vitals/",
] as const;

interface AdminQualityEntryOptions {
  readonly repositoryRoot: string;
  readonly buildAdmin?: (config: InlineConfig) => Promise<unknown>;
}

/** 앱 소스를 공유하지 않고 관리자 빌드 산출물만 같은 출처의 하위 경로에 조립한다. */
export function adminQualityEntryPlugin({ repositoryRoot, buildAdmin = build }: AdminQualityEntryOptions): Plugin {
  let outputDirectory: string | undefined;

  return {
    name: "toonstudio-admin-quality-entry",
    apply: "build",
    configResolved(config) {
      outputDirectory = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      if (!outputDirectory) throw new Error("관리자 검증 보드의 Web 출력 경로를 확인할 수 없습니다.");
      // 별도 Vite 설정으로 빌드하므로 Web manifest와 Studio 청크 소유권을 덮어쓰지 않는다.
      await buildAdmin({
        configFile: path.resolve(repositoryRoot, "apps/admin-web/vite.config.ts"),
        base: ADMIN_QUALITY_BASE,
        build: {
          outDir: path.join(outputDirectory, "admin/platform/quality"),
          emptyOutDir: true,
          manifest: false,
        },
      });
      // 같은 관리자 번들을 한 번만 만들고 경로별 문서 진입점을 제공한다.
      // 절대 자산 경로는 quality/assets를 유지하므로 Web·Studio 자산과 충돌하지 않는다.
      for (const base of [
        ADMIN_WORKSPACE_BASE,
        ADMIN_BUSINESS_PLAN_BASE,
        ADMIN_AI_OPERATIONS_BASE,
        ADMIN_PRODUCTION_CHANGES_BASE,
        ...ADMIN_CONSOLE_ENTRY_BASES,
      ]) {
        const entryDirectory = path.join(outputDirectory, base.slice(1));
        await mkdir(entryDirectory, { recursive: true });
        await copyFile(path.join(outputDirectory, "admin/platform/quality/index.html"), path.join(entryDirectory, "index.html"));
      }
    },
  };
}
