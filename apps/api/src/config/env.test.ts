import { describe, expect, it, vi } from "vitest";

import { validateEnv } from "./env";

describe("production domain environment validation", () => {
  it("accepts the canonical Toon Studio host and OAuth/web origins", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({
      NODE_ENV: "test",
      CANONICAL_HOST: "www.toonstudio.cloud",
      OAUTH_REDIRECT_BASE_URL: "https://www.toonstudio.cloud",
      WEB_APP_BASE_URL: "https://www.toonstudio.cloud",
      API_CORS_ALLOWED_ORIGINS:
        "https://www.toonstudio.cloud,https://toonstudio.cloud",
    }, logger)).toMatchObject({
      CANONICAL_HOST: "www.toonstudio.cloud",
      OAUTH_REDIRECT_BASE_URL: "https://www.toonstudio.cloud",
      WEB_APP_BASE_URL: "https://www.toonstudio.cloud",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns non-fatally when CANONICAL_HOST contains a scheme or path", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({
      NODE_ENV: "test",
      CANONICAL_HOST: "https://www.toonstudio.cloud/path",
    }, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("fails closed for missing or weak production session HMAC secrets", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(() =>
      validateEnv({ NODE_ENV: "production" }, logger),
    ).toThrow(/AUTH_SESSION_SECRET/u);
    expect(() =>
      validateEnv(
        {
          NODE_ENV: "production",
          AUTH_SESSION_SECRET: "too-short",
        },
        logger,
      ),
    ).toThrow(/32 UTF-8 bytes/u);
    expect(JSON.stringify(logger)).not.toContain("too-short");
  });

  it("does not require unrelated auth secrets in the isolated production capability worker", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({
      NODE_ENV: "production",
      API_RUNTIME_ROLE: "capability-worker",
      BACKEND_CAPABILITY_WORKER_ENABLED: "true",
    }, logger)).toMatchObject({
      API_RUNTIME_ROLE: "capability-worker",
      BACKEND_CAPABILITY_WORKER_ENABLED: "true",
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("requires a strong state secret only when production OAuth state is used", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const sessionSecret =
      "production-session-secret-with-at-least-32-bytes";

    expect(
      validateEnv(
        {
          NODE_ENV: "production",
          AUTH_SESSION_SECRET: sessionSecret,
          GOOGLE_OAUTH_CLIENT_ID: "public-google-client-id",
        },
        logger,
      ),
    ).toMatchObject({
      AUTH_SESSION_SECRET: sessionSecret,
    });
    expect(() =>
      validateEnv(
        {
          NODE_ENV: "production",
          AUTH_SESSION_SECRET: sessionSecret,
          GOOGLE_OAUTH_CLIENT_SECRET: "configured-code-flow-secret",
        },
        logger,
      ),
    ).toThrow(/AUTH_STATE_SECRET/u);
    expect(
      validateEnv(
        {
          NODE_ENV: "production",
          AUTH_SESSION_SECRET: sessionSecret,
          AUTH_STATE_SECRET:
            "production-state-secret-with-at-least-32-bytes",
          GOOGLE_OAUTH_CLIENT_SECRET: "configured-code-flow-secret",
        },
        logger,
      ),
    ).toMatchObject({
      AUTH_SESSION_SECRET: sessionSecret,
    });
  });
});

describe("production OAuth alias state authority", () => {
  it.each([
    "KAKAO_OAUTH_CLIENT_ID", "KAKAO_OAUTH_CLIENT_SECRET",
    "NAVER_CLIENT_ID", "NAVER_CLIENT_SECRET",
    "GITHUB_OAUTH_CLIENT_ID", "GITHUB_OAUTH_CLIENT_SECRET",
    "APPLE_SERVICE_ID", "APPLE_CLIENT_ID",
  ])("requires state signing before accepting %s, and validates the supplied alias", (key) => {
    const source = { NODE_ENV: "production", AUTH_SESSION_SECRET: "fixture-session-secret-with-at-least-32-bytes", [key]: "fixture-oauth-alias-value" };
    const logger = { warn: vi.fn(), error: vi.fn() };
    expect(() => validateEnv(source, logger)).toThrow(/AUTH_STATE_SECRET/u);
    expect(validateEnv({ ...source, AUTH_STATE_SECRET: "fixture-state-secret-with-at-least-32-bytes" }, logger)).toMatchObject({ [key]: "fixture-oauth-alias-value" });
  });
});

describe("Sign in with Apple environment validation", () => {
  it("accepts the Services ID and Apple signing-key metadata", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const privateKey = `-----BEGIN PRIVATE KEY-----\n${"A".repeat(128)}\n-----END PRIVATE KEY-----`;
    expect(validateEnv({
      NODE_ENV: "test",
      APPLE_SERVICE_ID: "cloud.toonstudio.web",
      APPLE_TEAM_ID: "TEAMID1234",
      APPLE_KEY_ID: "KEYID12345",
      APPLE_PRIVATE_KEY: privateKey,
    }, logger)).toMatchObject({
      APPLE_SERVICE_ID: "cloud.toonstudio.web",
      APPLE_TEAM_ID: "TEAMID1234",
      APPLE_KEY_ID: "KEYID12345",
      APPLE_PRIVATE_KEY: privateKey,
    });
  });

  it("rejects malformed Apple team and key identifiers", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    expect(validateEnv({
      NODE_ENV: "test",
      APPLE_SERVICE_ID: "cloud.toonstudio.web",
      APPLE_TEAM_ID: "too-short",
      APPLE_KEY_ID: "bad-key",
      APPLE_PRIVATE_KEY: "x".repeat(120),
    }, logger)).toBeNull();
  });
});

