/**
 * `toonstudio init` — 로컬 ToonStudio 웹툰·일러스트 프로젝트 폴더 스캐폴딩.
 */

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

export const PROJECT_TEMPLATES = Object.freeze({
  "webtoon-vertical": Object.freeze({
    id: "webtoon-vertical",
    labelKo: "세로 스크롤 웹툰",
    widthPx: 800,
    heightPx: 8000,
    dpi: 72,
    initialCuts: 12,
    recommendedPlatforms: ["naver", "kakao", "global", "ridi"],
  }),
  cuttoon: Object.freeze({
    id: "cuttoon",
    labelKo: "4컷 카드툰",
    widthPx: 1080,
    heightPx: 1080,
    dpi: 72,
    initialCuts: 4,
    recommendedPlatforms: ["naver", "kakao"],
  }),
  illustration: Object.freeze({
    id: "illustration",
    labelKo: "고해상도 일러스트",
    widthPx: 2400,
    heightPx: 3200,
    dpi: 300,
    initialCuts: 1,
    recommendedPlatforms: ["ridi"],
  }),
});

export const INIT_HELP = `사용법:
  toonstudio init [디렉터리] [--title "작품 제목"] [--template webtoon-vertical|cuttoon|illustration] [--force] [--json]

설명:
  웹·데스크톱 ToonStudio(OPFS/ZIP)와 바로 호환되는 로컬 프로젝트 구조를 생성합니다.

옵션:
  --title <제목>       프로젝트 제목 (기본값: 폴더 이름)
  --template <종류>    webtoon-vertical (기본값) | cuttoon | illustration
  --force              기존 toonstudio.project.json이 있어도 덮어쓰기
  --json               기계 판독용 JSON 출력
  -h, --help           이 도움말 표시
`;

/**
 * 로컬 ToonStudio 프로젝트 폴더를 생성한다.
 * @param {{ targetDir?: string; cwd?: string; title?: string; template?: string; force?: boolean }} options
 */
