import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { lstat, readdir, stat } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const DEFAULT_SCAN_TARGETS = Object.freeze([
  "apps/web/src/domains/creator/assets",
  "dist",
]);

// 파일 이름 변경으로 알려진 권리 제한 가중치가 배포 검사를 빠져나가지 않게 한다.
export const REVIEWED_MODEL_FINDINGS = Object.freeze([
  {
    model: "Tag2Pix",
    sha256: "ae01698835b99a009533ebbcf840d416a32bee0c0f4c9be060c21ab2084491cc",
    byteLength: 79_269_994,
    status: "noncommercial-and-redistribution-restricted",
    disposition: "block",
    source: "https://github.com/blandocs/Tag2Pix#license",
  },
  {
    model: "AnimeGANv2 Paprika",
    sha256: "7cb5bf08d7778a8f4e25f1e654fdc24d56dc9b6cbb9c1db42e4f9d0425e7fe62",
    byteLength: 8_702_673,
    status: "upstream-noncommercial-conflicts-with-port-license",
    disposition: "block",
    source: "https://github.com/TachibanaYoshino/AnimeGANv2#license",
  },
  {
    model: "AnimeGAN Face Paint v2",
    sha256: "54ce55c73dc974c24fa55cf1204577a6181c7e86d312a3a07f798bbbd99d4ee2",
    byteLength: 8_702_673,
    status: "mit-repository-checkpoint-training-provenance-review",
    disposition: "review",
    source: "https://github.com/bryandlee/animegan2-pytorch#additional-model-weights",
  },
  {
    // 배포하는 int32 입출력 파생본의 바이트다(원본 detector-v4-s_int8.onnx는 11,120,765 B, sha256 5fe9e4f5…).
    model: "Comic text and bubble detector v4-s (ogkalu)",
    sha256: "158294491891cf81588912764f05a57c697ec00343b2d2af69101f953790bbdd",
    byteLength: 11_121_004,
    status: "apache-repo-tag-undocumented-training-provenance-review",
    disposition: "review",
    source: "https://huggingface.co/ogkalu/comic-text-and-bubble-detector/tree/16e8a622f91fabc6b5b65c96d32d1183f8843546",
  },
  // 모션 웹툰 오디오 자막의 Whisper base q8은 카드가 apache-2.0이지만 학습 오디오 목록이 공개되지 않아
  // 학습 출처를 추가 검토한다. 변환본과 바이트까지 같은 인코더·병합 디코더 두 파일이다.
  {
    model: "Whisper base q8 encoder (onnx-community)",
    sha256: "5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46",
    byteLength: 23_201_314,
    status: "apache-model-card-training-provenance-review",
    disposition: "review",
    source: "https://huggingface.co/onnx-community/whisper-base/tree/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c",
  },
  {
    model: "Whisper base q8 merged decoder (onnx-community)",
    sha256: "fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b",
    byteLength: 53_693_315,
    status: "apache-model-card-training-provenance-review",
    disposition: "review",
    source: "https://huggingface.co/onnx-community/whisper-base/tree/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c",
  },
  // 자동 명암 AI 입체는 Apache-2.0인 Depth Anything V2 Small만 쓴다. 같은 계열의 Base·Large는 CC-BY-NC-4.0이라
  // 파일 이름만 바꿔 넣는 사고를 막는다(onnx-community 변환본 onnx/ 아래 서로 다른 14개 전부, 2026-12-01 LFS SHA-256 확인).
  // model_uint8은 model_quantized와 바이트가 같아 한 줄로 막힌다.
  ...[
    ["Base q4f16", "047ca33b13f66584b2549b9c4930c21ad3972e2ea00a2978c98a9a45befc1113", 72_484_282, "base", "dd4557d492cd7b563738ac8d9ccff9094620983c"],
    ["Base fp16", "822e6c12f36cd46753dcf229ce87199310533de2d533a527756b8ef30a76d158", 194_570_657, "base", "dd4557d492cd7b563738ac8d9ccff9094620983c"],
    ["Base quantized", "3a824ff306ee3e9d6771c2200c27ef41eb65c73e3f96382e75191b1cace70ddf", 102_391_398, "base", "dd4557d492cd7b563738ac8d9ccff9094620983c"],
    ["Large q4f16", "8d180bf55d92bdae8c1a15ea3f13ad18f4e7d2721037779f0ddd7b6dbe92fad8", 234_560_369, "large", "1fa1591c7b080e98da9655827c3a33a3972a4a83"],
    ["Large fp16", "8eefc7afb877b10d413c8e1024b012073c6e4f62735d39555b1083fee3aabf0a", 668_656_405, "large", "1fa1591c7b080e98da9655827c3a33a3972a4a83"],
    ["Large quantized", "c73f04fb98dada374f06016152a8e604b92d4b0061358f5fba1acc40909fa6f1", 347_424_978, "large", "1fa1591c7b080e98da9655827c3a33a3972a4a83"],
    ["Base fp32", "dab40f67d5ead5e0ed52acfae41a717a708b02bc57f6cb761c5de828f26a7289", 388_917_010, "base", "dd4557d492cd7b563738ac8d9ccff9094620983c"],
    ["Base bnb4", "fd3d0e9300328ed3de448df6c18cf20d9660de1c9148bb4aea75fc5a5d1f54d8", 96_961_670, "base", "dd4557d492cd7b563738ac8d9ccff9094620983c"],
    ["Base int8", "cf9353d329bc928d9c52401a9771938c14691d7b3081137e9a25aca559163c69", 102_391_398, "base", "dd4557d492cd7b563738ac8d9ccff9094620983c"],
    ["Base q4", "af9d3df88b2a0776a5c512bd98f4c1d94cc1328b6334745b196de38b0da2468d", 102_269_714, "base", "dd4557d492cd7b563738ac8d9ccff9094620983c"],
    ["Large fp32", "a93aa89b5e92e30e0afbe0f7c3ec692b35cfca791ae9004a190fb0ca2010e905", 1_336_922_232, "large", "1fa1591c7b080e98da9655827c3a33a3972a4a83"],
    ["Large bnb4", "d0ba86a9514a8d2791b12d6a54c04fd79cc9f5a90d4d4a3082d85b6c2c57e053", 298_847_213, "large", "1fa1591c7b080e98da9655827c3a33a3972a4a83"],
    ["Large int8", "69d98c2c39ade5a86dcbbcf2f18b69b8c0b72a141cd2058febe0c1349a83bb9d", 347_424_978, "large", "1fa1591c7b080e98da9655827c3a33a3972a4a83"],
    ["Large q4", "995173eacf031473a88682e0f5d5c3c984c64a270ca6e669228dc790b0448ce0", 317_720_789, "large", "1fa1591c7b080e98da9655827c3a33a3972a4a83"],
  ].map(([variant, sha256, byteLength, size, revision]) => ({
    model: `Depth Anything V2 ${variant}`,
    sha256,
    byteLength,
    status: "noncommercial-cc-by-nc-4.0",
    disposition: "block",
    source: `https://huggingface.co/onnx-community/depth-anything-v2-${size}/tree/${revision}`,
  })),
]);