describe("Kakao webhook environment validation", () => {
  it("accepts a numeric app id, admin key, and explicit demo toggle", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    expect(validateEnv({
      NODE_ENV: "test",
      AUTH_SOCIAL_DEMO_ENABLED: "false",
      KAKAO_APP_ID: "1578766",
      KAKAO_ADMIN_KEY: "fixture-admin-key",
    }, logger)).toMatchObject({
      AUTH_SOCIAL_DEMO_ENABLED: "false",
      KAKAO_APP_ID: "1578766",
      KAKAO_ADMIN_KEY: "fixture-admin-key",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns and returns null for a malformed app id", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    expect(validateEnv({
      NODE_ENV: "test",
      KAKAO_APP_ID: "not-an-app-id",
      KAKAO_ADMIN_KEY: "fixture-admin-key",
    }, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});

describe("authentication boundary environment validation", () => {
  it("accepts explicit auth proxy/rate-limit boundary values", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          AUTH_RATE_LIMIT_MODE: "single-instance-local",
          AUTH_DISTRIBUTED_RATE_LIMIT_ENABLED: "false",
          AUTH_TRUSTED_PROXY_ENABLED: "true",
          AUTH_TRUSTED_PROXY_IPS: "203.0.113.10,2001:db8::10",
          AUTH_TRUSTED_CLIENT_IP_HEADER: "x-forwarded-for",
          AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS: "8",
        },
        logger,
      ),
    ).toMatchObject({
      AUTH_DISTRIBUTED_RATE_LIMIT_ENABLED: "false",
      AUTH_RATE_LIMIT_MODE: "single-instance-local",
      AUTH_TRUSTED_PROXY_ENABLED: "true",
      AUTH_TRUSTED_PROXY_IPS: "203.0.113.10,2001:db8::10",
      AUTH_TRUSTED_CLIENT_IP_HEADER: "x-forwarded-for",
      AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS: "8",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("accepts the edge client IP header switch and warns on a malformed value", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        { NODE_ENV: "test", AUTH_EDGE_CLIENT_IP_ENABLED: "true" },
        logger,
      ),
    ).toMatchObject({ AUTH_EDGE_CLIENT_IP_ENABLED: "true" });
    expect(logger.warn).not.toHaveBeenCalled();

    expect(
      validateEnv(
        { NODE_ENV: "test", AUTH_EDGE_CLIENT_IP_ENABLED: "TRUE" },
        logger,
      ),
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("warns without fatal error for malformed auth boundary values", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          AUTH_RATE_LIMIT_MODE: "local",
          AUTH_DISTRIBUTED_RATE_LIMIT_ENABLED: "TRUE",
          AUTH_TRUSTED_PROXY_ENABLED: "enabled",
          AUTH_TRUSTED_CLIENT_IP_HEADER: "x-forward-for",
          AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS: "0",
        },
        logger,
      ),
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("rejects forwarded-hop limits outside the runtime trust boundary", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS: "33",
        },
        logger,
      ),
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});

