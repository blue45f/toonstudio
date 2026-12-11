import { createRequire } from "node:module";
import { sanitizeManuscript } from "./creative-assist.mjs";
import { createIllustrationLibrary, isValidIllustrationImage } from "./illustration-library.mjs";
import { digestLocalTextInput } from "./local-text-ledger.mjs";

const require = createRequire(import.meta.url);
const provider = "cloudflare";
const model = "@cf/black-forest-labs/flux-1-schnell";
const maxPages = 5;
const maxPrompt = 2_000;
const maxList = 10;
const comicIdPattern = /^[a-f0-9]{64}$/u;
const freePool = { status: "free_pool", maxCredits: 0, serverReceipt: false };
const imageStatusFields = new Set([
  "configured", "provider", "model", "width", "height", "userDailyLimit", "requiresAuth",
  "dataUsage", "dataTermsLabel", "references",
]);
const expectedRefusals = new Map([
  ["FREE_AI_IMAGE_UNAVAILABLE", 503], ["FREE_AI_IMAGE_DAILY_LIMIT", 429],
  ["FREE_AI_IMAGE_POOL_EXHAUSTED", 429], ["FREE_AI_IMAGE_REJECTED", 422],
]);

function plainText(value, limit, singleLine = false) {
  if (typeof value !== "string" || !value.trim() || value.length > limit || !value.isWellFormed()) return false;
  if (singleLine && /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return false;
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code === 127 || (code < 32 && ![9, 10, 13].includes(code))) return false;
  }
  return !/data:[^,\s]*;base64,/iu.test(value);
}

// 웹의 무료 이미지 서비스에서 확인한 무학습 모델 한 종류만 사용한다.
// 텍스트의 creditLimit이나 개인 API 키, 다른 제공자는 이미지 사용 승인이 아니다.
function canGenerate(status, remaining) {
  return status?.configured === true && status.requiresAuth === true
    && status.provider === provider && status.model === model && status.dataUsage === "no-training"
    && Number.isSafeInteger(status.userDailyLimit) && status.userDailyLimit >= remaining
    && Object.keys(status).every(key => imageStatusFields.has(key));
}

function imageFromResponse(data, limit) {
  const image = { base64: data?.image?.base64, mimeType: data?.image?.contentType };
  const remaining = data?.quota?.userRemaining;
  if (data?.provider !== provider || data.model !== model || data.aiDisclosure?.aiGenerated !== true
    || Object.keys(data).some(key => !["provider", "model", "image", "quota", "aiDisclosure"].includes(key))
    || data.quota?.userDailyLimit !== limit || !Number.isSafeInteger(remaining) || remaining < 0 || remaining >= limit
    || Object.keys(data.quota).some(key => !["userDailyLimit", "userRemaining"].includes(key))
    || !isValidIllustrationImage(image)) return null;
  return image;
}

function promptsFor(input, style, language) {
  if (input.kind === "character") return [[
    style.prompt, "Draw one reference portrait of the following original comic character.",
    "Frame the head and shoulders, show clear facial features, hair and outfit. Plain background. No text.",
    "Character name: " + input.title, "Appearance: " + input.pages[0],
  ].join("\n")];
  return input.pages.map((page, index) => [
    style.prompt, "Draw a complete comic page with ordered panels, readable gutters and consistent character designs.",
    "Title: " + input.title, "Page " + (index + 1) + " of " + input.pages.length,
    "Render only scripted dialogue in " + language.nameEn + " (" + language.id + ").",
    "Page script:", page,
  ].join("\n"));
}