export function initProject(options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const targetDir = resolve(cwd, options.targetDir ?? ".");
  const templateId = options.template ?? "webtoon-vertical";
  const template = PROJECT_TEMPLATES[templateId];

  if (!template) {
    return {
      ok: false,
      exitCode: 2,
      error: `지원하지 않는 템플릿입니다: ${templateId} (허용: ${Object.keys(PROJECT_TEMPLATES).join(", ")})`,
    };
  }

  const projectManifestPath = join(targetDir, "toonstudio.project.json");
  if (existsSync(projectManifestPath) && !options.force) {
    return {
      ok: false,
      exitCode: 1,
      error: `이미 프로젝트가 존재합니다: ${projectManifestPath} (덮어쓰려면 --force 옵션을 사용하세요.)`,
    };
  }

  const folderName = basename(targetDir);
  const title = (options.title ?? "").trim() || folderName || "새 웹툰 프로젝트";
  const createdAt = new Date().toISOString();
  const projectId = randomUUID();

  const episodesDir = join(targetDir, "episodes", "ep01");
  const assets3dDir = join(targetDir, "assets", "3d");
  mkdirSync(episodesDir, { recursive: true });
  mkdirSync(assets3dDir, { recursive: true });

  const projectManifest = {
    schema: "toonstudio.project/1",
    projectId,
    title,
    template: template.id,
    createdAt,
    canvas: {
      widthPx: template.widthPx,
      heightPx: template.heightPx,
      dpi: template.dpi,
      colorSpace: "sRGB",
    },
    sync: {
      webStudioUrl: "https://www.toonstudio.cloud/studio",
      opfsCompatible: true,
      archiveFormat: "zip",
    },
    episodes: [
      {
        id: "ep01",
        title: "1화",
        path: "episodes/ep01/episode.json",
      },
    ],
    rightsBomPath: "rights-bom.json",
  };

  const episodeManifest = {
    schema: "toonstudio.episode/1",
    episodeId: "ep01",
    title: `${title} - 1화`,
    template: template.id,
    canvas: {
      widthPx: template.widthPx,
      heightPx: template.heightPx,
      dpi: template.dpi,
    },
    plannedCuts: template.initialCuts,
    recommendedPlatforms: template.recommendedPlatforms,
    cuts: [],
    images: [],
  };

  const rightsBom = {
    schema: "toonstudio.rights-bom/1",
    projectId,
    projectTitle: title,
    updatedAt: createdAt,
    commercialPublicationTarget: true,
    assets: [
      {
        id: "starter-original-manuscript",
        label: "창작자 오리지널 원고 레이어",
        category: "manuscript",
        license: "own-original",
        commercialAllowed: true,
        source: "local-author",
        notes: "작가 본인 창작 원고",
      },
    ],
  };

  const assets3dReadme = [
    "# 3D 배경·소품 에셋 폴더 (`assets/3d/`)",
    "",
    "- 지원 권장 형식: `.glb`, `.vrm`, `.obj`",
    "- 표준 단위: `1.0 = 1m` (미터법), 바닥 접지 기준 `Y = 0` (glTF) / `Z = 0` (Blender)",
    "- 외부 소재를 넣을 때는 반드시 루트 `rights-bom.json`에 출처와 라이선스를 함께 기록하세요.",
    "",
  ].join("\n");

  const projectReadme = [
    `# ${title}`,
    "",
    `ToonStudio 로컬 창작 프로젝트입니다. (템플릿: **${template.labelKo}**, ${template.widthPx}×${template.heightPx}px · ${template.dpi} DPI)`,
    "",
    "## 폴더 구성",
    "",
    "- `toonstudio.project.json`: 작품 메타데이터 및 웹/데스크톱 스튜디오(OPFS/ZIP) 연동 설정",
    "- `episodes/ep01/episode.json`: 1화 컷 구성·원고 이미지 목록",
    "- `assets/3d/`: 3D 배경(GLB)·캐릭터(VRM) 저장소",
    "- `rights-bom.json`: 상업 연재 출고 전 권리·라이선스 검증 원장",
    "",
    "## 다음 단계",
    "",
    "```bash",
    "# 1. 상업 출고 권리 원장 점검",
    "toonstudio rights-check .",
    "",
    "# 2. 네이버 웹툰 규격 분할 계획(드라이런)",
    "toonstudio slice episodes/ep01 --platform naver --dry-run",
    "",
    "# 3. 로컬 작업 환경 종합 진단",
    "toonstudio doctor --offline",
    "```",
    "",
  ].join("\n");

  const filesToWrite = [
    [projectManifestPath, `${JSON.stringify(projectManifest, null, 2)}\n`],
    [join(episodesDir, "episode.json"), `${JSON.stringify(episodeManifest, null, 2)}\n`],
    [join(assets3dDir, "README.md"), assets3dReadme],
    [join(targetDir, "rights-bom.json"), `${JSON.stringify(rightsBom, null, 2)}\n`],
    [join(targetDir, "README.md"), projectReadme],
  ];

  const createdFiles = [];
  for (const [filePath, content] of filesToWrite) {
    writeFileSync(filePath, content, "utf8");
    createdFiles.push(relative(targetDir, filePath).replaceAll("\\", "/"));
  }

  return {
    ok: true,
    exitCode: 0,
    projectId,
    projectDir: targetDir,
    title,
    template: template.id,
    canvas: projectManifest.canvas,
    createdFiles,
    nextSteps: [
      "toonstudio rights-check .",
      "toonstudio slice episodes/ep01 --platform naver --dry-run",
      "toonstudio doctor --offline",
    ],
  };
}

/**
 * `toonstudio init` CLI 핸들러.
 * @param {string[]} argv
 * @param {{ cwd?: string; stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export function runInitCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        title: { type: "string" },
        template: { type: "string", default: "webtoon-vertical" },
        force: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${INIT_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(INIT_HELP);
    return 0;
  }

  const result = initProject({
    cwd: io.cwd,
    targetDir: parsed.positionals[0] ?? ".",
    title: parsed.values.title,
    template: parsed.values.template,
    force: parsed.values.force,
  });

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    return result.exitCode;
  }

  if (!result.ok) {
    io.stderr(`오류: ${result.error}\n`);
    return result.exitCode;
  }

  const lines = [
    `ToonStudio 프로젝트를 생성했습니다: ${result.projectDir}`,
    `  제목: ${result.title}`,
    `  템플릿: ${result.template} (${result.canvas.widthPx}×${result.canvas.heightPx}px, ${result.canvas.dpi} DPI)`,
    "",
    "생성된 파일:",
    ...result.createdFiles.map((file) => `  - ${file}`),
    "",
    "다음 단계:",
    ...result.nextSteps.map((step) => `  $ ${step}`),
  ];
  io.stdout(`${lines.join("\n")}\n`);
  return 0;
}