describe("database runtime role mode environment validation", () => {
  it("accepts separated without any warning", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv({ NODE_ENV: "test", DATABASE_RUNTIME_ROLE_MODE: "separated" }, logger),
    ).toMatchObject({ DATABASE_RUNTIME_ROLE_MODE: "separated" });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("accepts single-owner and leaves a visible Korean warning that names the weakened guarantee", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv({ NODE_ENV: "test", DATABASE_RUNTIME_ROLE_MODE: "single-owner" }, logger),
    ).toMatchObject({ DATABASE_RUNTIME_ROLE_MODE: "single-owner" });
    expect(logger.warn).toHaveBeenCalledOnce();
    const message = String(logger.warn.mock.calls[0]?.[0]);
    expect(message).toContain("DATABASE_RUNTIME_ROLE_MODE=single-owner");
    expect(message).toMatch(/[가-힣]/u);
  });

  it("warns about an unknown value through the schema without the single-owner finding", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv({ NODE_ENV: "test", DATABASE_RUNTIME_ROLE_MODE: "owner" }, logger),
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(String(logger.warn.mock.calls[0]?.[0])).toContain("DATABASE_RUNTIME_ROLE_MODE");
  });
});

describe("Studio AI quota environment validation", () => {
  it("accepts the reviewed nine-provider external free-only order", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    const result = validateEnv(
      {
        NODE_ENV: "test",
        STUDIO_AI_FREE_PROVIDER_ORDER: "gemini,qwen,groq,sambanova,zai,mistral,cloudflare,openrouter,siliconflow",
        STUDIO_AI_FREE_QWEN_WORKSPACE_ID: "workspace_123456",
        STUDIO_AI_FREE_QWEN_API_KEY: "free-only-qwen-key",
        STUDIO_AI_FREE_QWEN_CONFIRMED: "true",
        STUDIO_AI_FREE_SAMBANOVA_API_KEY: "free-only-sambanova-key",
        STUDIO_AI_FREE_QWEN_CONFIRMED: "true",
      STUDIO_AI_FREE_SAMBANOVA_CONFIRMED: "true",
        STUDIO_AI_FREE_ZAI_API_KEY: "free-only-zai-key",
        STUDIO_AI_FREE_ZAI_CONFIRMED: "true",
        STUDIO_AI_FREE_MISTRAL_API_KEY: "free-only-mistral-key",
        STUDIO_AI_FREE_ZAI_CONFIRMED: "true",
      STUDIO_AI_FREE_MISTRAL_CONFIRMED: "true",
        STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID: "00000000000000000000000000000000",
        STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "test-value",
        STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED: "true",
      STUDIO_AI_FREE_SILICONFLOW_CONFIRMED: "true",
        STUDIO_AI_FREE_SILICONFLOW_API_KEY: "free-only-siliconflow-key",
        STUDIO_AI_FREE_SILICONFLOW_CONFIRMED: "true",
      },
      logger
    );

    expect(result).toMatchObject({
      STUDIO_AI_FREE_PROVIDER_ORDER: "gemini,qwen,groq,sambanova,zai,mistral,cloudflare,openrouter,siliconflow",
      STUDIO_AI_FREE_SAMBANOVA_CONFIRMED: "true",
      STUDIO_AI_FREE_MISTRAL_CONFIRMED: "true",
      STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED: "true",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("rejects an unreviewed provider in the shared free pool", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({
      NODE_ENV: "test",
      STUDIO_AI_FREE_PROVIDER_ORDER: "gemini,unknown-provider",
    }, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("accepts positive distributed quota overrides", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    const result = validateEnv(
      {
        NODE_ENV: "test",
        STUDIO_AI_DAILY_REQUEST_LIMIT: "25",
        STUDIO_AI_DAILY_TOKEN_LIMIT: "75000",
      },
      logger
    );

    expect(result).toMatchObject({
      STUDIO_AI_DAILY_REQUEST_LIMIT: "25",
      STUDIO_AI_DAILY_TOKEN_LIMIT: "75000",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns non-fatally for zero or nonnumeric quota values", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          STUDIO_AI_DAILY_REQUEST_LIMIT: "0",
          STUDIO_AI_DAILY_TOKEN_LIMIT: "unlimited",
        },
        logger
      )
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe("Studio live cluster environment validation", () => {
  it("accepts explicit PostgreSQL adapter settings without logging the direct URL", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    const result = validateEnv(
      {
        NODE_ENV: "test",
        STUDIO_LIVE_CLUSTER_ADAPTER: "postgres",
        STUDIO_LIVE_POSTGRES_URL:
          "postgresql://artist:secret@ep-direct.example.net/toonstudio?sslmode=require",
        STUDIO_LIVE_POSTGRES_POOL_MAX: "4",
        STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED: "false",
      },
      logger
    );

    expect(result).toMatchObject({
      STUDIO_LIVE_CLUSTER_ADAPTER: "postgres",
      STUDIO_LIVE_POSTGRES_POOL_MAX: "4",
      STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED: "false",
    });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(
      JSON.stringify({
        errors: logger.error.mock.calls,
        warnings: logger.warn.mock.calls,
      })
    ).not.toContain("artist:secret");
  });

  it("warns non-fatally for an unsupported adapter mode or unbounded pool", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          STUDIO_LIVE_CLUSTER_ADAPTER: "redis",
          STUDIO_LIVE_POSTGRES_POOL_MAX: "1000",
        },
        logger
      )
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("warns non-fatally for a non-canonical inline binary rollout switch", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED: "TRUE",
        },
        logger
      )
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe("Studio realtime ticket environment validation", () => {
  it("accepts a complete short-lived Cloudflare signer configuration", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    const result = validateEnv(
      {
        NODE_ENV: "test",
        STUDIO_REALTIME_TICKET_ENABLED: "true",
        STUDIO_REALTIME_CLOUDFLARE_PROVIDER_ID:
          "cloudflare-realtime-v1",
        STUDIO_REALTIME_CLOUDFLARE_TICKET_ISSUER:
          "toonspectrum-api",
        STUDIO_REALTIME_CLOUDFLARE_TICKET_AUDIENCE:
          "toonspectrum-realtime",
        STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET:
          "test-only-ticket-secret-with-at-least-32-bytes",
        STUDIO_REALTIME_CLOUDFLARE_TICKET_TTL_SECONDS: "120",
        STUDIO_REALTIME_CLOUDFLARE_SESSION_TTL_SECONDS: "300",
      },
      logger,
    );

    expect(result).toMatchObject({
      STUDIO_REALTIME_TICKET_ENABLED: "true",
      STUDIO_REALTIME_CLOUDFLARE_TICKET_ISSUER: "toonspectrum-api",
      STUDIO_REALTIME_CLOUDFLARE_TICKET_AUDIENCE: "toonspectrum-realtime",
      STUDIO_REALTIME_CLOUDFLARE_PROVIDER_ID:
        "cloudflare-realtime-v1",
      STUDIO_REALTIME_CLOUDFLARE_TICKET_TTL_SECONDS: "120",
      STUDIO_REALTIME_CLOUDFLARE_SESSION_TTL_SECONDS: "300",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns without reflecting a weak Cloudflare ticket secret", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const secret = "weak-ticket-secret";

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET: secret,
        },
        logger,
      ),
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(secret);
  });
});

describe("Purpose-specific infrastructure environment validation", () => {
  it("accepts bounded private Supabase buckets and Upstash coordination", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    const result = validateEnv(
      {
        NODE_ENV: "test",
        SUPABASE_OBJECT_STORAGE_ENABLED: "true",
        SUPABASE_OBJECT_STORAGE_URL: "https://project.supabase.co",
        SUPABASE_OBJECT_STORAGE_SERVICE_ROLE_KEY:
          "test-only-service-role-key-with-at-least-32-bytes",
        SUPABASE_OBJECT_STORAGE_SOURCE_BUCKET: "studio-source-assets-v1",
        SUPABASE_OBJECT_STORAGE_DERIVED_BUCKET:
          "studio-derived-assets-v1",
        SUPABASE_OBJECT_STORAGE_EXPORT_BUCKET: "studio-exports-v1",
        SUPABASE_OBJECT_STORAGE_TIMEOUT_MS: "15000",
        SUPABASE_OBJECT_STORAGE_MAXIMUM_ASSET_BYTES: "67108864",
        SUPABASE_OBJECT_STORAGE_MAXIMUM_CONTROL_METADATA_BYTES: "4096",
        SUPABASE_OBJECT_STORAGE_MAXIMUM_RESPONSE_BYTES: "65536",
        UPSTASH_COORDINATION_ENABLED: "true",
        UPSTASH_COORDINATION_REST_URL:
          "https://coordination.example.upstash.io",
        UPSTASH_COORDINATION_REST_TOKEN:
          "test-only-upstash-rest-token",
        UPSTASH_COORDINATION_KEY_HASH_SECRET:
          "test-only-key-hash-secret-with-at-least-32-bytes",
        UPSTASH_COORDINATION_NAMESPACE: "toonspectrum:production",
        UPSTASH_COORDINATION_TIMEOUT_MS: "2500",
        UPSTASH_COORDINATION_MAX_REQUEST_BYTES: "16384",
        UPSTASH_COORDINATION_MAX_RESPONSE_BYTES: "32768",
      },
      logger
    );

    expect(result).toMatchObject({
      SUPABASE_OBJECT_STORAGE_ENABLED: "true",
      SUPABASE_OBJECT_STORAGE_SOURCE_BUCKET: "studio-source-assets-v1",
      UPSTASH_COORDINATION_ENABLED: "true",
      UPSTASH_COORDINATION_NAMESPACE: "toonspectrum:production",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns without reflecting storage or coordination secrets", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const storageSecret = "short-storage-secret";
    const coordinationSecret = "short-coordination-secret";

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          SUPABASE_OBJECT_STORAGE_URL: "http://project.supabase.co",
          SUPABASE_OBJECT_STORAGE_SERVICE_ROLE_KEY: storageSecret,
          UPSTASH_COORDINATION_REST_URL: "http://localhost:8079",
          UPSTASH_COORDINATION_KEY_HASH_SECRET: coordinationSecret,
          UPSTASH_COORDINATION_TIMEOUT_MS: "999999",
        },
        logger
      )
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
      storageSecret
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
      coordinationSecret
    );
  });
});

describe("Catalog file, asset admission, and KMAS environment validation", () => {
  it("accepts the complete bounded operational surface", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          CI: "true",
          TZ: "Asia/Seoul",
          WEBDEX_PG_POOL_MAX: "3",
          WEBDEX_PG_IDLE_MS: "10000",
          WEBDEX_CATALOG_FILE: "apps/api/data/catalog.json.gz",
          WEBDEX_CATALOG_GZ: "apps/api/data/catalog-legacy.json.gz",
          COVER_IMAGE_POLICY: "proxy",
          COVER_SERVER_TRANSCODE: "off",
          STUDIO_RASTER_ASSET_ADMISSION:
            "verified-renderer-handoff-v1",
          STUDIO_WORK_ASSET_ADMISSION:
            "enable-immutable-readonly-work-assets-v1",
          GEMINI_API_KEY: "test-gemini-key",
          KMAS_PRV_KEY: "test-kmas-private-key",
          KMAS_BASE_URL: "https://www.kmas.or.kr",
          KMAS_MERGE_ON_ACCESS: "1",
          KMAS_MERGE_ON_ACCESS_LIMIT: "24",
          KMAS_MERGE_ON_ACCESS_TTL_MS: "300000",
          KMAS_LOOKUP_CONCURRENCY: "3",
          KMAS_LOOKUP_CACHE_TTL_MS: "86400000",
          KMAS_LIVE_SEARCH: "0",
          KMAS_CATALOG_SOURCE: "snapshot",
          KMAS_RESPONSE_ENRICH_LIMIT: "12",
          KMAS_RESPONSE_IMAGE_LIMIT: "80",
        },
        logger
      )
    ).toMatchObject({
      TZ: "Asia/Seoul",
      COVER_IMAGE_POLICY: "proxy",
      COVER_SERVER_TRANSCODE: "off",
      KMAS_CATALOG_SOURCE: "snapshot",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("accepts only on/off for the server cover transcode switch", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE: "on" }, logger)).toMatchObject({
      COVER_SERVER_TRANSCODE: "on",
    });
    expect(validateEnv({ NODE_ENV: "test" }, logger)).not.toBeNull();
    expect(logger.warn).not.toHaveBeenCalled();

    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE: "true" }, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("reads the cover transcode switch the way the runtime policy does (case and spaces ignored, blank = unset)", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE: " ON " }, logger)).toMatchObject({
      COVER_SERVER_TRANSCODE: "on",
    });
    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE: "" }, logger)).not.toBeNull();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("accepts only on/off for the cover byte-optimize switch, read the way its policy reads it", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE_OPTIMIZE: "on" }, logger)).toMatchObject({
      COVER_SERVER_TRANSCODE_OPTIMIZE: "on",
    });
    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE_OPTIMIZE: " ON " }, logger)).toMatchObject({
      COVER_SERVER_TRANSCODE_OPTIMIZE: "on",
    });
    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE_OPTIMIZE: "" }, logger)).not.toBeNull();
    expect(logger.warn).not.toHaveBeenCalled();

    expect(validateEnv({ NODE_ENV: "test", COVER_SERVER_TRANSCODE_OPTIMIZE: "true" }, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it("normalizes the Lambda-injected POSIX ':UTC' timezone instead of warning on every cold start", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({ NODE_ENV: "test", TZ: ":UTC" }, logger)).toMatchObject({
      TZ: "UTC",
    });
    expect(logger.warn).not.toHaveBeenCalled();

    expect(
      validateEnv({ NODE_ENV: "test", TZ: "Asia/Seoul" }, logger)
    ).toMatchObject({ TZ: "Asia/Seoul" });
    expect(validateEnv({ NODE_ENV: "test", TZ: "KST" }, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalled();
  });

  it("rejects unsafe or out-of-budget operational values without reflecting secrets", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const kmasSecret = "private-kmas-value";

    expect(
      validateEnv(
        {
          NODE_ENV: "test",
          WEBDEX_CATALOG_FILE: " catalog.json.gz ",
          STUDIO_WORK_ASSET_ADMISSION: "skip-validation",
          KMAS_PRV_KEY: kmasSecret,
          KMAS_BASE_URL: "http://www.kmas.or.kr",
          KMAS_LOOKUP_CONCURRENCY: "64",
        },
        logger
      )
    ).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(kmasSecret);
  });
});

