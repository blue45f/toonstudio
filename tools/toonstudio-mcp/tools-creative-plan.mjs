import { lstatSync, readFileSync } from "node:fs";

// 웹에서 쓰는 JSON 리터럴 두 개만 읽는다. TS 모듈, 레시피 지시문, 사용자 코드는 실행하지 않는다.
const sourceRoot = new URL("../../apps/web/src/domains/creator/generative/creative-tools/", import.meta.url);
const workspaceRoutes = new Map([
  ["plugins-cli", "/studio/mcp"],
  ["video-reframe", "/studio/generate?view=media#creative-video-editor"],
  ["short-drama", "/studio/motion-webtoon#scenario-node-studio"],
  ["director-console", "/studio/generate?view=media&mode=render-to-2d"],
  ["motion-capture", "/studio/poser"],
]);
const categories = ["image", "video", "marketing", "camera", "workflow"];
const kinds = ["image", "video", "audio", "mask", "glb", "sample"];
const execution = Object.freeze({
  kind: "none", aiExecuted: false, browserOpened: false, transmitted: false, charged: false, persisted: false,
});
const failed = (code, details = {}) => ({ ok: false, execution: { ...execution, status: "failed" }, error: { code }, ...details });
const prepared = (details) => ({ ok: true, execution: { ...execution, status: "prepared" }, ...details });
const integer = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const choice = (...values) => ({ type: typeof values[0] === "string" ? "string" : "integer", enum: values });
const fields = (properties) => ({ type: "object", additionalProperties: false, properties });
const edges = ["left", "right", "top", "bottom"];
const margins = Object.fromEntries(edges.map((key) => [key, integer(0, 700)]));
const optionFields = {
  count: integer(1, 6), size: choice("square_hd", "portrait_16_9", "landscape_16_9", "auto_2K"),
  seed: integer(0, 2_147_483_647), durationSec: integer(2, 20), aspect: choice("16:9", "9:16", "1:1"),
  resolution: choice("480p", "720p", "1080p"), generateAudio: { type: "boolean" },
  upscaleFactor: integer(1, 4), layers: integer(1, 10), expand: { ...fields(margins), required: edges },
  frameRate: integer(1, 60), numFrames: integer(9, 481), videoStrength: { type: "number", minimum: 0, maximum: 1, multipleOf: 0.05 },
  width: integer(1, 8192), height: integer(1, 8192), fit: choice("contain", "cover"),
  yaw: integer(-180, 180), elevation: integer(-70, 70), zoom: integer(65, 180), light: integer(-125, 125),
  tone: choice("chalk", "terracotta", "slate"), pitch: integer(-90, 90), fov: integer(20, 130),
  fullWidth: { ...integer(2, 5792), multipleOf: 2 },
};
const localOptions = {
  resize: ["width", "height", "fit"],
  panorama: ["width", "height", "fullWidth", "yaw", "pitch", "fov"],
  clay: ["yaw", "elevation", "zoom", "tone", "light", "durationSec"],
  link: [],
};

function matches(value, schema) {
  if (schema.enum) return schema.enum.includes(value);
  if (schema.type === "boolean") return typeof value === "boolean";
  if (schema.type === "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value)
      || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) return false;
    return (schema.required ?? []).every((name) => Object.hasOwn(value, name))
      && Object.keys(value).every((name) => Object.hasOwn(schema.properties, name) && matches(value[name], schema.properties[name]));
  }
  if (schema.type === "integer" ? !Number.isSafeInteger(value) : !Number.isFinite(value)) return false;
  if (value < schema.minimum || value > schema.maximum) return false;
  return !schema.multipleOf || Math.abs(value / schema.multipleOf - Math.round(value / schema.multipleOf)) < 1e-9;
}