function stopped(code, count, uncertain = false) {
  // 중간에서 멈춘 묶음은 완성본으로 노출하지 않는다. 확인된 이미지 수와 마지막 요청의 상태를 분리한다.
  return {
    ok: false, execution: { status: uncertain ? "unknown" : "failed", kind: "account_model",
      aiExecuted: count > 0 ? true : uncertain ? null : false, imagesGenerated: count },
    billing: uncertain ? { status: "unknown", maxCredits: 0, chargedCredits: null, retry: "reconciliation_required" }
      : count ? freePool : { status: "not_requested", maxCredits: 0 },
    persistence: { status: "not_saved", scope: "device" },
    error: { code, retry: uncertain || count > 0 ? "do_not_resend" : "new_operation_after_fix" },
  };
}

/** 계정 호스트와 같은 세션·기기 원장을 사용한다. 읽기에도 현재 계정 확인이 필요하다. */
export function createAccountIllustrationHost({
  contracts, stateFile, request, readAccount, mutate, validMutation, assertCurrent, failure, AccountRequestError,
}) {
  function libraryFor(scope) {
    if (!stateFile) throw new AccountRequestError("state_file_required");
    return createIllustrationLibrary({ stateFile, ownerId: scope.ownerId });
  }
  function checked(result) {
    if (!result.ok) throw new AccountRequestError("illustration_" + result.code.replaceAll("-", "_"));
    return result;
  }

  async function generate(scope, input, prompts) {
    const library = libraryFor(scope);
    const images = [];
    let remaining;
    try {
      // 원장이 없어진 기기에서도 보관된 결과가 있으면 다시 생성하지 않는다.
      const check = await library.check({ operationId: input.operationId, kind: input.kind, title: input.title,
        styleId: input.artStyleId, pageCount: prompts.length });
      if (check.code === "already-saved") return stopped("illustration_already_saved", 0, true);
      checked(check);
    } catch { return stopped("illustration_storage_unavailable", 0); }
    for (const [index, prompt] of prompts.entries()) {
      assertCurrent(scope);
      let status;
      try {
        status = (await request(scope, "/api/studio-ai/status"))?.images;
      } catch { return stopped("image_status_unavailable", images.length); }
      if (!canGenerate(status, prompts.length - index)) return stopped("free_image_unavailable", images.length);
      if (prompt.includes(scope.token)) return stopped("credential_in_arguments", images.length);
      const pageKey = digestLocalTextInput(["image", scope.ownerId, input.operationId, index]);
      let data;
      try {
        data = await request(scope, "/api/studio-ai/images", {
          method: "POST", timeoutMs: 75_000, headers: { "Idempotency-Key": pageKey },
          // 서버 DTO는 무료 풀 전용이며 maxCredits를 받지 않는다. 결제 경로로 우회하지 않는다.
          body: { promptVersion: 1, prompt },
        });
      } catch (cause) {
        if (cause instanceof AccountRequestError && expectedRefusals.has(cause.code)
          && cause.httpStatus === expectedRefusals.get(cause.code)) return stopped(cause.code, images.length);
        return stopped("image_outcome_unknown", images.length, true);
      }
      const image = imageFromResponse(data, status.userDailyLimit);
      if (!image) return stopped("image_response_unverified", images.length, true);
      images.push(image);
      remaining = data.quota.userRemaining;
      if (remaining < prompts.length - images.length) return stopped("FREE_AI_IMAGE_DAILY_LIMIT", images.length);
    }
    assertCurrent(scope);
    let saved;
    try {
      saved = checked(await library.save({
        operationId: input.operationId, kind: input.kind, title: input.title, images, styleId: input.artStyleId,
      }));
    } catch { return stopped("illustration_save_failed", images.length); }
    return {
      ok: true, execution: { status: "completed", kind: "account_model", aiExecuted: true, provider, model,
        imagesGenerated: images.length }, billing: freePool, quota: { userRemaining: remaining },
      persistence: { status: "saved", scope: "device" }, [input.kind]: saved.item,
    };
  }

  async function create(kind, args) {
    if (!contracts) return failure("account_contract_unavailable");
    const fields = kind === "comic" ? ["title", "pages", "language"] : ["name", "appearance"];
    const required = [...fields, "artStyleId", "allowImageTransmission", "maxCredits"];
    if (!validMutation(args, required) || !required.every(key => Object.hasOwn(args, key)) || !Object.hasOwn(args, "operationId")
      || args.allowImageTransmission !== true || args.maxCredits !== 0) return failure("invalid_arguments");
    const style = contracts.styles.findStudioComicArtStyle(args.artStyleId);
    if (!style) return failure("invalid_arguments");
    const comic = kind === "comic";
    const title = comic ? args.title : args.name;
    const pages = comic ? args.pages : [args.appearance];
    const language = comic ? contracts.languages.STORY_TOOL_LANGUAGES.find(entry => entry.id === args.language) : null;
    if (!plainText(title, comic ? 160 : 40, true) || !contracts.limits.isStudioAiComicDirectorSessionTitle(title)
      || (comic && !language) || !Array.isArray(pages) || pages.length < 1 || pages.length > maxPages
      || !Array.from(pages).every(text => plainText(text, comic ? 1200 : 800))) return failure("invalid_arguments");
    const input = { kind, operationId: args.operationId, artStyleId: style.id, language: language?.id ?? null,
      title: title.trim(), pages: pages.map(text => text.trim()),
      allowImageTransmission: true, maxCredits: 0, dryRun: args.dryRun === true };
    // 사용자가 제공한 원고를 임의로 고쳐 전송하지 않는다. 민감정보는 요청 전에 수정을 요구한다.
    for (const value of [input.title, ...input.pages]) {
      const sanitized = sanitizeManuscript(value);
      if (!sanitized) return failure("redaction_contract_unavailable");
      if (sanitized !== value) return failure("sensitive_image_input");
    }
    const prompts = promptsFor(input, style, language);
    if (prompts.some(prompt => prompt.length > maxPrompt)) return failure("prompt_limit");
    const result = await mutate(input, "illustrate", scope => generate(scope, input, prompts));
    if (result.execution.status !== "prepared") return result;
    return { ...result, persistence: { status: "not_requested", scope: "device" }, imageCount: prompts.length };
  }

  return {
    createCharacter: (args = {}) => create("character", args),
    createComic: (args = {}) => create("comic", args),
    async listCharacters(args = {}) {
      return readAccount(async scope => {
        let canon;
        try { canon = require("@toonstudio/contracts/studio-character-canon"); }
        catch { throw new AccountRequestError("account_contract_unavailable"); }
        const library = libraryFor(scope);
        const [snapshot, local] = await Promise.all([
          request(scope, canon.CHARACTER_CANON_SERVER_PATH), library.list("character"),
        ]);
        const parsed = canon.CharacterCanonSnapshotSchema.safeParse(snapshot);
        if (!parsed.success) throw new AccountRequestError("account_response_invalid");
        if (parsed.data.ownerId !== scope.ownerId) throw new AccountRequestError("account_owner_mismatch");
        const characters = parsed.data.document.sheets.map(({ id, name, appearance, outfit, tags, referenceImage }) =>
          ({ id, name, appearance, outfit, tags, hasReference: Boolean(referenceImage) }));
        return { characters, revision: parsed.data.revision, portraits: checked(local).items };
      }, args, ["dryRun"]);
    },
    async getComic(args = {}) {
      const id = args?.comicId;
      if (typeof id !== "string" || !comicIdPattern.test(id)) return failure("invalid_arguments");
      return readAccount(async scope => ({ comic: checked(await libraryFor(scope).get("comic", id)).item }),
        args, ["comicId", "dryRun"]);
    },
    async listComics(args = {}) {
      const limit = args?.limit === undefined ? maxList : args.limit;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > maxList) return failure("invalid_arguments");
      return readAccount(async scope => ({ comics: checked(await libraryFor(scope).list("comic")).items.slice(0, limit) }),
        args, ["limit", "dryRun"]);
    },
  };
}