async function digestFile(path) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

/** 알려진 원본 바이트의 해시만 검사한다. 압축·변환된 모델이나 전체 배포 권리의 판정은 아니다. */
export async function inspectRestrictedModels(directory, findings = REVIEWED_MODEL_FINDINGS) {
  const root = resolve(directory);
  if (findings.some((finding) => !Number.isSafeInteger(finding.byteLength) || finding.byteLength <= 0)) {
    throw new Error("모델 검사 목록에는 양의 정수 byteLength가 필요합니다.");
  }
  const byDigest = new Map(findings.map((finding) => [finding.sha256, finding]));
  if (byDigest.size !== findings.length) throw new Error("모델 검사 목록의 SHA-256은 중복될 수 없습니다.");
  const rootStat = await lstat(root);
  if (rootStat.isSymbolicLink()) throw new Error("검사 루트의 심볼릭 링크는 배포 검사 전에 해소하세요.");
  if (!rootStat.isDirectory()) throw new Error("모델 배포 검사 대상은 디렉터리여야 합니다.");
  const knownSizes = new Set(findings.map((finding) => finding.byteLength));
  const matches = [];
  let inspected = 0;
  let filesVisited = 0;
  let onnxFiles = 0;
  async function visit(path) {
    const entries = await readdir(path, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name, "en"));
    for (const entry of entries) {
      const child = resolve(path, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`심볼릭 링크는 배포 검사 전에 해소하세요: ${relative(root, child)}`);
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile()) {
        filesVisited += 1;
        const isOnnx = entry.name.toLowerCase().endsWith(".onnx");
        if (isOnnx) onnxFiles += 1;
        // 확장자를 바꾼 원본도 검사하되 큰 배포 전체를 불필요하게 해싱하지 않는다.
        if (!isOnnx && !knownSizes.has((await stat(child)).size)) continue;
        inspected += 1;
        const digest = await digestFile(child);
        const finding = byDigest.get(digest);
        if (finding) matches.push({ path: relative(root, child), ...finding });
      }
    }
  }
  await visit(root);
  const reviewMatches = matches.filter((match) => match.disposition === "review");
  const blockingMatches = matches.filter((match) => match.disposition === "block" || match.disposition !== "review");
  return { scope: "selected-known-model-byte-hashes", filesVisited, onnxFiles, inspected, matches, blockingMatches, reviewMatches };
}