const singleImage = { image: [1, 1] };
// 마스크는 직접 그리거나 업로드할 수 있으므로 원본과 구분해서 센다.
const inputCounts = {
  "image-generate": {}, "image-edit": { image: [1, 10] }, "image-inpaint": { ...singleImage, mask: [1, 1] },
  "image-expand": singleImage, "image-remove-background": singleImage, "image-upscale": singleImage,
  "image-layers": singleImage, "visual-prompt": singleImage,
  "video-reference": { image: [0, 9], video: [0, 3], audio: [0, 3] }, "video-frames": { image: [2, 2] },
  "video-extend": { video: [1, 1] }, "video-inpaint": { video: [1, 1], mask: [1, 1] },
  avatar: { ...singleImage, audio: [1, 1] }, "video-lipsync": { video: [1, 1], audio: [1, 1] },
  resize: singleImage, panorama: { image: [1, 6] }, clay: { glb: [0, 1], sample: [0, 1] }, link: {},
};
const guidance = {
  "image-edit": "첫 이미지는 원본이며 입력과 결과의 합계는 15장 이하여야 해요.",
  "image-inpaint": "원본 한 장을 넣고 같은 크기의 마스크를 그려 주세요.",
  "image-expand": "상하좌우 중 한 곳 이상에 여백을 지정하고 지시는 500자 이내로 작성해 주세요.",
  "video-reference": "이미지나 영상이 하나 이상 필요해요. 전체 12개 이내로 영상 합계는 2~15초, 음성 합계는 15초 이하로 맞춰 주세요.",
  "video-frames": "시작·끝 프레임 방식을 고른 뒤 이미지 두 장을 순서대로 넣어 주세요.",
  "video-inpaint": "20초 이하 원본과 같은 크기의 영상 마스크를 만들거나 추가하세요. 길이 차이는 0.05초까지 허용해요.",
  panorama: "2:1 전방위 사진 한 장이나 같은 크기의 정사각형 여섯 면을 선택해 주세요.",
  clay: "예제를 열거나 외부 참조가 없는 정적 GLB 한 개를 넣어 주세요. 최대 32 MiB이며 회전 영상은 3·5·8초예요.",
  link: "연결된 작업실에서 입력 자료와 실행 조건을 확인해 주세요.",
};

function readLiteral(name, pattern) {
  const file = new URL(name, sourceRoot);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 256 * 1024) throw new Error("제작 도구 원본을 확인해 주세요.");
  const match = pattern.exec(readFileSync(file, "utf8"));
  if (!match) throw new Error("제작 도구 데이터가 없어요.");
  return JSON.parse(match[1].replace(/,\s*([}\]])$/u, "$1"));
}

function loadCatalog() {
  try {
    const tools = readLiteral("creative-tool-catalog.ts", /^export const CREATIVE_TOOLS:[^=\n]+=\s*(\[[\s\S]*?^\]);\s*$/mu);
    const allowed = readLiteral("creative-provider-request.ts", /^const ALLOWED_OPTIONS:[^=\n]+=\s*(\{[\s\S]*?^\});\s*$/mu);
    const ids = new Set();
    for (const [operation, names] of Object.entries(allowed)) {
      if (!Object.hasOwn(inputCounts, operation) || Object.hasOwn(localOptions, operation) || !Array.isArray(names)
        || names.some((name) => typeof name !== "string" || !Object.hasOwn(optionFields, name))) throw new Error("지원 옵션 형식 오류");
    }
    if (!Array.isArray(tools) || !tools.length || !Object.hasOwn(allowed, "video-frames")) throw new Error("제작 도구 목록 오류");
    const entries = tools.map(({ id, category, title, description, action }) => {
      const { kind } = action;
      if (typeof id !== "string" || !/^[a-z][a-z0-9-]{0,63}$/u.test(id) || ids.has(id) || !categories.includes(category)
        || ![title.ko, description.ko].every((text) => typeof text === "string" && text.length > 0 && text.length <= 250 && !text.includes("://"))
        || typeof kind !== "string" || (kind !== "provider" && !Object.hasOwn(localOptions, kind))
        || (kind === "provider" && (typeof action.operation !== "string" || !Object.hasOwn(allowed, action.operation)))
        || (kind === "link" && (!workspaceRoutes.has(id) || workspaceRoutes.get(id) !== action.href))) throw new Error("제작 도구 항목 오류");
      ids.add(id);
      return {
        id, category, title: title.ko, description: description.ko,
        kind: kind === "link" ? "workspace" : kind === "provider" ? "byok" : "local",
        operation: kind === "provider" ? action.operation : kind,
        path: kind === "link" ? action.href : "/studio/generate?view=tools&tool=" + id,
      };
    });
    return { entries, allowed: { ...allowed, ...localOptions } };
  } catch (cause) {
    return { error: cause?.code === "ENOENT" ? "creative_catalog_unavailable" : "creative_catalog_invalid" };
  }
}

function requirements(tool, operation, names) {
  const counts = { ...inputCounts[operation] };
  let note = guidance[operation];
  if (tool.id === "product-swap") {
    counts.image = [2, 10];
    note = "첫 이미지는 원본 장면, 두 번째는 교체할 상품이에요. 입력과 결과는 합쳐서 15장까지예요.";
  }
  if (tool.id === "video-recreate") counts.video = [1, 3];
  if (tool.id === "product-ad") counts.image = [1, 9];
  const inputs = Object.fromEntries(Object.entries(counts).map(([name, [min, max]]) => [name, integer(min, max)]));
  if (operation === "panorama") inputs.image = choice(1, 6);
  // 선택한 작업이 실제로 받는 옵션만 제시하고 범위를 좁힌다.
  const overrides = {
    "image-inpaint": { count: integer(1, 4) },
    "image-expand": { count: integer(1, 4) },
    "video-reference": { durationSec: integer(4, 15), resolution: choice("480p", "720p") },
    "video-frames": { durationSec: choice(4, 6, 8), resolution: choice("720p", "1080p"), aspect: choice("16:9", "9:16") },
    clay: { durationSec: choice(3, 5, 8) },
  };
  const options = Object.fromEntries(names.map((name) => [name, overrides[operation]?.[name] ?? optionFields[name]]));
  const prompt = ["image-generate", "image-edit", "image-inpaint", "video-reference", "video-frames", "video-inpaint"].includes(operation)
    ? "required" : ["image-expand", "image-upscale", "image-layers", "video-extend", "avatar"].includes(operation) ? "optional" : "none";
  return { inputs, options, prompt, ...(note ? { note } : {}) };
}

