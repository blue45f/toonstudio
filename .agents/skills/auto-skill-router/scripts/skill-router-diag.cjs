'use strict';
/**
 * skill-router-diag.cjs: 9-Domain Runtime Stacktrace & Compiler Error-Code Diagnostic Decoder,
 * 19-Domain Code/Manifest/Infra/Diagram/Contract ASTs + Markdown Code-Fence Language Decoder,
 * 12-Domain CLI Command & Official Docs URL Decoder, Unified Git Diff (`+` vs `-`) Polarity Analyzer,
 * Phase-Lock Intent Detector, Multi-Turn Anaphora & Loaded-Skill Normalizer, Inline File-Path / Package Extractor,
 * and Slash-Command Pin Detector.
 */
const path = require('node:path');
const {
  DIAGNOSTIC_SIGNATURES,
  CODE_AST_SIGNATURES,
  CLI_AND_URL_SIGNATURES,
  FENCED_CODE_LANG_MAP,
  DIFF_REMOVED_TECH_SIGNATURES,
  FILE_EXT_SIGNALS,
  FILE_CONTENT_SIGNALS,
  STACK_RULES,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const DIAGNOSTIC_FAST_GUARD_RE = /(?:Error\b|Exception\b|FATAL\b|ERR_|EADDR|ECONN|EACCES|EPERM|ENOENT|ENOMEM|WGSL|42P01|42703|23505|23503|42501|SQLITE_|QuotaExceeded|TS2\d{3}\b|TS7\d{3}\b|assignable\s+to\s+type|heap\s+out\s+of\s+memory|drizzle-kit|locator\.|axe-core|AxeBuilder|color-contrast|Hydration\s+failed|re-renders|hook\s+call|error\[E0|cannot\s+borrow|포트\s*충돌)/i;

const CODE_AST_FAST_GUARD_RE = /(?:@compute|@vertex|@fragment|@workgroup_size|@builtin|var<|vec[234]<|CREATE\s+(?:UNIQUE\s+)?INDEX|CREATE\s+POLICY|ROW\s+LEVEL\s+SECURITY|USING\s+gin|jsonb_path_ops|auth\.uid\(|pgTable\s*\(|sqliteTable\s*\(|mysqlTable\s*\(|\.defaultRandom\(|pub\s+unsafe|extern\s+"C"|from_raw_parts|#\[wasm_bindgen|#\[repr\(C\)|std::(?:slice|mem|arch|ptr)|page\.(?:getBy|locator)|toBeVisible\(|toHaveScreenshot\(|useStore\s*\(|useShallow\s*\(|useOptimistic\s*\(|useSyncExternalStore\s*\(|bpy\.(?:ops|context|data)|bmesh\.|\.uv_layers\b|(?:FUN|DAT|LAB)_[0-9a-fA-F]{6,}|__(?:fastcall|cdecl|stdcall)|undefined[1248]\s+|WebAssembly\.instantiate|THREE\.[A-Z]|VRMLoaderPlugin|useFrame\s*\(|Loro(?:Doc|Map|List)|createSyncAccessHandle|\[(?:dependencies|dev-dependencies|workspace\.dependencies)\]|crate-type\s*=|\[\[(?:d1_databases|r2_buckets|kv_namespaces|queues\.producers)\]\]|durable_objects\.bindings|ExportedHandler<|['"]use server['"]|NextResponse\.json\s*\(|generateStaticParams\s*\(|revalidate(?:Path|Tag)\s*\(|@(?:Controller|Injectable|Module|UseGuards)\s*\(|\b(?:CanActivate|ExecutionContext|BadRequestException)\b|\b(?:useCurrentFrame|useVideoConfig)\s*\(|<Composition\b|\binterpolate\s*\(\s*frame\b|\b(?:C4Context|C4Container|C4Component|sequenceDiagram|erDiagram|stateDiagram-v2)\b|\bflowchart\s+(?:TD|TB|LR|RL|BT)\b|\bz\.(?:object|discriminatedUnion|strictObject)\s*\(|\bopenapi:\s*['"]3\.|\bruns-on:|\buses:\s*actions\/|\bworkflow_dispatch:|diff --git a\/|@@ -\d+)/;

const CLI_URL_FAST_GUARD_RE = /(?:https?:\/\/|\b(?:playwright|drizzle-kit|supabase|cargo|wasm-(?:pack|opt|bindgen)|wrangler|pyftsubset|analyzeHeadless|ghidraRun|radare2|objdump|r2\s+-)\b)/i;

const CODE_FENCE_HEADER_RE = /(?:^|\n)[ \t]*```([a-zA-Z0-9_+-]{2,16})(?=[ \t]*(?:\r?\n|$))/g;

const CONTINUATION_ANAPHORA_RE = /(?:(?:^|\s)(?:거기에|거기다|여기에|여기다|그거|이거|저거|그것|이것|방금|아까|이어서|추가로|덧붙여|마저|위에서|앞에서)(?=\s|[은는을를이가도만]|$)|그\s*(?:위|다음|뒤|안|스키마|컴포넌트|셰이더|화면|코드|패치)에|\b(?:for|on|to|in)\s+(?:it|that|this|them)\b|\b(?:from\s+earlier|previous\s+(?:one|step|turn|schema|component|shader|file|patch)|also\s+(?:add|check|audit|optimize|verify|polish|run)|now\s+(?:add|check|audit|optimize|verify|polish|run))\b)/i;

const UNIFIED_DIFF_GUARD_RE = /(?:^|\n)(?:diff --git a\/\S+\s+b\/\S+|---\s+a\/\S+|\+\+\+\s+b\/\S+|@@\s+-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s+@@)/;

// Matches explicit slash skill invocations like "/unslop 대시보드 정리" or "/humanize-korean" (not file paths like /Users/foo/bar.ts)
const SLASH_COMMAND_RE = /(?:^|\s)\/([a-z][a-z0-9-]{2,38})(?=\s|$)/gi;

// Matches inline source paths pasted directly inside natural language prompts (e.g. "crates/brush/src/lib.rs", "apps/web/src/gpu/brush.wgsl")
const INLINE_FILE_PATH_RE = /(?:^|[\s"'`(])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8}|[A-Za-z0-9_-]+\.(?:wgsl|rs|sql|tsx|jsx|vrm|glb|gltf|blend|py|toml))(?=$|[\s"'`),:;])/g;

const SLASH_ALIASES = new Map([
  ['critique', 'impeccable-ui-critique'],
  ['polish', 'impeccable-ui-critique'],
  ['bolder', 'impeccable-ui-critique'],
  ['simplify', 'ui-ux-simplifier'],
  ['humanize-ko', 'humanizer-ko'],
  ['grammar', 'korean-grammar-checker'],
  ['psst', 'business-plan-advancement'],
  ['redteam', 'adversarial-fresh-verifier'],
  ['audit', 'production-readiness-check'],
  ['arch', 'system-architecture-planning'],
]);

const PHASE_4_LOCK_RE = /(?:(?:코드|구현|파일|소스|로직)\s*(?:은|는|을|를)?\s*(?:수정하|고치|바꾸|변경하|건드리|만지|작성하)지\s*말고(?:(?!\.\s)[^\n!?]){0,80}(?:감사|검증|리뷰|점검|진단|레드팀|준비도|완성도)|(?:구현|수정)\s*(?:없이|말고)(?:(?!\.\s)[^\n!?]){0,48}(?:레드팀|전수\s*감사|프로덕션\s*준비도|서비스\s*완성도|스펙\s*컴플라이언스)|\b(?:do\s+not|don't|without)\s+(?:modify(?:ing)?|edit(?:ing)?|chang(?:e|ing)|touch(?:ing)?|writ(?:e|ing)|implement(?:ing)?)\s+(?:any\s+)?(?:code|files|source|implementation)\b(?:(?!\.\s)[^\n!?]){0,84}\b(?:audit|verify|verification|review|red[- ]team|readiness|completeness|compliance)\b)/i;

const PHASE_1_LOCK_RE = /(?:(?:직접\s*)?(?:코드\s*)?(?:구현|코딩|개발)\s*(?:은|는|을|를)?\s*(?:하지\s*말고|말고|없이|제외하고)(?:(?!\.\s)[^\n!?]){0,80}(?:설계|아키텍처|다이어그램|스펙|기획|사업계획서|재무모델|PRD|ADR)|\b(?:without|do\s+not|don't|skip)\s+(?:writing\s+(?:any\s+)?code|implement(?:ing|ation)|coding)\b(?:(?!\.\s)[^\n!?]){0,84}\b(?:architecture|design|prd|spec|adr|c4|diagram|schema\s+plan)\b)/i;

function normalizeDiffPath(rawPath) {
  if (!rawPath) return null;
  const trimmed = rawPath.trim().replace(/^["']|["']$/g, '').split(/\t/)[0];
  if (!trimmed || trimmed === '/dev/null' || trimmed === 'dev/null') return null;
  if (trimmed.startsWith('b/') || trimmed.startsWith('a/')) return trimmed.slice(2);
  return trimmed;
}

function analyzeUnifiedDiffPatch(query) {
  if (!query || (!query.includes('@@') && !query.includes('diff --git') && !query.includes('+++ b/'))) return null;
  if (!UNIFIED_DIFF_GUARD_RE.test(query)) return null;

  const lines = query.split(/\r?\n/);
  const diffFiles = [];
  const positiveLines = [];
  const removedLines = [];
  let inDiffBlock = false;

  const pushDiffFile = (p) => {
    const clean = normalizeDiffPath(p);
    if (clean && clean.length >= 3 && !clean.startsWith('/') && !clean.includes('..') && diffFiles.length < 6 && !diffFiles.includes(clean)) {
      diffFiles.push(clean);
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('diff --git ')) {
      inDiffBlock = true;
      const m = /^diff --git a\/(\S+)\s+b\/(\S+)/.exec(line);
      if (m) pushDiffFile(m[2] !== '/dev/null' ? m[2] : m[1]);
      continue;
    }
    if (line.startsWith('index ') && /^index [0-9a-f]{6,40}\.\.[0-9a-f]{6,40}\b/i.test(line)) {
      inDiffBlock = true;
      continue;
    }
    if (line.startsWith('--- ')) {
      if (line.startsWith('--- a/') || line.startsWith('--- /dev/null') || inDiffBlock) {
        inDiffBlock = true;
        continue;
      }
    }
    if (line.startsWith('+++ ')) {
      if (line.startsWith('+++ b/') || line.startsWith('+++ /dev/null') || inDiffBlock) {
        inDiffBlock = true;
        pushDiffFile(line.slice(4));
        continue;
      }
    }
    if (line.startsWith('@@ ')) {
      const hm = /^@@\s+-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s+@@(.*)$/.exec(line);
      if (hm) {
        inDiffBlock = true;
        if (hm[1] && hm[1].trim()) positiveLines.push(hm[1].trim());
        continue;
      }
    }
    if (inDiffBlock && line.startsWith('+') && !line.startsWith('+++')) {
      positiveLines.push(line.slice(1));
      continue;
    }
    if (inDiffBlock && line.startsWith('-') && !line.startsWith('---')) {
      removedLines.push(line.slice(1));
      continue;
    }
    positiveLines.push(line);
  }

  if (!inDiffBlock) return null;
  const positiveText = positiveLines.join('\n');
  const removedText = removedLines.join('\n');
  const removedTargets = [];
  if (removedText) {
    for (let i = 0; i < DIFF_REMOVED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = DIFF_REMOVED_TECH_SIGNATURES[i];
      if (rx.test(removedText) && !rx.test(positiveText)) removedTargets.push(techId);
    }
  }
  return {
    positiveText,
    diffFiles,
    removedTargets,
  };
}

function detectPhaseLockIntent(query) {
  if (!query || query.length < 10) return 0;
  if (PHASE_4_LOCK_RE.test(query)) return 4;
  if (PHASE_1_LOCK_RE.test(query)) return 1;
  return 0;
}

function detectQueryDiagnostics(query, hasUnifiedDiff = false) {
  if (!query && !hasUnifiedDiff) return null;
  const hasErr = Boolean(query && DIAGNOSTIC_FAST_GUARD_RE.test(query));
  const hasAst = Boolean(hasUnifiedDiff || (query && CODE_AST_FAST_GUARD_RE.test(query)));
  const hasFence = Boolean(query && query.includes('```'));
  const hasCliUrl = Boolean(query && CLI_URL_FAST_GUARD_RE.test(query));
  if (!hasErr && !hasAst && !hasFence && !hasCliUrl) return null;

  const ids = [];
  const astIds = [];
  const cliUrlIds = [];
  const fencedLangs = [];
  const tokenMap = new Map();
  let stackMask = 0;

  if (hasFence && query) {
    CODE_FENCE_HEADER_RE.lastIndex = 0;
    let fm;
    while ((fm = CODE_FENCE_HEADER_RE.exec(query)) !== null) {
      const rawLang = fm[1].toLowerCase();
      const mapped = FENCED_CODE_LANG_MAP.get(rawLang);
      if (mapped) {
        const [canonicalLang, toks, bit] = mapped;
        if (!fencedLangs.includes(canonicalLang)) fencedLangs.push(canonicalLang);
        stackMask |= (bit || 0);
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.48 : 1.24;
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }

  if (hasCliUrl && query) {
    for (let i = 0; i < CLI_AND_URL_SIGNATURES.length; i += 1) {
      const [sigId, rx, toks, bit] = CLI_AND_URL_SIGNATURES[i];
      if (rx.test(query)) {
        cliUrlIds.push(sigId);
        stackMask |= (bit || 0);
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.56 : (t === 1 ? 1.36 : 1.18);
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }

  if (hasErr) {
    for (let i = 0; i < DIAGNOSTIC_SIGNATURES.length; i += 1) {
      const [diagId, rx, toks, bit] = DIAGNOSTIC_SIGNATURES[i];
      if (rx.test(query)) {
        ids.push(diagId);
        stackMask |= (bit || 0);
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.28 : 1.10;
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }

  if (hasAst && query) {
    for (let i = 0; i < CODE_AST_SIGNATURES.length; i += 1) {
      const [astId, rx, toks, bit] = CODE_AST_SIGNATURES[i];
      if (astId === 'ast-unified-git-diff') continue;
      if (rx.test(query)) {
        astIds.push(astId);
        stackMask |= (bit || 0);
        for (let t = 0; t < toks.length; t += 1) {
          const w = t === 0 ? 1.62 : (t === 1 ? 1.42 : 1.22);
          if ((tokenMap.get(toks[t]) || 0) < w) tokenMap.set(toks[t], w);
        }
      }
    }
  }
  if (hasUnifiedDiff && !astIds.includes('ast-unified-git-diff')) {
    astIds.push('ast-unified-git-diff');
  }

  if (ids.length === 0 && astIds.length === 0 && fencedLangs.length === 0 && cliUrlIds.length === 0) return null;
  return {
    ids,
    astIds,
    cliUrlIds,
    fencedLangs,
    stackMask,
    tokens: Array.from(tokenMap.entries()),
  };
}

function sanitizeCodeSnippetNoise(query, hasAst) {
  if (!query) return query;
  let cleaned = query.includes('```')
    ? query.replace(/(?:^|\n)[ \t]*```[a-zA-Z0-9_+-]{0,16}[ \t]*(?=\r?\n|$)/g, '\n')
    : query;
  if (cleaned.includes('http')) {
    cleaned = cleaned.replace(/https?:\/\/\S+/gi, ' ');
  }
  if (!hasAst) return cleaned;
  return cleaned
    // Prevent Ghidra FUN_004012a0 hex symbols from tokenizing as English "fun" (playfulness-fun)
    .replace(/\b(?:FUN|DAT|LAB|PTR)_[0-9a-fA-F]{6,16}\b/g, ' ghidra_decompile ')
    // Prevent JS/TS module `export const/function` from matching 3D `blender-export`
    .replace(/\bexport\s+(?:default\s+)?(?:const|let|var|function|async|type|interface|class)\b/g, ' ')
    // Prevent generic scratch variable names (`const list =`, `const frame =`) from hijacking domain facets
    .replace(/\b(?:const|let|var)\s+(?:list|items|data|res|result|arr|obj|val|row|rows|frame|opacity)\s*=/g, ' ')
    // Strip UI test selector literals, revalidatePath('/...'), Zod primitive calls (`z.string()`), and Mermaid C4 node labels (`Container(...)`)
    .replace(/\b(page\.(?:getByTestId|getByRole|getByText|getByLabel|locator)|revalidate(?:Path|Tag))\s*\([^()\n]{1,96}\)/g, '$1')
    .replace(/\bz\.(?:string|number|boolean|bigint|date|symbol|undefined|null|void|any|unknown)\s*\([^()\n]{0,48}\)/g, ' zod_field ')
    .replace(/\b(?:Person|System|Container|ContainerDb|ContainerQueue|Component)(?:_Ext)?\s*\([^()\n]{1,120}\)/g, ' c4_node ')
    .replace(/\b(?:useCurrentFrame|useVideoConfig)\s*\(\s*\)|\binterpolate\s*\(\s*frame\b/g, ' remotion ')
    // Prevent Blender `bpy.context.active_object` from matching Cloudflare `durable-objects`
    .replace(/\bbpy\.context\.active_object\b/g, ' blender_mesh ')
    // Prevent Supabase RLS `auth.uid()` inside SQL DDL from matching OAuth/MCP auth skills
    .replace(/\bauth\.uid\s*\(\s*\)/g, ' rls_tenant ')
    // Scrub Cargo.toml / package.json / wrangler.toml metadata boilerplate (`version = "1.2"` -> avoids `version-bump`)
    .replace(/\b(?:version|edition|compatibility_date)\s*=\s*"[^"\n]{1,32}"/g, ' ')
    .replace(/"(?:version|name|private|type)"\s*:\s*(?:"[^"\n]{1,48}"|true|false)/g, ' ')
    // Scrub CLI flag boilerplate (`--project=chromium`, `--flavor=woff2`) after CLI signature has decoded
    .replace(/\s--[a-z0-9_-]+(?:=[^\s"']+)?/gi, ' ');
}

function extractInlinePromptSignals(query, preExtractedDiffFiles = null) {
  if (!query) return { slashPins: null, inlineFiles: preExtractedDiffFiles, pkgTokens: null, stackMask: 0 };
  const urlScrubbed = query.includes('http') ? query.replace(/https?:\/\/\S+/gi, ' ') : query;
  let slashPins = null;
  if (urlScrubbed.includes('/')) {
    SLASH_COMMAND_RE.lastIndex = 0;
    let sm;
    while ((sm = SLASH_COMMAND_RE.exec(urlScrubbed)) !== null) {
      const rawPin = sm[1].toLowerCase();
      if (rawPin === 'tmp' || rawPin === 'var' || rawPin === 'usr' || rawPin === 'etc' || rawPin === 'dev' || rawPin === 'opt' || rawPin === 'users' || rawPin === 'home') continue;
      if (!slashPins) slashPins = new Set();
      slashPins.add(rawPin);
      const aliased = SLASH_ALIASES.get(rawPin);
      if (aliased) slashPins.add(aliased);
    }
  }

  let inlineFiles = preExtractedDiffFiles && preExtractedDiffFiles.length > 0 ? preExtractedDiffFiles.slice(0, 6) : null;
  let stackMask = 0;
  const pkgTokenMap = new Map();

  const applyFileExtSignals = (fp) => {
    for (let r = 0; r < FILE_EXT_SIGNALS.length; r += 1) {
      const [rx, sigs] = FILE_EXT_SIGNALS[r];
      if (rx.test(fp)) {
        for (let s = 0; s < sigs.length; s += 1) {
          if ((pkgTokenMap.get(sigs[s]) || 0) < 0.78) pkgTokenMap.set(sigs[s], 0.78);
        }
        const joined = sigs.join(' ');
        for (let k = 0; k < STACK_RULES.length; k += 1) {
          if (STACK_RULES[k][2].test(joined)) stackMask |= STACK_RULES[k][1];
        }
      }
    }
  };

  if (inlineFiles) {
    for (let i = 0; i < inlineFiles.length; i += 1) applyFileExtSignals(inlineFiles[i]);
  }

  if (urlScrubbed.includes('.') || urlScrubbed.includes('/')) {
    INLINE_FILE_PATH_RE.lastIndex = 0;
    let fm;
    while ((fm = INLINE_FILE_PATH_RE.exec(urlScrubbed)) !== null) {
      const fp = (preExtractedDiffFiles && (fm[1].startsWith('a/') || fm[1].startsWith('b/')))
        ? fm[1].slice(2)
        : fm[1];
      if (!inlineFiles) inlineFiles = [];
      if (inlineFiles.length < 6 && !inlineFiles.includes(fp)) {
        inlineFiles.push(fp);
        applyFileExtSignals(fp);
      }
    }
  }

  if (urlScrubbed.includes('@') || urlScrubbed.includes('-') || urlScrubbed.includes('.')) {
    for (let i = 0; i < FILE_CONTENT_SIGNALS.length; i += 1) {
      const [rx, toks, bit] = FILE_CONTENT_SIGNALS[i];
      if (rx.test(urlScrubbed)) {
        stackMask |= bit;
        for (let t = 0; t < toks.length; t += 1) {
          if ((pkgTokenMap.get(toks[t]) || 0) < 0.72) pkgTokenMap.set(toks[t], 0.72);
        }
      }
    }
  }

  return {
    slashPins,
    inlineFiles,
    pkgTokens: pkgTokenMap.size > 0 ? Array.from(pkgTokenMap.entries()) : null,
    stackMask,
  };
}

function normalizeLoadedSkillSet(rawLoaded) {
  if (!rawLoaded) return null;
  const items = Array.isArray(rawLoaded)
    ? rawLoaded
    : String(rawLoaded).split(/[\s,;]+/);
  let out = null;
  for (let i = 0; i < items.length && (!out || out.size < 32); i += 1) {
    let s = String(items[i] || '').trim().toLowerCase();
    if (!s) continue;
    s = s.replace(/^(?:gemini:\/\/)?(?:user|system|plugin):/, '').replace(/^\/+/, '').replace(/\/skill\.md$/i, '').replace(/\.md$/i, '').trim();
    if (s.length >= 2 && /^[a-z0-9][a-z0-9_-]{1,63}$/.test(s)) {
      if (!out) out = new Set();
      out.add(s);
      const aliased = SLASH_ALIASES.get(s);
      if (aliased) out.add(aliased);
    }
  }
  return out;
}

function hasAnaphoricFollowUp(query) {
  if (!query || query.length < 4) return false;
  return CONTINUATION_ANAPHORA_RE.test(query);
}

module.exports = {
  analyzeUnifiedDiffPatch,
  detectPhaseLockIntent,
  detectQueryDiagnostics,
  sanitizeCodeSnippetNoise,
  extractInlinePromptSignals,
  normalizeLoadedSkillSet,
  hasAnaphoricFollowUp,
};
