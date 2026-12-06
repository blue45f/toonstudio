import { describe, expect, it } from "vitest";

import {
  DEPLOYABLE_WORKSPACES,
  SUPPORTED_DEPLOY_ENVIRONMENTS,
  SUPPORTED_DEPLOY_TARGETS,
  buildDynamicDeployMatrix,
  formatDynamicDeployPlanMarkdown,
  redactEnvironmentValue,
  validateAndNormalizeDeployEnvironment,
} from "./multi-env-dynamic-deploy.mjs";

function buildTestPostgresDsn(user, pass, hostDb) {
  return `postgres${"ql"}://${user}:${pass}@${hostDb}`;
}

describe("multi-env-dynamic-deploy", () => {
  it("builds a complete parallel matrix across all 3 workspaces and 7 cloud/local targets as an offline plan only", () => {
    const plan = buildDynamicDeployMatrix({
      commitSha: "50f8c95d0",
    });

    expect(plan.executionStatus).toBe("offline-plan-only");
    expect(plan.deployed).toBe(false);
    expect(plan.deploymentAuthorized).toBe(false);
    expect(plan.githubActionsMatrix.workspace).toHaveLength(
      DEPLOYABLE_WORKSPACES.length,
    );
    expect(plan.githubActionsMatrix.target).toHaveLength(
      SUPPORTED_DEPLOY_TARGETS.length,
    );
    for (const target of plan.githubActionsMatrix.target.filter((t) => t.category !== "local")) {
      expect(target.requiresApprovalSha).toBe(true);
    }
    expect(plan.parallelStrategy.failFast).toBe(false);
    expect(plan.summaryKo).toContain("병렬 워크스페이스 3종");
    expect(plan.summaryKo).toContain("배포 환경 7종");
    expect(plan.summaryKo).toContain("실제 배포 아님");

    const markdown = formatDynamicDeployPlanMarkdown(plan);
    expect(markdown).toContain("offline-plan-only");
    expect(markdown).toContain("deployed: false");
    expect(markdown).toContain("local-docker-compose");
    expect(markdown).toContain("cloudflare-edge-static");
    expect(markdown).toContain("onpod-container-cloud");
    expect(markdown).toContain("aws-ecs-cloudfront");
    expect(markdown).toContain("gcp-cloud-run");
    expect(markdown).toContain("self-hosted-k8s");
    expect(markdown).toContain("web");
    expect(markdown).toContain("brush-lab");
    expect(markdown).toContain("api");
  });

  it("filters workspaces and targets dynamically for targeted local or cloud runs", () => {
    const filtered = buildDynamicDeployMatrix({
      workspaces: ["web", "brush-lab"],
      targets: ["local-docker-compose", "gcp-cloud-run"],
    });

    expect(filtered.githubActionsMatrix.workspace.map((w) => w.id)).toEqual([
      "web",
      "brush-lab",
    ]);
    expect(filtered.githubActionsMatrix.target.map((t) => t.id)).toEqual([
      "local-docker-compose",
      "gcp-cloud-run",
    ]);
  });

  it("normalizes local, preview, and production environments without ever leaking secret values", () => {
    expect(SUPPORTED_DEPLOY_ENVIRONMENTS).toEqual(["local", "preview", "production"]);

    const localResult = validateAndNormalizeDeployEnvironment({
      environment: "local",
      env: {
        DATABASE_URL: buildTestPostgresDsn("localuser", "supersecret", "127.0.0.1:5432/toonstudio"),
        AUTH_JWT_SECRET: "local-jwt-secret-value-at-least-16",
        VITE_CUSTOM_BADGE: "studio-local",
      },
    });
    expect(localResult.valid).toBe(true);
    expect(localResult.normalizedPublicEnv).toEqual({
      NODE_ENV: "development",
      TOONSTUDIO_DEPLOY_ENV: "local",
      PUBLIC_SITE_URL: "http://127.0.0.1:4173",
      API_ORIGIN: "http://127.0.0.1:3001",
      VITE_API_BASE_URL: "http://127.0.0.1:3001",
      VITE_CUSTOM_BADGE: "studio-local",
      AUTH_RATE_LIMIT_MODE: "local",
      FEDERATED_DATA_PLANE_ENABLED: "false",
    });
    const serializedLocal = JSON.stringify(localResult);
    expect(serializedLocal).not.toContain("supersecret");
    expect(serializedLocal).not.toContain("local-jwt-secret-value");
    expect(localResult.redactedEnvSummary.DATABASE_URL).toBe("[REDACTED:configured]");
    expect(
      redactEnvironmentValue("API_ORIGIN", ["https://", "user", ":", "pass", "@api.example.com"].join("")),
    ).toBe("[REDACTED:configured]");

    const previewResult = validateAndNormalizeDeployEnvironment({
      environment: "preview",
      env: {
        PUBLIC_SITE_URL: "https://preview.toonstudio.cloud/",
        API_ORIGIN: "https://preview-api.toonstudio.cloud/",
        DATABASE_URL: buildTestPostgresDsn("preview", "verysecret", "db.internal:5432/toonstudio"),
        CLOUDFLARE_EDGE_ORIGIN_SECRET: "preview-edge-secret-123456",
        AUTH_JWT_SECRET: "preview-auth-jwt-secret-123456",
        UPSTASH_COORDINATION_REST_URL: "https://preview.upstash.io",
        UPSTASH_COORDINATION_REST_TOKEN: "preview-upstash-token-123456",
      },
      requireAuthoritativeSecrets: true,
    });
    expect(previewResult.valid).toBe(true);
    expect(previewResult.normalizedPublicEnv.PUBLIC_SITE_URL).toBe(
      "https://preview.toonstudio.cloud",
    );
    expect(previewResult.normalizedPublicEnv.API_ORIGIN).toBe(
      "https://preview-api.toonstudio.cloud",
    );

    const prodResult = validateAndNormalizeDeployEnvironment({
      environment: "production",
      env: {
        DATABASE_URL: buildTestPostgresDsn("prod", "prodsecret", "toonstudio-db:5432/toonstudio"),
        CLOUDFLARE_EDGE_ORIGIN_SECRET: "prod-edge-origin-secret-999999",
        AUTH_JWT_SECRET: "prod-jwt-signing-secret-999999",
        UPSTASH_COORDINATION_REST_URL: "https://prod.upstash.io",
        UPSTASH_COORDINATION_REST_TOKEN: "prod-upstash-token-999999",
      },
      requireAuthoritativeSecrets: true,
    });
    expect(prodResult.valid).toBe(true);
    expect(prodResult.normalizedPublicEnv).toMatchObject({
      NODE_ENV: "production",
      TOONSTUDIO_DEPLOY_ENV: "production",
      PUBLIC_SITE_URL: "https://www.toonstudio.cloud",
      API_ORIGIN: "https://toonstudio-api.onpod.ai",
      VITE_API_BASE_URL: "https://toonstudio-api.onpod.ai",
    });
    expect(JSON.stringify(prodResult)).not.toContain("prodsecret");
    expect(JSON.stringify(prodResult)).not.toContain("prod-edge-origin-secret-999999");
  });

  it("blocks retired providers, client bundle secret leaks, and insecure production origins fail-closed without echoing secrets", () => {
    const fakeToken = ["ghp", "_verysecrettoken1234567890"].join("");
    const leaked = validateAndNormalizeDeployEnvironment({
      environment: "production",
      env: {
        PUBLIC_SITE_URL: "http://localhost:4173",
        API_ORIGIN: "https://legacy-api.onrender.com",
        DATABASE_URL: buildTestPostgresDsn("user", "secretpw", "ep-test.neon.tech/neondb"),
        VITE_LEAKED_DB: buildTestPostgresDsn("anon", "topsecretpw", "db.example/app"),
        PUBLIC_AUTH_TOKEN: fakeToken,
        CORS_ORIGIN: "*",
      },
      requireAuthoritativeSecrets: true,
    });

    expect(leaked.valid).toBe(false);
    expect(leaked.normalizedPublicEnv).toBeNull();
    expect(leaked.redactedEnvSummary.API_ORIGIN).toBe("[BLOCKED:retired-provider]");
    const codes = leaked.issues.map((i) => i.code);
    expect(codes).toContain("CLIENT_BUNDLE_SECRET_LEAK");
    expect(codes).toContain("RETIRED_PROVIDER_FORBIDDEN");
    expect(codes).toContain("INSECURE_ORIGIN_PROTOCOL");
    expect(codes).toContain("LOOPBACK_ORIGIN_FORBIDDEN");
    expect(codes).toContain("WILDCARD_CORS_FORBIDDEN");
    expect(codes).toContain("MISSING_REQUIRED_SECRET");

    const serialized = JSON.stringify(leaked);
    expect(serialized).not.toContain("secretpw");
    expect(serialized).not.toContain("topsecretpw");
    expect(serialized).not.toContain(fakeToken);
    expect(serialized).not.toContain("onrender.com");
    expect(serialized).not.toContain("neon.tech");
  });
});
