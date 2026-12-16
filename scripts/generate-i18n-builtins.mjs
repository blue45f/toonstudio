import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeInputsDigest,
  listFilesSorted,
  readCacheStamp,
  verifyCachedOutputs,
  writeCacheStamp,
} from "./lib/static-gen-cache.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
const SCRIPT_DIR = path.dirname(MODULE_PATH);
const DEFAULT_REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const GENERATOR_ID = "i18n-builtins";

// [wave7-stage1] App-shell builtins no longer compile these namespaces in.
// Their ko/en dictionaries are emitted as a separate generated bundle owned by the
// monetization domain (mirroring the Admin scope split below) and are registered
// synchronously when a monetization module is evaluated — see
// apps/web/src/domains/monetization/monetization-i18n.ts.
// Non-ko/en locales are unaffected: loadAppI18nLocale still fetches every
// APP_I18N_NAMESPACES asset from public/i18n/app at runtime.
//
// [wave7-stage2] The same split now covers four more namespaces whose consumers
// were census-verified (2026-10-14) to live only behind lazy route chunks:
//   guide            → apps/web/src/domains/catalog/GuidePage.tsx (only consumer)
//   extreview        → apps/web/src/domains/creator/production-hub/ProductionExternalReviewPage.tsx (only consumer)
//   creatorAnalytics → apps/web/src/domains/creator/analytics/* (8 files, all imported by CreatorAnalyticsPage)
//   copyright        → apps/web/src/domains/legal/CopyrightPage.tsx (only consumer)
// Each group below is emitted as its own generated bundle owned by the consuming
// domain and registered synchronously when that domain's entry page module is
// evaluated — see the matching *-i18n.ts next to each page. Registration must use
// both registerI18nLocaleEntries and registerI18nEnglishSourceEntries so the
// machine-translation source registry (seeded from these builtins) keeps the keys.
// Rollback: remove a group here and re-run; the leftover registration module then
// re-registers keys that are also in the shell builtins, a harmless duplicate.
//
// [wave7-stage3] Three more groups, census-verified 2026-10-14 against main:
//   account trio (account·settings·userProfile) → domains/account pages only:
//     AccountPage (account.* 43키 + settings.data.cancel), SettingsPage
//     (settings.* 대부분 + DeleteAccountSection의 account.* 3키),
//     UserProfilePage (userProfile.* 25키 전부). 전부 account.routes의 lazy 페이지.
//   search → catalog SearchPage + shared/components/search-explorer 패밀리 전용.
//     셸 헤더 검색은 nav.* 키를 쓰고 커맨드 팔레트는 command.* 를 쓰므로
//     (site-header.tsx·command-palette.tsx 실측) 셸 키 분할이 필요 없어 통째 이동한다.
//   share → shared/components/share-dialog.tsx 단일 초크포인트. 소비 버튼
//     (share-button·share-page-button)은 전부 lazy 라우트(TitleDetail·Ranking·
//     UserProfile 동적 import)에서만 쓰인다.
//   page 는 이번 단계에서 제외한다: page.events.* 36키 중 리터럴 소비가 확인된
//     것은 community-events-board 3키뿐이고 나머지는 이중언어 코드 정본·미확인
//     소비처가 섞여 있어, 소비처 전수 확인이 끝나기 전에는 이동하지 않는다.
export const LAZY_APP_BUILTIN_GROUPS = [
  {
    id: "monetization",
    namespaces: ["membership", "paywall", "revenue", "tipping"],
    target: "apps/web/src/domains/monetization/i18n/generated/i18n-monetization-builtins.json",
  },
  {
    id: "guide",
    namespaces: ["guide"],
    target: "apps/web/src/domains/catalog/i18n/generated/i18n-guide-builtins.json",
  },
  {
    id: "extreview",
    namespaces: ["extreview"],
    target:
      "apps/web/src/domains/creator/production-hub/i18n/generated/i18n-extreview-builtins.json",
  },
  // 제작 관리의 모든 소비 모듈이 첫 사용 전에 동기 등록한다.
  // 초기 셸에는 포함하지 않고 public/i18n/app 의 다른 로케일 경로는 유지한다.
  {
    id: "production-hub",
    namespaces: ["productionHub"],
    target:
      "apps/web/src/domains/creator/production-hub/i18n/generated/i18n-production-hub-builtins.json",
  },
  {
    id: "creator-analytics",
    namespaces: ["creatorAnalytics"],
    target:
      "apps/web/src/domains/creator/analytics/i18n/generated/i18n-creator-analytics-builtins.json",
  },
  {
    id: "copyright",
    namespaces: ["copyright"],
    target: "apps/web/src/domains/legal/i18n/generated/i18n-copyright-builtins.json",
  },
  {
    id: "account",
    namespaces: ["account", "settings", "userProfile"],
    target: "apps/web/src/domains/account/i18n/generated/i18n-account-builtins.json",
  },
  {
    id: "search",
    namespaces: ["search"],
    target: "apps/web/src/shared/i18n/generated/i18n-search-builtins.json",
  },
  {
    id: "share",
    namespaces: ["share"],
    target: "apps/web/src/shared/i18n/generated/i18n-share-builtins.json",
  },
  // 컷 자동 감지·카드뉴스 가져오기 화면(Studio 가져오기 화면의 진입 구역)만 쓰는 신규 네임스페이스. 처음부터 셸 내장 사전에
  // 넣지 않고 소비 도메인이 등록한다 — apps/web/src/domains/creator/panel-detect/panel-import-i18n.ts.
  {
    id: "panel-import",
    namespaces: ["panelImport"],
    target: "apps/web/src/domains/creator/panel-detect/i18n/generated/i18n-panel-import-builtins.json",
  },
  // 분기형 컷툰 실험(Labs) 화면만 쓰는 신규 네임스페이스. 셸 내장 사전에 넣지 않고 소비 도메인이 등록한다 —
  // apps/web/src/domains/creator/branching-cuttoon/branching-cuttoon-i18n.ts.
  {
    id: "branching-cuttoon",
    namespaces: ["branchingCuttoon"],
    target: "apps/web/src/domains/creator/branching-cuttoon/i18n/generated/i18n-branching-cuttoon-builtins.json",
  },
  // 캐릭터 앵커 연구실(/studio/anchor-lab)만 쓰는 신규 네임스페이스. 셸 내장 사전에 넣지 않고 소비 도메인이 등록한다 —
  // apps/web/src/domains/creator/anchor-consistency/anchor-lab-i18n.ts.
  {
    id: "anchor-lab",
    namespaces: ["anchorLab"],
    target: "apps/web/src/domains/creator/anchor-consistency/i18n/generated/i18n-anchor-lab-builtins.json",
  },
  // Claude(Anthropic) 연결 카드·AI 아트 디렉터·AI 명령 도우미 화면만 쓰는 신규 네임스페이스. 셸 내장 사전에 넣지 않고
  // 소비 모듈이 등록한다 — apps/web/src/shared/ai/assist/ai-assist-i18n.ts.
  {
    id: "ai-assist",
    namespaces: ["aiAssist"],
    target: "apps/web/src/shared/ai/assist/i18n/generated/i18n-ai-assist-builtins.json",
  },
  // 이야기 컷 제작·긴 원고 분할 화면만 쓰는 네임스페이스. 셸 내장 사전에 넣지 않고 소비 모듈이 등록한다 —
  // apps/web/src/domains/creator/planning/story-beats/story-production-i18n.ts.
  {
    id: "story-production",
    namespaces: ["storyProduction"],
    target: "apps/web/src/domains/creator/planning/story-beats/i18n/generated/i18n-story-production-builtins.json",
  },
  // 이야기 네이티브 무대 편집만 쓰는 네임스페이스. 셸 내장 사전에 넣지 않고 소비 모듈이 등록한다 —
  // apps/web/src/domains/creator/planning/story-beats/story-native-stage-i18n.ts.
  {
    id: "story-native-stage",
    namespaces: ["storyNativeStage"],
    target: "apps/web/src/domains/creator/planning/story-beats/i18n/generated/i18n-story-native-stage-builtins.json",
  },
  // 창작 미디어·이미지 분석 화면만 쓰는 네임스페이스. 셸 내장 사전에 넣지 않고 소비 모듈이 등록한다 —
  // apps/web/src/domains/creator/localization/creator-media-i18n.ts.
  {
    id: "creator-media",
    namespaces: ["creatorMedia"],
    target: "apps/web/src/domains/creator/localization/i18n/generated/i18n-creator-media-builtins.json",
  },
];