describe("Studio voice ICE environment validation", () => {
  it("accepts the explicit recurring-cost voice feature switch", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({
      NODE_ENV: "test",
      STUDIO_LIVE_VOICE_ENABLED: "false",
    }, logger)).toMatchObject({ STUDIO_LIVE_VOICE_ENABLED: "false" });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("accepts STUN settings and drops the retired TURN variables", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const secret = "voice-turn-secret-at-least-thirty-two-characters";

    const result = validateEnv(
      {
        NODE_ENV: "test",
        STUDIO_VOICE_STUN_URLS: "stun:voice.example.com:3478",
        // TURN은 2026-10-11 결정으로 사용하지 않는다. 배포 환경에 과거 변수가
        // 남아 있어도 스키마가 선언하지 않으므로 결과에 실리지 않는다.
        STUDIO_VOICE_TURN_URLS:
          "turn:voice.example.com:3478?transport=udp,turns:voice.example.com:5349?transport=tcp",
        STUDIO_VOICE_TURN_SHARED_SECRET: secret,
        STUDIO_VOICE_TURN_REQUIRED: "true",
        STUDIO_VOICE_TURN_TTL_SECONDS: "900",
      },
      logger
    );

    expect(result).toMatchObject({
      STUDIO_VOICE_STUN_URLS: "stun:voice.example.com:3478",
    });
    expect(result).not.toHaveProperty("STUDIO_VOICE_TURN_URLS");
    expect(result).not.toHaveProperty("STUDIO_VOICE_TURN_SHARED_SECRET");
    expect(result).not.toHaveProperty("STUDIO_VOICE_TURN_REQUIRED");
    expect(logger.warn).not.toHaveBeenCalled();
    expect(JSON.stringify(logger)).not.toContain(secret);
  });

  it("ignores a leftover weak TURN secret instead of warning about it", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    const result = validateEnv({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_SHARED_SECRET: "weak",
    }, logger);
    expect(result).not.toBeNull();
    expect(result).not.toHaveProperty("STUDIO_VOICE_TURN_SHARED_SECRET");
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe("production edge origin authentication warning", () => {
  const sessionSecret = "s".repeat(40);

  it("logs a visible non-fatal error when the production web API has no edge origin secret", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(() => validateEnv({
      NODE_ENV: "production",
      AUTH_SESSION_SECRET: sessionSecret,
    }, logger)).not.toThrow();
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("CLOUDFLARE_EDGE_ORIGIN_SECRET"),
    );
    expect(String(logger.error.mock.calls[0]?.[0])).toContain("edgeOriginAuth");
  });

  it("stays quiet once the secret is configured", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    validateEnv({
      NODE_ENV: "production",
      AUTH_SESSION_SECRET: sessionSecret,
      CLOUDFLARE_EDGE_ORIGIN_SECRET: "e".repeat(40),
    }, logger);
    expect(logger.error).not.toHaveBeenCalled();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("e".repeat(40));
  });

  it("does not warn outside the production web API role", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    validateEnv({ NODE_ENV: "development" }, logger);
    validateEnv({
      NODE_ENV: "production",
      API_RUNTIME_ROLE: "capability-worker",
      BACKEND_CAPABILITY_WORKER_ENABLED: "true",
    }, logger);
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe("catalog lazy-load environment configuration", () => {
  it("accepts CATALOG_LOAD_MODE and CATALOG_EAGER_INIT overrides", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    const lazyMode = validateEnv({
      NODE_ENV: "test",
      CATALOG_LOAD_MODE: "lazy",
      CATALOG_EAGER_INIT: "false",
    }, logger);
    expect(lazyMode).toMatchObject({
      CATALOG_LOAD_MODE: "lazy",
      CATALOG_EAGER_INIT: "false",
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("warns non-fatally when CATALOG_LOAD_MODE uses an unsupported value", () => {
    const logger = { warn: vi.fn(), error: vi.fn() };

    expect(validateEnv({
      NODE_ENV: "test",
      CATALOG_LOAD_MODE: "background",
    }, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
