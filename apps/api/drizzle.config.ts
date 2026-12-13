import { defineConfig } from "drizzle-kit";

import { normalizePgConnectionStringForTls } from "./src/platform/database/pg-connection";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL environment variable is required. Please define it in .env.local");
}
const normalizedDatabaseUrl = normalizePgConnectionStringForTls(databaseUrl);

// 로컬 검증은 Docker PostgreSQL(:55432)을 사용한다. 운영 스키마와 권한은 승인된 SQL 마이그레이션으로 관리한다.
export default defineConfig({
  schema: [
    "./apps/api/src/platform/database/schema/index.ts",
    "./apps/api/src/platform/database/creator-marketplace-resource.schema.ts",
    "./apps/api/src/platform/database/creator-marketplace-report.schema.ts",
    "./apps/api/src/platform/database/creator-marketplace-review-curation.schema.ts",
    "./apps/api/src/platform/database/creator-marketplace-library.schema.ts",
    "./apps/api/src/platform/database/creator-marketplace-package-moderation.schema.ts",
    "./apps/api/src/platform/database/creator-asset-object-storage.schema.ts",
    "./apps/api/src/platform/database/creator-asset-platform.schema.ts",
    "./apps/api/src/platform/database/creator-asset-processing.schema.ts",
    "./apps/api/src/platform/database/creator-asset-rights-evidence.schema.ts",
    "./apps/api/src/platform/database/studio-crdt-raster-checkpoint.schema.ts",
    "./apps/api/src/platform/database/studio-raster-asset.schema.ts",
  ],
  out: "./apps/api/src/platform/database/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: normalizedDatabaseUrl,
  },
});
