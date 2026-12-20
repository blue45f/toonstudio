'use strict';
/**
 * skill-router-diag.cjs: 9-Domain Runtime Stacktrace & Compiler Error-Code Diagnostic Decoder,
 * 10-Domain Raw Code-Snippet & DSL AST Fingerprinter + Boilerplate Noise Sanitizer,
 * Inline Prompt File-Path / Scoped-Package Extractor, and Explicit Slash-Command Pin Detector.
 */
const path = require('node:path');
const {
  DIAGNOSTIC_SIGNATURES,
  CODE_AST_SIGNATURES,
  FILE_EXT_SIGNALS,
  FILE_CONTENT_SIGNALS,
  STACK_RULES,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const DIAGNOSTIC_FAST_GUARD_RE = /(?:Error\b|Exception\b|FATAL\b|ERR_|EADDR|ECONN|EACCES|EPERM|ENOENT|ENOMEM|WGSL|42P01|42703|23505|23503|42501|SQLITE_|QuotaExceeded|TS2\d{3}\b|TS7\d{3}\b|assignable\s+to\s+type|heap\s+out\s+of\s+memory|drizzle-kit|locator\.|axe-core|AxeBuilder|color-contrast|Hydration\s+failed|re-renders|hook\s+call|error\[E0|cannot\s+borrow|포트\s*충돌)/i;

const CODE_AST_FAST_GUARD_RE = /(?:@compute|@vertex|@fragment|@workgroup_size|@builtin|var<|vec[234]<|CREATE\s+(?:UNIQUE\s+)?INDEX|CREATE\s+POLICY|ROW\s+LEVEL\s+SECURITY|USING\s+gin|jsonb_path_ops|auth\.uid\(|pgTable\s*\(|sqliteTable\s*\(|mysqlTable\s*\(|\.defaultRandom\(|pub\s+unsafe|extern\s+"C"|from_raw_parts|#\[wasm_bindgen|#\[repr\(C\)|std::(?:slice|mem|arch|ptr)|page\.(?:getBy|locator)|toBeVisible\(|toHaveScreenshot\(|useStore\s*\(|useShallow\s*\(|useOptimistic\s*\(|useSyncExternalStore\s*\(|bpy\.(?:ops|context|data)|bmesh\.|\.uv_layers\b|(?:FUN|DAT|LAB)_[0-9a-fA-F]{6,}|__(?:fastcall|cdecl|stdcall)|undefined[1248]\s+|WebAssembly\.instantiate|THREE\.[A-Z]|VRMLoaderPlugin|useFrame\s*\(|Loro(?:Doc|Map|List)|createSyncAccessHandle)/;

// Matches explicit slash skill invocations like "/unslop 대시보드 정리" or "/humanize-korean" (not file paths like /Users/foo/bar.ts)
const SLASH_COMMAND_RE = /(?:^|\s)\/([a-z][a-z0-9-]{2,38})(?=\s|$)/gi;

// Matches inline source paths pasted directly inside natural language prompts (e.g. "crates/brush/src/lib.rs", "apps/web/src/gpu/brush.wgsl")
const INLINE_FILE_PATH_RE = /(?:^|[\s"'`(])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8}|[A-Za-z0-9_-]+\.(?:wgsl|rs|sql|tsx|jsx|vrm|glb|gltf|blend|py))(?=$|[\s"'`),:;])/g;

const SLASH_ALIASES = new Map([
  ['critique', 'impeccable-ui-critique'],
  ['polish', 'impeccable-ui-critique'],
  ['bolder', 'impeccable-ui-critique'],
  ['humanize-ko', 'humanizer-ko'],
  ['grammar', 'korean-grammar-checker'],
  ['psst', 'business-plan-advancement'],
]);

function detectQueryDiagnostics(query) {
  if (!query) return null;
  const hasErr = DIAGNOSTIC_FAST_GUARD_RE.test(query);
  const hasAst = CODE_AST_FAST_GUARD_RE.test(query);
  if (!hasErr && !hasAst) return null;

  const ids = [];
  const astIds = [];
  const tokenMap = new Map();
  let stackMask = 0;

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

  if (hasAst) {
    for (let i = 0; i < CODE_AST_SIGNATURES.length; i += 1) {
      const [astId, rx, toks, bit] = CODE_AST_SIGNATURES[i];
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

  if (ids.length === 0 && astIds.length === 0) return null;
  return {
    ids,
    astIds,
    stackMask,
    tokens: Array.from(tokenMap.entries()),
  };
}

function sanitizeCodeSnippetNoise(query, hasAst) {
  if (!hasAst || !query) return query;
  return query
    // Prevent Ghidra FUN_004012a0 hex symbols from tokenizing as English "fun" (playfulness-fun)
    .replace(/\b(?:FUN|DAT|LAB|PTR)_[0-9a-fA-F]{6,16}\b/g, ' ghidra_decompile ')
    // Prevent JS/TS module `export const/function` from matching 3D `blender-export`
    .replace(/\bexport\s+(?:default\s+)?(?:const|let|var|function|async|type|interface|class)\b/g, ' ')
    // Prevent generic scratch variable names (`const list =`, `let items =`) from hijacking domain facets
    .replace(/\b(?:const|let|var)\s+(?:list|items|data|res|result|arr|obj|val|row|rows)\s*=/g, ' ')
    // Strip UI test selector literals inside Playwright getByTestId('toast') / getByRole('button', ...)
    .replace(/\b(page\.(?:getByTestId|getByRole|getByText|getByLabel|locator))\s*\([^()\n]{1,96}\)/g, '$1')
    // Prevent Blender `bpy.context.active_object` from matching Cloudflare `durable-objects`
    .replace(/\bbpy\.context\.active_object\b/g, ' blender_mesh ')
    // Prevent Supabase RLS `auth.uid()` inside SQL DDL from matching OAuth/MCP auth skills
    .replace(/\bauth\.uid\s*\(\s*\)/g, ' rls_tenant ');
}

function extractInlinePromptSignals(query) {
  if (!query) return { slashPins: null, inlineFiles: null, pkgTokens: null, stackMask: 0 };
  let slashPins = null;
  if (query.includes('/')) {
    SLASH_COMMAND_RE.lastIndex = 0;
    let sm;
    while ((sm = SLASH_COMMAND_RE.exec(query)) !== null) {
      const rawPin = sm[1].toLowerCase();
      if (rawPin === 'tmp' || rawPin === 'var' || rawPin === 'usr' || rawPin === 'etc' || rawPin === 'dev' || rawPin === 'opt' || rawPin === 'users' || rawPin === 'home') continue;
      if (!slashPins) slashPins = new Set();
      slashPins.add(rawPin);
      const aliased = SLASH_ALIASES.get(rawPin);
      if (aliased) slashPins.add(aliased);
    }
  }

  let inlineFiles = null;
  let stackMask = 0;
  const pkgTokenMap = new Map();

  if (query.includes('.') || query.includes('/')) {
    INLINE_FILE_PATH_RE.lastIndex = 0;
    let fm;
    while ((fm = INLINE_FILE_PATH_RE.exec(query)) !== null) {
      const fp = fm[1];
      if (!inlineFiles) inlineFiles = [];
      if (inlineFiles.length < 6 && !inlineFiles.includes(fp)) inlineFiles.push(fp);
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
    }
  }

  if (query.includes('@') || query.includes('-') || query.includes('.')) {
    for (let i = 0; i < FILE_CONTENT_SIGNALS.length; i += 1) {
      const [rx, toks, bit] = FILE_CONTENT_SIGNALS[i];
      if (rx.test(query)) {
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

module.exports = {
  detectQueryDiagnostics,
  sanitizeCodeSnippetNoise,
  extractInlinePromptSignals,
};