const LAZY_APP_BUILTIN_NAMESPACES = new Set(
  LAZY_APP_BUILTIN_GROUPS.flatMap((group) => group.namespaces),
);

const APP_SHELL_TARGET = "apps/web/src/shared/i18n/generated/i18n-app-builtins.json";
const ADMIN_TARGET = "apps/admin-web/src/domains/console/i18n/generated/i18n-admin-builtins.json";

export function collectI18nBuiltinTargets() {
  return [
    APP_SHELL_TARGET,
    ...LAZY_APP_BUILTIN_GROUPS.map((group) => group.target),
    ADMIN_TARGET,
  ];
}

function mergeLocale(repoRoot, scope, locale, namespaceFilter) {
  const root = path.join(repoRoot, "apps/web/public/i18n", scope);
  const merged = {};
  for (const namespace of readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    if (namespaceFilter && !namespaceFilter(namespace)) continue;
    const file = path.join(root, namespace, locale + ".json");
    let source;
    try {
      source = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      throw new TypeError("Expected an object dictionary at " + file);
    }
    Object.assign(merged, source);
  }
  return merged;
}

function render(repoRoot, scope, namespaceFilter) {
  return JSON.stringify({
    en: mergeLocale(repoRoot, scope, "en", namespaceFilter),
    ko: mergeLocale(repoRoot, scope, "ko", namespaceFilter),
  }, null, 2) + "\n";
}

