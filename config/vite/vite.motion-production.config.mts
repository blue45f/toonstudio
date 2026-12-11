import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = (name: string) => path.join(root, "apps/web/tools/motion-production/", name);

/** 실제 제작 컴포넌트와 정본 CSS를 렌더링한다. 외부 과금·인증·저장소만 시험 포트로 분리한다. */
export default defineConfig({
  root,
  plugins: [
    react(),
    {
      name: "motion-production-styles",
      enforce: "pre",
      transform(source, id) {
        if (id !== path.join(root, "apps/web/src/app/styles/globals.css")) return;
        // 정본 스타일 규칙은 유지하고 이 검증 화면에 사용되는 유틸리티의 탐색 범위만 한정한다.
        return source.replace('@import "tailwindcss";', [
          '@import "tailwindcss" source(none);',
          '@source "../../domains/creator/generative";',
          '@source "../../../tools/motion-production";',
        ].join("\n"));
      },
    },
  ],
  cacheDir: path.join(root, "artifacts/motion-production-vite"),
  optimizeDeps: { noDiscovery: true, include: ["react", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "zod"] },
  resolve: { alias: [
    { find: "@/shared/lib/i18n-bilingual-copy", replacement: fixture("motion-fixture-i18n.ts") },
    { find: "@/domains/auth/public/session/auth-session-state", replacement: fixture("motion-fixture-auth.ts") },
    { find: "@/platform/api-error", replacement: fixture("motion-fixture-api-error.ts") },
    { find: "@/platform/api", replacement: fixture("motion-fixture-api.ts") },
    { find: /^\.\/(?:motion-production-store|motion-workflow-storage)$/, replacement: fixture("motion-fixture-store.ts") },
    { find: "@toonstudio/contracts/sha256-portable", replacement: path.join(root, "packages/contracts/src/sha256-portable.ts") },
    { find: "@", replacement: path.join(root, "apps/web/src") },
  ] },
  server: { host: "127.0.0.1", port: 5197, strictPort: true },
  build: { outDir: path.join(root, "artifacts/motion-production-preview"), rollupOptions: { input: fixture("index.html") } },
});
