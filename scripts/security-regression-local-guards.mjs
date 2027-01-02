// Conservative local-source recognizers for the security ratchet, not a general
// control/data-flow proof. Unrecognized forms are reported rather than waived.

const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const IDENT = "[A-Za-z_$][\\w$]*";
const MEMBER = IDENT + "(?:\\." + IDENT + ")*";
const POINTER = "(?:ptr|pointer|handle)";
const ZERO = "(?:0n?|null|undefined)(?=\\s*(?:[;,}]|$))";
const start = "(?:^|;)\\s*";

function firstArgument(line) {
  const match = /\b(?:wasm_free|wasmFree)\s*\(/u.exec(line);
  if (!match) return "";
  let depth = 0;
  const offset = match.index + match[0].length;
  for (let i = offset; i < line.length; i++) {
    const ch = line[i];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") {
      if (depth === 0) return line.slice(offset, i).trim();
      depth--;
    } else if (ch === "," && depth === 0) return line.slice(offset, i).trim();
  }
  return "";
}

function declaration(lines, variable, rhs) {
  const pattern = new RegExp("(?:^|[;,])\\s*(?:(?:const|let|var)\\s+)?" + escapeRe(variable)
    + "\\s*=\\s*" + rhs + "(?=\\s*(?:[,;]|$))", "u");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    // Only a declared binding, not an arbitrary assignment from another scope.
    if (!/\b(?:const|let|var)\s+/u.test(line)) continue;
    const match = pattern.exec(line);
    if (match) return { line: i, values: match.slice(1) };
  }
  return null;
}

function pointerOwnership(prevLines, freeLine) {
  const raw = firstArgument(freeLine);
  // Repository's real WASM pointer ABI converter; no arbitrary call exemption.
  const argument = new RegExp("^ptrArgOf\\(\\s*" + IDENT + "\\s*,\\s*(" + IDENT + ")\\s*\\)$", "u").exec(raw)?.[1] ?? raw;
  const direct = new RegExp("^(" + IDENT + ")\\.(" + POINTER + ")$", "u").exec(argument);
  const local = new RegExp("^" + IDENT + "$", "u").test(argument) ? argument : null;
  if (direct) return { owner: direct[1], field: direct[2], local: null, aliasAt: -1 };
  if (!local) return null;
  const bound = declaration(prevLines, local, "(" + IDENT + ")\\??\\.(" + POINTER + ")(?:\\s*\\?\\?\\s*0n?)?");
  return bound ? { owner: bound.values[0], field: bound.values[1], local, aliasAt: bound.line }
    : { owner: null, field: null, local, aliasAt: -1 };
}

function scalarClear(line, target) {
  return new RegExp(start + escapeRe(target) + "\\s*=\\s*" + ZERO, "u").test(line);
}

// Exclude a clear/declaration inside a sibling block which has already closed
// before the free/alloc. Object-literal braces are balanced on the same path;
// an unmatched closing brace at the window start invalidates earlier scopes.
function linesInFollowingScope(lines) {
  let stack = [];
  let identity = 0;
  const starts = [];
  for (const line of lines) {
    starts.push(stack.slice());
    for (const ch of line) {
      if (ch === "{") stack.push(++identity);
      else if (ch === "}") {
        if (stack.length > 0) stack.pop();
        else stack = [++identity];
      }
    }
  }
  return lines.map((line, i) => starts[i].every((scope, depth) => scope === stack[depth]) ? line : "");
}

export function hasMatchingPointerClear(prevLines, freeLine, afterLines) {
  prevLines = linesInFollowingScope(prevLines);
  afterLines = linesInFollowingScope(afterLines);
  const ownership = pointerOwnership(prevLines, freeLine);
  if (!ownership) return false;
  const { owner, field, local, aliasAt } = ownership;
  if (!owner) return afterLines.some((line) => scalarClear(line, local));
  const pointer = owner + "." + field;
  if (afterLines.some((line) => scalarClear(line, pointer))) return true;
  // A saved alias must be cleared at the original owner, never just at the alias.
  const eligibleBefore = prevLines.slice(aliasAt + 1);
  if (local && eligibleBefore.some((line) => scalarClear(line, pointer))) return true;

  const indexed = declaration(prevLines, owner, "(" + MEMBER + ")\\[\\s*(" + IDENT + ")\\s*\\]");
  if (indexed) {
    const location = escapeRe(indexed.values[0]) + "\\[\\s*" + escapeRe(indexed.values[1]) + "\\s*\\]";
    const indexedClear = new RegExp(start + location + "\\s*=\\s*(?:" + ZERO
      + "|\\{\\s*" + escapeRe(field) + "\\s*:\\s*0n?\\s*,\\s*capacity\\s*:\\s*0n?\\s*\\}(?=\\s*(?:;|$)))", "u");
    if (local && prevLines.slice(Math.max(indexed.line, aliasAt) + 1).some((line) => indexedClear.test(line))) return true;
    if (afterLines.some((line) => indexedClear.test(line))) return true;
  }

  const mapped = declaration(prevLines, owner, "(" + MEMBER + ")\\.get\\(\\s*(" + IDENT + ")\\s*\\)");
  if (mapped) {
    const deletion = new RegExp(start + escapeRe(mapped.values[0]) + "\\.delete\\(\\s*"
      + escapeRe(mapped.values[1]) + "\\s*\\)(?=\\s*(?:;|$))", "u");
    if (prevLines.slice(mapped.line + 1).some((line) => deletion.test(line))) return true;
    if (afterLines.some((line) => deletion.test(line))) return true;
  }
  return false;
}