function checkPlan(operation, requested, options, rules) {
  if (!matches(options, fields(rules.options))
    || (options.expand && !Object.values(options.expand).some(Boolean))
    || (options.width && options.height && options.width * options.height > 16_777_216)) return "invalid_options";
  if (!requested) return null;
  if (!matches(requested, fields(rules.inputs))) return "invalid_inputs";
  const { image = 0, video = 0, audio = 0, sample = 0, glb = 0 } = requested;
  if (Object.entries(rules.inputs).some(([name, rule]) => !matches(requested[name] ?? 0, rule))
    || (operation === "clay" && glb + sample !== 1)
    || (operation === "video-reference" && (image + video === 0 || image + video + audio > 12))) return "invalid_inputs";
  if (operation === "image-edit" && image + (options.count ?? 1) > 15) return "too_many_images";
  return null;
}

/** 키·경로·원본·프롬프트를 받지 않는 읽기 전용 계획 도구다. 브라우저 실행이나 비용 확인은 별개다. */
export function createCreativePlanMcpTools() {
  const catalog = loadCatalog();
  const schema = fields({
    toolId: { type: "string", ...(catalog.entries ? { enum: catalog.entries.map(({ id }) => id) } : {}) },
    category: choice(...categories),
    mode: { ...choice("reference", "frames"), description: "video-create에서 참조 또는 시작·끝 프레임 방식을 선택해요." },
    inputs: { ...fields(Object.fromEntries(kinds.map((kind) => [kind, integer(0, 12)]))),
      description: "종류별 입력 개수예요. 이미지·영상 마스크는 원본과 별도로 mask에 세세요. 생략하면 필요한 입력만 안내해요." },
    options: { ...fields(optionFields), description: "브라우저에 직접 적용할 옵션 후보를 점검해요." },
  });
  return [{
    name: "studio.creative.plan",
    description: "웹 제작 도구 목록을 조회하거나 도구별 입력 종류·개수와 옵션을 검사하고 브라우저 진입 경로를 안내합니다. 파일 전송, 결제, AI 실행은 하지 않습니다.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: schema,
    handler: (args = {}) => {
      if (catalog.error) return failed(catalog.error);
      if (!matches(args, schema)) return failed("invalid_arguments");
      if (!args.toolId) {
        if (args.inputs || args.options || args.mode) return failed("tool_required");
        const tools = catalog.entries.filter((tool) => !args.category || tool.category === args.category);
        return prepared({ totalTools: catalog.entries.length, totalMatching: tools.length, tools });
      }
      const tool = catalog.entries.find(({ id }) => id === args.toolId);
      if (args.category && args.category !== tool.category) return failed("invalid_category");
      if (args.mode && tool.id !== "video-create") return failed("unsupported_mode");
      const operation = args.mode === "frames" ? "video-frames" : tool.operation;
      const nextInputs = requirements(tool, operation, catalog.allowed[operation]);
      const browser = {
        ...tool, operation, path: args.mode === "frames" ? tool.path + "&creativeMode=frames" : tool.path,
        ...(tool.id === "video-create" ? { mode: args.mode ?? "reference" } : {}),
        ...(tool.kind === "byok"
          ? { provider: "fal", externalTransmission: "on_submit", billing: "possible",
            nextStep: "웹에서 자료와 옵션을 넣고 개인 Fal 연결과 전송 내용, 예상 비용을 직접 확인한 후 실행하세요." }
          : tool.kind === "local"
            ? { externalTransmission: "none", billing: "none", nextStep: "브라우저에서 자료를 선택하고 기기에서 결과를 만드세요." }
            : { externalTransmission: "check_workspace", billing: "check_workspace", nextStep: guidance.link }),
      };
      const error = checkPlan(operation, args.inputs, args.options ?? {}, nextInputs);
      if (error) return failed(error, { browser, nextInputs });
      return prepared({ browser, nextInputs, inputsChecked: args.inputs !== undefined, optionsChecked: args.options !== undefined });
    },
  }];
}