async function inspectDefaultTargets() {
  const existingTargets = DEFAULT_SCAN_TARGETS.filter((target) => existsSync(resolve(repositoryRoot, target)));
  if (existingTargets.length === 0) {
    throw new Error(`기본 모델 검사 대상 디렉터리를 찾지 못했습니다 (${DEFAULT_SCAN_TARGETS.join(", ")}).`);
  }
  const results = [];
  for (const target of existingTargets) {
    const partial = await inspectRestrictedModels(resolve(repositoryRoot, target));
    results.push({
      ...partial,
      matches: partial.matches.map((match) => ({ ...match, path: `${target}/${match.path}` })),
      blockingMatches: partial.blockingMatches.map((match) => ({ ...match, path: `${target}/${match.path}` })),
      reviewMatches: partial.reviewMatches.map((match) => ({ ...match, path: `${target}/${match.path}` })),
    });
  }
  return {
    scope: "selected-known-model-byte-hashes",
    targets: existingTargets,
    filesVisited: results.reduce((sum, item) => sum + item.filesVisited, 0),
    onnxFiles: results.reduce((sum, item) => sum + item.onnxFiles, 0),
    inspected: results.reduce((sum, item) => sum + item.inspected, 0),
    matches: results.flatMap((item) => item.matches),
    blockingMatches: results.flatMap((item) => item.blockingMatches),
    reviewMatches: results.flatMap((item) => item.reviewMatches),
  };
}

export async function main(args = process.argv.slice(2)) {
  const json = args.includes("--json");
  const paths = args.filter((arg) => arg !== "--json");
  if (paths.length > 1 || paths.some((arg) => arg.startsWith("-"))) {
    throw new Error("사용법: node scripts/check-restricted-model-distribution.mjs [배포 디렉터리] [--json]");
  }
  const result = paths.length === 1
    ? await inspectRestrictedModels(resolve(repositoryRoot, paths[0]))
    : await inspectDefaultTargets();
  if (json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else {
    process.stdout.write(`ONNX ${result.onnxFiles}개 포함, 후보 파일 ${result.inspected}개 해시 검사 — 배포 차단 ${result.blockingMatches.length}개, 출처 검토 ${result.reviewMatches.length}개\n`);
    for (const match of result.matches) process.stdout.write(`${match.model}: ${match.path} — ${match.status}\n`);
    process.stdout.write("범위: 알려진 원본 바이트만 검사하며 압축·변환된 모델 또는 전체 상용 배포 권리를 보증하지 않습니다.\n");
  }
  return result.blockingMatches.length > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const code = await main();
    process.exit(code);
  } catch (error) {
    process.stderr.write(`모델 배포 검사 실패: ${error.message}. 경로와 파일 접근 권한을 확인하세요.\n`);
    process.exit(2);
  }
}
