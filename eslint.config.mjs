import './scripts/eslint-react-compiler-zod-v3-compat.mjs'
import { base, react, plugin, boundaries, defineConfig } from '@heejun/eslint-config'
import { plugin as shadcn } from '@shadcn/lint'
import js from '@eslint/js'
import { globalIgnores } from 'eslint/config'
import globals from 'globals'
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'

// 린트 예외 원장(ledger). 두 예외 블록의 파일 목록은 여기 단일 소스에 있고,
// scripts/eslint-legacy-exceptions.test.mjs 가 "글롭이 실제 파일과 맞는가 / 개수가
// 늘지 않았는가"를 래칫으로 지킨다. 목록이 설정 파일 안에 흩어져 있으면 "기계적 추출"
// 상태가 영구 동결되는데, 밖으로 빼두면 정리할 때마다 줄어드는 게 diff 로 보인다.
import legacyExceptions from './eslint.legacy-exceptions.json' with { type: 'json' }

export default defineConfig(
  globalIgnores([
    '**/dist/**',
    '**/build/**',
    '**/coverage/**',
    '**/node_modules/**',
    '**/*.d.ts',
    '**/*.tsbuildinfo',
    '**/*.config.{js,mjs,cjs,ts}',
    // Workspace browser coverage is changed-file linted in CI; check its config too.
    '!config/playwright/playwright.workspace.config.ts',
    // wasm-bindgen가 재현 가능 빌드로 생성하고 별도 SHA-256 release gate가 검증하는 배포물.
    // 생성 JS를 직접 고치면 다음 pinned rebuild에서 덮어써지므로 호스트 ESLint 대상에서 제외한다.
    'packages/studio-hokusai-wasm/pkg/**',
    // Godot 웹 익스포트(엔진 4.4.1 고정)가 생성하는 배포물. 재익스포트 때 덮어써지므로
    // 위와 같은 이유로 호스트 ESLint 대상에서 제외한다.
    'apps/web/public/godot-space/**',
    'apps/web/public/play-godot/**',
    'apps/web/public/cuts-godot/**',
    'crates/studio-engine-vello/pkg/**',
    'crates/studio-engine-vello/pkg-gpu/**',
    // 에이전트 워크플로가 격리 작업용으로 만드는 임시 git worktree(전역 gitignore 대상이라
    // 커밋되진 않지만, eslint 기본 스캔은 gitignore 를 안 따라가므로 이 안에 있는 이 저장소의
    // 사본까지 전부 다시 스캔해버린다 — vitest.config.ts 의 동일 제외와 같은 이유).
    '**/.claude/worktrees/**',
    '**/.worktrees/**',
    '**/worktrees/**',
    'apps/web/public/**',
    'bundle/**',
    'crates/**/target/**',
    'openwiki/**',
    'third_party/**',
    'data/**',
    'test-results/**',
    'onnx-poc/**',
    // vite 가 deps 를 미리 번들해둔 로컬 캐시다(테스트 서버 실행 시 생성). eslint 기본 스캔은
    // gitignore 를 안 따라가므로, 커밋되지 않는 생성물까지 스캔해 에러를 만든다.
    '**/.qa/feedback-vite-cache/**',
    '**/.codex/**',
    '**/.remember/**',
    '**/scratch/**',
    'scripts/__diag/**',
  ]),

  // 공유 베이스(TS + import 위생 + 커스텀 규칙 + prettier 충돌 비활성).
  base({ files: ['**/*.{ts,tsx,mts,cts}'] }),

  // Source imports must resolve through the same TypeScript path aliases used by builds.
  // Scope tsconfig resolution per workspace root so ESLint does not load 20+ tsconfigs for every file.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          alwaysTryTypes: true,
          noWarnOnMultipleProjects: true,
          project: ['tsconfig.json', 'packages/*/tsconfig.json'],
        }),
      ],
    },
    rules: {
      'import-x/no-unresolved': ['error', { ignore: ['^cloudflare:'] }],
      'import-x/no-duplicates': ['error', { considerQueryString: true }],
    },
  },
  {
    files: ['apps/api/src/**/*.ts'],
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          alwaysTryTypes: true,
          noWarnOnMultipleProjects: true,
          project: ['apps/api/tsconfig.json', 'packages/*/tsconfig.json'],
        }),
      ],
    },
    rules: {
      'import-x/no-unresolved': ['error', { ignore: ['^cloudflare:'] }],
      'import-x/no-duplicates': ['error', { considerQueryString: true }],
    },
  },
  {
    files: ['packages/*/src/**/*.{ts,tsx,mts,cts}'],
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          alwaysTryTypes: true,
          noWarnOnMultipleProjects: true,
          project: ['tsconfig.json', 'packages/*/tsconfig.json'],
        }),
      ],
    },
    rules: {
      'import-x/no-unresolved': ['error', { ignore: ['^cloudflare:'] }],
      'import-x/no-duplicates': ['error', { considerQueryString: true }],
    },
  },
  {
    files: ['deploy/*/src/**/*.{ts,tsx,mts,cts}'],
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          alwaysTryTypes: true,
          noWarnOnMultipleProjects: true,
          project: ['deploy/*/tsconfig.json'],
        }),
      ],
    },
    rules: {
      'import-x/no-unresolved': ['error', { ignore: ['^cloudflare:'] }],
      'import-x/no-duplicates': ['error', { considerQueryString: true }],
    },
  },

  // apps/web/src 아래의 Vite 브라우저 앱 — React 19 + RC + jsx-a11y.
  // 루트 package.json이 프런트엔드 툴체인을 소유하고, NestJS API만 별도 workspace package다.
  react({ files: ['apps/web/src/**/*.{ts,tsx}'] }),
  // 주소에 묶인 입력 칸(QueryInput)도 label이 감싸는 입력 요소로 본다.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    rules: { 'jsx-a11y/label-has-associated-control': ['error', { controlComponents: ['QueryInput'] }] },
  },

  // @shadcn/lint 파일럿 (2026-10-06 도입 검토 판정: 조건부 도입, 단계 0~1).
  // Tailwind 클래스 규율을 기계로 집행하는 공식 플러그인이다. 전면 도입이 아니라
  // no-raw-colors/no-unknown-classes 2개 룰만 warn 으로 켜서 표본 범위의 오탐률을
  // 실측하는 단계이므로 나머지 4개 룰은 명시적으로 끈다. 특히 no-arbitrary-values 는
  // 타입 스케일 정책이 정해지기 전까지 켜지 않는다(표본 추정 9,315건).
  // CI(lint:ci --max-warnings=0)에는 아직 편입하지 않는다 — error 승격과 CI 편입은
  // 파일럿 실측 결과를 보고 별도 단위에서 판단한다.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/**/*.test.{ts,tsx}', 'apps/web/src/**/*.spec.{ts,tsx}'],
    plugins: { shadcn },
    settings: {
      shadcn: {
        ui: '@/shared/components/ui',
        note: 'DESIGN.md 토큰 정책: 컴포넌트에 색을 하드코딩하지 말고 의미 토큰(canvas·panel·card·raised·line·fg·fg-2·fg-3·accent·cool·good·warn·bad)을 사용한다. raw rgb()/hex와 #000/#fff는 금지하고 색은 OKLCH 토큰으로만 표현한다.',
      },
    },
    rules: {
      'shadcn/no-raw-colors': 'warn',
      // no-unknown-classes 는 단계 1 실측에서 오탐률 98%였다 (플러그인이 테마 파일
      // 하나의 어휘만 알아 프로젝트 커스텀 클래스를 전부 미정의로 판정하고,
      // 0.2.0 에는 클래스 무시 설정이 없다). 플러그인이 무시 설정이나 어휘 확장을
      // 제공하면 재검토한다. 죽은 클래스 검출은 그때까지 계약 테스트가 맡는다.
      'shadcn/no-unknown-classes': 'off',
      'shadcn/no-restyle': 'off',
      'shadcn/no-arbitrary-values': 'off',
      'shadcn/no-inline-styles': 'off',
      'shadcn/require-static-classes': 'off',
    },
  },

  // 2026-10-13 클래식 2D 복귀 복원 파일: shadcn 파일럿(no-raw-colors)은
  // 측정용 warn이며 CI 강제 대상이 아니다. 복원 코드는 출고 당시 모습
  // 그대로 두므로(구 2D 룩 보존) 이 5개 파일에서만 끈다. 파일럿이
  // error로 승격되면 이 예외도 함께 해소한다.
  {
    files: [
      'apps/web/src/domains/creator/virtual-space/StudioVirtualSpaceScreenShareRequest.tsx',
      'apps/web/src/domains/creator/virtual-space/StudioVirtualAvatarFigure.tsx',
      'apps/web/src/domains/creator/virtual-space/StudioVirtualSpaceDecorationEditor.tsx',
      'apps/web/src/domains/creator/virtual-space/StudioVirtualSpaceSharedCursors.tsx',
      'apps/web/src/domains/creator/virtual-space/StudioVirtualSpaceAppEmbedPanel.tsx',
    ],
    rules: {
      'shadcn/no-raw-colors': 'off',
    },
  },

  // The architecture move changed every app import root at once; keep import order diagnostics disabled
  // for the moved surfaces until the shared resolver understands the new workspace aliases.
  {
    files: ["apps/api/src/**/*.{ts,tsx}", "apps/web/src/**/*.{ts,tsx}", "e2e/feedback-community-harness.tsx", "scripts/seed/market-dev-seed.mts", "tests/benchmarks/harness/vrm-surface-brush-browser-page.ts", "vitest.setup.ts"],
    rules: { "import-x/order": "off" },
  },

  // heejun 개인 테스트/목 컨벤션 규칙은 비활성 — 횡단 일관성 대상이 아니라
  // ToonStudio 자체 테스트 스타일과 충돌한다(shared base 의 일반 규칙만 채택).
  {
    plugins: { '@heejun': plugin },
    rules: {
      '@heejun/vitest-mock-import': 'off',
      '@heejun/vitest-mock-import-original': 'off',
      '@heejun/mock-response-naming': 'off',
      '@heejun/no-js-interface-direct-access': 'off',
    },
  },

  // 루트 Vite 앱 react-hooks 정책:
  // - exhaustive-deps 는 error 로 강제(공유 react() 는 recommended=warn). OLD 인라인 config 가
  //   error 였고 lint:ci 는 --max-warnings=0 이라 parity 유지.
  // - react-hooks v7 의 신규 "advice" 규칙(set-state-in-effect/refs/immutability/incompatible-library)
  //   은 OLD config 가 활성화하지 않았다(OLD = rules-of-hooks + exhaustive-deps + react-compiler 만).
  //   이들은 정당한 관용구(fetch 직전 setLoading 리셋, latest-ref 패턴, react-hook-form watch)에서
  //   대량 오탐을 낸다. 공유 config 채택이 8000줄 스튜디오에 동작 변경 리스크를 끌고 오지 않도록,
  //   OLD 의 react-hooks 적용 범위와 동일하게 비활성한다(스코프 크립 방지).
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    rules: {
      'react-hooks/exhaustive-deps': 'error',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/incompatible-library': 'off',
      // eslint-plugin-react-hooks@7.1.1이 React Compiler 규칙을 내장 실행하므로
      // 구 standalone RC 규칙(react-compiler/react-compiler)의 이중 컴파일을 끈다.
      'react-compiler/react-compiler': 'off',
    },
  },

  // AdminAnnouncements 의 활성 토글은 가시 텍스트와 checkbox 를 감싸는 유효한 wrapping label 이다.
  // 현재 jsx-a11y 판정이 이 동적 편집 폼의 중첩 연결을 놓치므로 해당 파일의 이 규칙만 제한적으로 끈다.
  {
    files: ['apps/admin-web/src/domains/console/components/AdminAnnouncements.tsx'],
    rules: {
      'jsx-a11y/label-has-associated-control': 'off',
    },
  },

  // StudioPage 예외: StudioCuttoonEditor 는 구조적으로 React Compiler 를 탈락("use no memo"
  // 명시)하고, memo 자식들의 prop 안정성을 위한 수동 useMemo/useCallback 을 대량 유지한다.
  // v7 컴파일러 기반 진단 두 개는 탈락 컴포넌트의 수동 메모를 "보존 불가"로, 이벤트 핸들러의
  // Date.now 등을 "렌더 중 불순 호출"로 오탐하므로 이 파일에서만 끈다(다른 파일은 그대로).
  {
    files: legacyExceptions.compilerOptOutFiles,
    rules: {
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/purity': 'off',
      'import-x/order': 'off',
    },
  },

  // Mechanical extract of StudioCuttoonEditor closures: host/session bags are `any`
  // so the original identifiers stay intact. Unused destructure slots are kept
  // because the next handler pass still closes over the same bag.
  {
    files: legacyExceptions.closureBagFiles,
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      'import-x/order': 'off',
      'react-compiler/react-compiler': 'off',
      'react-hooks/rules-of-hooks': 'off',
      'react-hooks/exhaustive-deps': 'off',
      'react-hooks/purity': 'off',
      '@typescript-eslint/no-unsafe-declaration-merging': 'off',
    },
  },

  // apps/web/src/ 계층 경계 — 개발가이드의 app/domains/shared/infrastructure 4계층.
  // ToonStudio 은 Vite 앱이 apps/web 에 있어 계층은 apps/web/src/ 아래에만 둔다(루트 components/·lib/ 는
  // 대규모 공용 트리이며 apps/web 경계 안에서 함께 관리한다
  // = 분류되지 않으므로 강제 대상 아님). apps/web/src/ 안의 compat/components/hooks/styles 와
  // 횡단 카탈로그 엔진(catalog-static*)은 shared 로 매핑한다.
  ...boundaries({
    files: ['apps/web/src/**/*.{ts,tsx}'],
    elements: [
      { type: 'app', pattern: 'apps/web/src/app/**/*', mode: 'full' },
      { type: 'domains', pattern: 'apps/web/src/domains/*/**/*', mode: 'full' },
      {
        type: 'shared',
        pattern: 'apps/web/src/shared/{navigation,seo,hooks}/**/*',
        mode: 'full',
      },
      {
        type: 'shared',
        pattern: 'apps/web/src/shared/components/feedback/**/*',
        mode: 'full',
      },
      // 스튜디오 라우트 전용 시트(app/styles에서 이전) — domains→shared 허용 규칙으로 소비한다.
      { type: 'shared', pattern: 'apps/web/src/shared/styles/**/*', mode: 'full' },
      { type: 'shared', pattern: 'apps/web/src/catalog-static*.ts', mode: 'full' },
      { type: 'infrastructure', pattern: 'apps/web/src/platform/**/*', mode: 'full' },
    ],
    rules: [
      { from: ['app'], allow: ['app', 'domains', 'shared', 'infrastructure'] },
      { from: ['domains'], allow: ['domains', 'shared', 'infrastructure'] },
      { from: ['infrastructure'], allow: ['shared', 'infrastructure'] },
      { from: ['shared'], allow: ['shared'] },
    ],
  }),
  // boundaries 는 TS 임포트를 분류하려면 리졸버가 필요하다(없으면 조용히 no-op).
  // 루트 tsconfig.json 의 paths(@/* -> apps/web/src/*)로 @/* 별칭을 해석한다.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    settings: {
      'import/resolver': { typescript: { project: 'tsconfig.json' }, node: true },
    },
  },

  // apps/api — NestJS (Node). 데코레이터 + 빈 생성자/클래스 관용.
  {
    files: ['apps/api/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },

  // 서버/DB/스크립트 유틸은 Node 런타임.
  {
    files: ['scripts/**/*.{ts,tsx,mts,cts}'],
    languageOptions: { globals: globals.node },
  },

  // JS/MJS(스크립트·SW 등) — TS 파서 밖이라 js.recommended + Node globals 로 별도 처리.
  {
    files: ['**/*.{js,mjs}'],
    ...js.configs.recommended,
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['scripts/**/*.{js,mjs}'],
    rules: {
      'no-useless-escape': 'off',
    },
  },

  // 테스트 — Vitest globals; fast-refresh 제약 완화 + any 허용.
  {
    files: ['**/*.{test,spec}.{ts,tsx}', '**/__tests__/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      'react-refresh/only-export-components': 'off',
    },
  },

  // Final convergence narrow lint exceptions (2026-09-10).
  // These C0 ranges intentionally reject unsafe control bytes in filenames/metadata.
  {
    files: [
      'apps/web/src/domains/creator/character-platform/assets/character-canonical-manifest.ts',
      'apps/web/src/domains/creator/export/studio-download-file-name.ts',
      'apps/web/src/domains/creator/export/studio-download-package.ts',
      'apps/web/src/domains/creator/workspace/insert-hub-model.ts',
      'apps/web/src/shared/lib/creator-publication-contract.ts',
      'apps/web/src/shared/lib/reference-assets.ts',
    ],
    rules: { 'no-control-regex': 'off' },
  },
  // These component modules export product-authoritative factories/helpers consumed by visual/runtime tests.
  {
    files: [
      'apps/web/src/domains/creator/vrm/StudioVrmGripContactRefine.tsx',
      'apps/web/src/domains/market/components/MarketSceneCompletionJourney.tsx',
    ],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  // Backdrop dismissal and composite keyboard surfaces retain native controls/Escape handling;
  // the generic element-role rules cannot express those container-level interactions.
  {
    files: ['apps/web/src/domains/creator/PublishedWorkReader.tsx'],
    rules: {
      'jsx-a11y/no-noninteractive-element-interactions': 'off',
      'jsx-a11y/no-noninteractive-tabindex': 'off',
    },
  },
  {
    files: [
      'apps/web/src/domains/creator/workspace/StudioContextHelpDialog.tsx',
      'apps/web/src/domains/creator/lettering/StudioBubbleToolPopoverBody.tsx',
    ],
    rules: { 'jsx-a11y/no-static-element-interactions': 'off' },
  },
  {
    files: ['apps/web/src/domains/creator/project/StudioPageOrganizerDialog.tsx'],
    rules: { 'jsx-a11y/no-noninteractive-element-interactions': 'off' },
  },
  {
    files: ['apps/web/src/domains/creator/StudioPageOrganizerGrid.tsx'],
    rules: { 'jsx-a11y/no-noninteractive-element-to-interactive-role': 'off' },
  },
  // Wrapping labels contain their checkbox/range controls and visible dynamic text, but the rule
  // cannot resolve these component-local dynamic labels.
  {
    files: [
      'apps/web/src/domains/creator/StudioPublicationControls.tsx',
      'apps/web/src/domains/creator/ai/StudioAiComicDirectorPanel.tsx',
      'apps/web/src/domains/creator/brush/stroke-sandbox/StudioBrushQualityWorkbench.tsx',
      'apps/web/src/domains/creator/brush/stroke-sandbox/StudioBrushWorkbench.tsx',
      'apps/web/src/domains/creator/studio-shell/StudioRolePersonalizationCenter.tsx',
    ],
    rules: { 'jsx-a11y/label-has-associated-control': 'off' },
  },

  // @toonstudio/core 패키지 폐기 영구 가드 — import / require / import() 재도입 차단.
  {
    files: ['**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    ignores: [
      'scripts/assert-no-core.mts',
      'scripts/codemods/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@toonstudio/core', '@toonstudio/core/*', '**/packages/core', '**/packages/core/**'],
              message: '@toonstudio/core 패키지는 폐기되었습니다. @toonstudio/contracts/* 또는 앱 도메인 모듈을 사용하세요.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "ImportExpression[source.value=/^(?:@toonstudio\\/core(?:\\/|$)|.*packages\\/core(?:\\/|$))/]",
          message: '@toonstudio/core 동적 import는 금지됩니다. @toonstudio/contracts/* 를 사용하세요.',
        },
        {
          selector: "CallExpression[callee.name='require'][arguments.0.value=/^(?:@toonstudio\\/core(?:\\/|$)|.*packages\\/core(?:\\/|$))/]",
          message: '@toonstudio/core require 호출은 금지됩니다. @toonstudio/contracts/* 를 사용하세요.',
        },
      ],
    },
  },

)