export function computeI18nBuiltinsInputsHash(repoRoot) {
  const files = [
    { path: MODULE_PATH, label: "scripts/generate-i18n-builtins.mjs" },
    { path: path.join(SCRIPT_DIR, "lib/static-gen-cache.mjs"), label: "scripts/lib/static-gen-cache.mjs" },
  ];
  const scopeDirectories = {};
  for (const scope of ["app", "admin"]) {
    const scopeRoot = path.join(repoRoot, "apps/web/public/i18n", scope);
    scopeDirectories[scope] = existsSync(scopeRoot)
      ? readdirSync(scopeRoot, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort((a, b) => a.localeCompare(b, "en"))
      : [];
    for (const rel of listFilesSorted(scopeRoot, (entry) => /(?:^|\/)(?:en|ko)\.json$/u.test(entry))) {
      const normalizedRel = `apps/web/public/i18n/${scope}/${rel}`;
      files.push({ path: path.join(repoRoot, normalizedRel), label: normalizedRel });
    }
  }

  return computeInputsDigest({
    rootDir: repoRoot,
    files,
    extraValues: {
      scopeDirectories,
      targets: collectI18nBuiltinTargets(),
    },
  });
}

export function resolveDefaultI18nBuiltinsCacheFile(repoRoot = DEFAULT_REPO_ROOT, env = process.env) {
  const configured = env.TOONSTUDIO_I18N_BUILTINS_CACHE_FILE?.trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(repoRoot, configured);
  }
  return path.join(repoRoot, "node_modules", ".cache", "toonstudio-gen", "i18n-builtins.json");
}

export function runI18nBuiltinsSync({
  repoRoot = DEFAULT_REPO_ROOT,
  checkOnly = false,
  force = false,
  cacheFile = resolveDefaultI18nBuiltinsCacheFile(repoRoot),
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  const targets = collectI18nBuiltinTargets();

  // --check 모드는 캐시를 신뢰하지 않고 실제 산출물을 직접 대조한다(fail-closed).
  let inputsHash = null;
  if (!checkOnly) {
    inputsHash = computeI18nBuiltinsInputsHash(repoRoot).digest;
    if (!force) {
      const stamp = readCacheStamp(cacheFile);
      const verification = verifyCachedOutputs({
        rootDir: repoRoot,
        generator: GENERATOR_ID,
        stamp,
        expectedInputsHash: inputsHash,
        requiredFiles: targets,
        hashedFiles: targets,
      });
      if (verification.hit) {
        stdout.write(
          `[i18n-builtins] up-to-date (cache hit ${inputsHash.slice(0, 12)}, ${targets.length} targets; pass --force to regenerate)\n`,
        );
        return { skipped: true, stale: [], wrote: [], unchanged: targets, inputsHash, reason: verification.reason };
      }
    }
  }

  const stale = [];
  const wrote = [];
  const unchanged = [];

  const sync = (targetRelative, contents) => {
    const target = path.join(repoRoot, targetRelative);
    let current = "";
    try {
      current = readFileSync(target, "utf8");
    } catch {
      // Missing generated output is stale by definition.
    }
    if (checkOnly) {
      if (current !== contents) {
        stderr.write("[i18n-builtins] stale: " + targetRelative + "\n");
        stale.push(targetRelative);
      }
      return;
    }
    if (!force && current === contents) {
      unchanged.push(targetRelative);
      stdout.write("[i18n-builtins] unchanged " + targetRelative + "\n");
      return;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents);
    wrote.push(targetRelative);
    stdout.write("[i18n-builtins] wrote " + targetRelative + "\n");
  };

  sync(
    APP_SHELL_TARGET,
    render(repoRoot, "app", (namespace) => !LAZY_APP_BUILTIN_NAMESPACES.has(namespace)),
  );
  for (const group of LAZY_APP_BUILTIN_GROUPS) {
    const groupNamespaces = new Set(group.namespaces);
    sync(
      group.target,
      render(repoRoot, "app", (namespace) => groupNamespaces.has(namespace)),
    );
  }
  sync(ADMIN_TARGET, render(repoRoot, "admin"));

  if (!checkOnly && inputsHash) {
    writeCacheStamp(cacheFile, {
      generator: GENERATOR_ID,
      inputsHash,
      rootDir: repoRoot,
      hashedFiles: targets,
    });
  }

  return { skipped: false, stale, wrote, unchanged, inputsHash, reason: checkOnly ? "check" : force ? "forced" : "rebuilt" };
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) {
  const checkOnly = process.argv.includes("--check");
  const force = process.argv.includes("--force") || process.env.TOONSTUDIO_FORCE_I18N_GEN === "1";
  const result = runI18nBuiltinsSync({ repoRoot: DEFAULT_REPO_ROOT, checkOnly, force });
  if (checkOnly && result.stale.length > 0) {
    process.exitCode = 1;
  }
}