// Exact known non-secret configuration identifiers. A new identifier can be
// reviewed explicitly instead of exempting all uppercase/lowercase secret-shaped values.
const NON_SECRET_CONFIG_LITERALS = new Map([
  ["ENV_SECRET_ACCESS_KEY", "TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY"],
  ["PAID_OPERATIONS_SETTING_KEY", "paid_operations_enabled"],
  ["WAITLIST_SETTING_KEY", "credit_waitlist_summary"],
  ["REFERRAL_CLAIMS_SETTING_KEY", "credit_referral_claims"],
  ["TEAM_QUOTAS_SETTING_KEY", "team_credit_subwallet_allocations"],
]);
export const isKnownNonSecretConfigLiteral = (name, value) => (
  !/^[0-9a-f]{16,}$/u.test(value) && NON_SECRET_CONFIG_LITERALS.get(name) === value
);

const LIMIT = "(?:maxBytes|maxOutputBytes|maxEntryUncompressedBytes|maxEntryBytes|maxRawBytes|expectedBytes|context\\.expectedBytes|MAX_[A-Z0-9_]*(?:BYTES|SIZE|DECOMPRESS|UNCOMPRESS|OUTPUT))";

function checkedReaderBound(segment, reader) {
  const read = new RegExp("\\b(?:const|let|var)\\s+(?:(" + IDENT + ")|\\{([^}]+)\\})\\s*=\\s*await\\s+(?:awaitWithAbort\\(\\s*)?"
    + escapeRe(reader) + "\\.read\\(\\s*\\)", "u").exec(segment);
  if (!read) return false;
  const tail = segment.slice(read.index + read[0].length);
  const expressions = [];
  if (read[1]) {
    expressions.push(read[1] + ".value");
    const alias = new RegExp("\\bconst\\s+(" + IDENT + ")\\s*=\\s*" + escapeRe(read[1]) + "\\.value(?=\\s*;)", "u").exec(tail);
    if (alias) expressions.push(alias[1]);
  } else if (/\bvalue\b/u.test(read[2])) expressions.push("value");

  for (const expr of expressions) {
    const byteLength = escapeRe(expr) + "\\.byteLength";
    const guard = new RegExp("\\bif\\s*\\(\\s*(?:!\\(" + IDENT + "\\s+instanceof\\s+Uint8Array\\)\\s*\\|\\|\\s*)?(" + IDENT + ")(?:\\s*\\+\\s*(" + byteLength + "))?\\s*>\\s*(" + LIMIT + ")\\s*\\)\\s*(?:\\{[^}]*?\\bthrow\\b|throw\\b)", "u").exec(tail);
    if (!guard) continue;
    const counter = escapeRe(guard[1]);
    const initial = new RegExp("\\b(?:let|var)\\s+" + counter + "\\s*=\\s*0(?=\\s*[,;])", "u");
    if (!initial.test(segment.slice(0, read.index))) continue;
    const increment = new RegExp("\\b" + counter + "\\s*\\+=\\s*" + byteLength + "(?=\\s*;)", "u");
    // Either count then check, or check the prospective count before adding.
    if (guard[2] ? increment.test(tail.slice(guard.index + guard[0].length)) : increment.test(tail.slice(0, guard.index))) return true;
  }
  return false;
}

/** Each stream needs its own reader and cumulative byte check. Names alone never suffice. */
export function hasCheckedDecompressionReader(code, index, nextIndex) {
  const startIndex = code.lastIndexOf(";", index) + 1;
  const endIndex = code.indexOf(";", index);
  if (endIndex < 0) return false;
  const assignment = code.slice(startIndex, endIndex);
  const binding = new RegExp("(?:^|[\\n{])\\s*(?:(?:const|let|var)\\s+)?(" + IDENT + ")\\s*=", "u").exec(assignment)?.[1];
  if (!binding) return false;
  const segment = code.slice(endIndex + 1, Math.min(nextIndex, endIndex + 3500));
  let reader = binding;
  if (!/\.getReader\s*\(/u.test(assignment)) {
    const stream = escapeRe(binding);
    const readerAssignment = new RegExp("(?:^|[\\n;{])\\s*(?:(?:const|let|var)\\s+)?(" + IDENT + ")\\s*=\\s*(?:"
      + stream + "(?:\\.readable)?|" + MEMBER + "\\.pipeThrough\\(\\s*" + stream + "\\s*\\))\\.getReader\\(\\s*\\)\\s*;", "u").exec(segment);
    if (readerAssignment) {
      reader = readerAssignment[1];
    } else {
      // Only the actual defined helper, called with this stream, and itself
      // consuming its readable reader with a checked cumulative byte count.
      const delegation = new RegExp("\\breturn\\s+runTransformStreamBounded\\(\\s*" + stream + "\\s*,[^;]+,\\s*maxOutputBytes\\s*\\)", "u");
      const helper = /async function runTransformStreamBounded\([\s\S]*?\n\}/u.exec(code.slice(0, index))?.[0];
      if (!delegation.test(segment) || !helper || !/const reader\s*=\s*transform\.readable\.getReader\(\)/u.test(helper)) return false;
      return checkedReaderBound(helper, "reader");
    }
  }
  return checkedReaderBound(segment, reader);
}
