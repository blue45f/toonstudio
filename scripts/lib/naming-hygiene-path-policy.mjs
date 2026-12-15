export const EXEMPT_PREFIXES = Object.freeze([
  "apps/api/src/platform/database/migrations/",
  "apps/api/src/platform/database/migration-archive/",
  "docs/", "apps/web/public/", "data/asset-releases/", ".github/actions/", "node_modules/",
]);
// config/studio-wasm-artifacts.json 의 고정 릴리스 태그에서 SHA-256 해시가 봉인된 프로비넌스 입력 스크립트
export const SEALED_PROVENANCE_EXEMPT_FILES = Object.freeze(new Set([
  "scripts/lib/wasm64-wave3-smoke.mjs",
]));
export const INTRODUCED_EXEMPT_PREFIXES = Object.freeze([
  "apps/api/src/platform/database/migrations/",
  "apps/api/src/platform/database/migration-archive/",
  "docs/evidence/",
  "docs/reports/",
  "docs/archive/",
  "docs/retrospectives/",
  "docs/adr/",
  "apps/web/public/fonts/",
  "apps/web/public/assets/3d/characters/thumbnails/refined-v2/",
  "data/asset-releases/",
  ".github/actions/",
  "node_modules/",
]);
