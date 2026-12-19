/**
 * 데스크톱 출시 준비 검사를 저장소 파일 기준으로 실행한다.
 *
 * 검사 항목: 버전 일치, electron-builder 설치 프로그램 설정, 셸 소스,
 * 설치 아이콘, Steam 스토어 자료·캡슐·템플릿, 비밀값 누락 검사,
 * 업데이트 피드 생성기 구문 검사.
 * 실제 빌드·서명·공증·Steam 제출은 마지막에 수동 확인 목록으로 출력한다.
 *
 * 사용법: node scripts/verify-desktop-release.mjs
 * (루트 스크립트 pnpm run verify:desktop-release 로 실행한다.)
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, "..");

/** PNG IHDR에서 가로·세로 크기를 읽는다. */
export function pngSize(fullPath) {
  const buffer = readFileSync(fullPath);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(signature)) return null;
  if (buffer.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

export function verifyDesktopRelease(root = DEFAULT_ROOT) {
  const failures = [];
  const warnings = [];
  const manual = [];
  const desktopRoot = path.join(root, "apps", "desktop");
  const steamRoot = path.join(desktopRoot, "steam");

  function fail(message) {
    failures.push(message);
  }
  function check(condition, message) {
    if (!condition) fail(message);
  }
  function readText(relativePath, base = desktopRoot) {
    return readFileSync(path.join(base, relativePath), "utf8");
  }
  function requireFile(relativePath, base = desktopRoot) {
    const full = path.join(base, relativePath);
    check(existsSync(full), `파일이 없습니다: ${relativePath}`);
    return full;
  }
  function requireText(source, text, label) {
    check(source.includes(text), `${label} 누락: ${text}`);
  }
  function requirePngSize(relativePath, width, height, base = desktopRoot) {
    const full = requireFile(relativePath, base);
    if (!existsSync(full)) return;
    const size = pngSize(full);
    check(
      size !== null && size.width === width && size.height === height,
      `이미지 크기가 ${width}x${height}가 아닙니다: ${relativePath}` +
        (size ? ` (실제 ${size.width}x${size.height})` : " (PNG가 아닙니다)"),
    );
  }

  // --- 1. 버전 일치 (루트·모바일·데스크톱) ---
  const readJson = (relativePath) => {
    const full = path.join(root, relativePath);
    if (!existsSync(full)) {
      fail(`파일이 없습니다: ${relativePath}`);
      return null;
    }
    try {
      return JSON.parse(readFileSync(full, "utf8"));
    } catch {
      fail(`${relativePath} JSON 파싱 실패`);
      return null;
    }
  };
  const rootVersion = readJson("package.json")?.version;
  const mobileVersion = readJson(path.join("apps", "mobile", "package.json"))?.version;
  const desktopPackage = readJson(path.join("apps", "desktop", "package.json"));
  const desktopVersion = desktopPackage?.version;
  if (rootVersion && mobileVersion) {
    check(
      rootVersion === mobileVersion,
      `루트 버전(${rootVersion})과 모바일 버전(${mobileVersion})이 다릅니다`,
    );
  }
  if (rootVersion && desktopVersion) {
    check(
      rootVersion === desktopVersion,
      `루트 버전(${rootVersion})과 데스크톱 버전(${desktopVersion})이 다릅니다`,
    );
  }

  check(desktopPackage?.type === "module" && desktopPackage.main === "./dist/main.js",
    "데스크톱 패키지의 ESM 진입점은 ./dist/main.js여야 합니다");
  const desktopBuild = readJson(path.join("apps", "desktop", "tsconfig.build.json"));
  check(desktopBuild?.compilerOptions?.rootDir === "src" && desktopBuild.compilerOptions.outDir === "dist"
    && desktopBuild.compilerOptions.noEmit === false, "데스크톱 빌드는 src의 ESM 진입점과 CommonJS preload를 dist에 출력해야 합니다");

  // --- 2. electron-builder 설치 프로그램 설정 ---
  const builderConfigPath = requireFile("electron-builder.yml");
  if (existsSync(builderConfigPath)) {
    const builderConfig = readText("electron-builder.yml");
    requireText(builderConfig, "appId: cloud.toonstudio.desktop", "데스크톱 appId");
    requireText(builderConfig, "productName: 툰스튜디오", "데스크톱 productName");
    requireText(builderConfig, "target: nsis", "Windows NSIS 설치 프로그램");
    requireText(builderConfig, "target: portable", "Windows 휴대용 빌드");
    requireText(builderConfig, "target: dmg", "macOS DMG");
    requireText(builderConfig, "target: zip", "macOS 자동 업데이트용 zip");
    requireText(builderConfig, "icon: assets/icon.ico", "Windows 설치 아이콘");
    requireText(builderConfig, "icon: assets/icon.icns", "macOS 설치 아이콘");
    requireText(builderConfig, "provider: generic", "자동 업데이트 provider");
    requireText(
      builderConfig,
      "url: https://www.toonstudio.cloud/desktop/updates/",
      "자동 업데이트 피드 URL",
    );
    requireText(builderConfig, "- toonstudio", "딥링크 스킴(toonstudio://)");
    const packagedFiles = builderConfig.match(/^files:\r?\n((?:[ \t]+(?:[^\r\n]+)\r?\n)+)/mu)?.[1] ?? "";
    check(/^ {2}- dist\/\*\*\/\*$/mu.test(packagedFiles)
      && !/^\s*-\s*['"]?!dist\//mu.test(packagedFiles),
    "설치 패키지에 dist/main.js와 dist/preload.cjs가 함께 들어가야 합니다");
    check(
      !builderConfig.includes("CSC_KEY_PASSWORD="),
      "electron-builder.yml에 서명 비밀번호 값이 들어 있습니다",
    );
  }

  // --- 3. 셸 소스 ---
  const mainSourcePath = requireFile(path.join("src", "main.ts"));
  if (existsSync(mainSourcePath)) {
    const mainSource = readText(path.join("src", "main.ts"));
    requireText(
      mainSource,
      'setAsDefaultProtocolClient(DESKTOP_PROTOCOL)',
      "딥링크 프로토콜 등록",
    );
    requireText(mainSource, "autoUpdater", "자동 업데이트 연결");
    check(/^import\s*\{\s*fileURLToPath\s*\}\s*from\s*"node:url";$/mu.test(mainSource)
      && /^const preloadPath = fileURLToPath\(new URL\("\.\/preload\.cjs", import\.meta\.url\)\);$/mu.test(mainSource),
    "ESM 진입점은 현재 모듈 위치에서 CommonJS preload를 해석해야 합니다(./preload.cjs)");
    // BrowserWindow 밖에 같은 설정 문구가 있어도 실제 창의 권한 검사를 통과하지 못한다.
    const windows = [...mainSource.matchAll(/new BrowserWindow\(\{\r?\n([\s\S]*?)^ {2}\}\);/gmu)];
    check(windows.length === 1, "검사 대상 BrowserWindow 설정을 하나로 확인해야 합니다");
    const preferences = windows[0]?.[1].match(/^ {4}webPreferences: \{\r?\n([\s\S]*?)^ {4}\},/mu)?.[1] ?? "";
    const requiredPreferences = new Map([
      ["preload", "preloadPath"], ["contextIsolation", "true"], ["nodeIntegration", "false"], ["sandbox", "true"],
    ]);
    const options = new Map();
    for (const line of preferences.split(/\r?\n/u).map((value) => value.trim())) {
      if (!line || line.startsWith("//")) continue;
      const option = line.match(/^([a-zA-Z_$][\w$]*)\s*:\s*([^,]+),$/u);
      if (!option || options.has(option[1])) {
        fail("BrowserWindow webPreferences에서는 중복이나 직접 선언하지 않은 설정을 사용할 수 없습니다");
        continue;
      }
      options.set(option[1], option[2].trim());
    }
    for (const [key, value] of requiredPreferences) {
      check(options.get(key) === value, `BrowserWindow webPreferences에 ${key}: ${value} 설정이 필요합니다`);
    }
    requireText(mainSource, "detectSteamRuntime", "Steam 실행 감지");
  }
  const preloadPath = requireFile(path.join("src", "preload.cts"));
  if (existsSync(preloadPath)) {
    requireText(
      readText(path.join("src", "preload.cts")),
      "contextBridge.exposeInMainWorld",
      "preload contextBridge",
    );
  }
  requireFile(path.join("src", "config.ts"));
  requireFile(path.join("src", "update", "check-update.ts"));
  requireFile(path.join("src", "steam", "steamworks.ts"));
  requireFile(path.join("assets", "offline.html"));
  const configSourcePath = path.join(desktopRoot, "src", "config.ts");
  if (existsSync(configSourcePath)) {
    requireText(
      readText(path.join("src", "config.ts")),
      "https://www.toonstudio.cloud/desktop/updates/",
      "업데이트 피드 URL(설정)",
    );
  }

  // --- 4. 설치 아이콘 ---
  const icoPath = requireFile(path.join("assets", "icon.ico"));
  if (existsSync(icoPath)) {
    const header = readFileSync(icoPath).subarray(0, 4);
    check(
      header.equals(Buffer.from([0x00, 0x00, 0x01, 0x00])),
      "icon.ico가 ICO 형식이 아닙니다",
    );
  }
  const icnsPath = requireFile(path.join("assets", "icon.icns"));
  if (existsSync(icnsPath)) {
    const header = readFileSync(icnsPath).subarray(0, 4);
    check(
      header.toString("ascii") === "icns",
      "icon.icns가 icns 형식이 아닙니다",
    );
  }

  // --- 5. Steam 스토어 자료 ---
  const storePagePath = requireFile(
    path.join("steam", "steam-store-page.json"),
    desktopRoot,
  );
  let storePage = null;
  if (existsSync(storePagePath)) {
    try {
      storePage = JSON.parse(readFileSync(storePagePath, "utf8"));
    } catch {
      fail("steam-store-page.json JSON 파싱 실패");
    }
  }
  if (storePage) {
    check(storePage.appName?.trim(), "스토어 페이지 appName이 비어 있습니다");
    check(
      storePage.shortDescription?.ko?.trim(),
      "스토어 페이지 짧은 설명(한국어)이 비어 있습니다",
    );
    check(
      storePage.shortDescription?.en?.trim(),
      "스토어 페이지 짧은 설명(영어)이 비어 있습니다",
    );
    check(
      storePage.systemRequirements?.windows?.minimum?.os,
      "스토어 페이지 Windows 최소 사양이 비어 있습니다",
    );
    check(
      storePage.systemRequirements?.macos?.minimum?.os,
      "스토어 페이지 macOS 최소 사양이 비어 있습니다",
    );
    check(
      storePage.steamworks?.status === "not-integrated",
      "스토어 페이지 Steamworks 상태가 not-integrated가 아닙니다",
    );
    const capsules = storePage.capsules ?? [];
    check(capsules.length >= 8, `스토어 캡슐 목록이 8개 미만입니다: ${capsules.length}개`);
    for (const capsule of capsules) {
      if (!capsule.file || !capsule.width || !capsule.height) {
        fail(`스토어 캡슐 항목이 불완전합니다: ${JSON.stringify(capsule)}`);
        continue;
      }
      requirePngSize(
        path.join("assets", capsule.file),
        capsule.width,
        capsule.height,
        steamRoot,
      );
    }
  }
  for (const [template, placeholder] of [
    ["app-build.template.vdf", "__STEAM_APP_ID__"],
    ["depot-build.template.vdf", "__STEAM_DEPOT_ID__"],
  ]) {
    const templatePath = requireFile(path.join("steam", template), desktopRoot);
    if (existsSync(templatePath)) {
      const content = readText(path.join("steam", template), desktopRoot);
      requireText(content, placeholder, `${template} 자리 표시자`);
      check(
        !/"AppID"\s+"[0-9]+"/u.test(content) &&
          !/"DepotID"\s+"[0-9]+"/u.test(content),
        `${template}에 실제 숫자 App ID·Depot ID가 들어 있습니다`,
      );
    }
  }

  // --- 6. 비밀값 검사 ---
  const forbiddenNames = new Set([
    "steam_appid.txt",
    "keystore.properties",
    "google-services.json",
  ]);
  const forbiddenExtensions = new Set([".p12", ".pem", ".keystore"]);
  const visit = (directory) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "dist") visit(full);
      } else if (entry.isFile()) {
        if (forbiddenNames.has(entry.name)) {
          fail(`비밀 파일이 커밋돼 있습니다: ${path.relative(root, full)}`);
        }
        const extension = path.extname(entry.name).toLowerCase();
        if (forbiddenExtensions.has(extension)) {
          fail(`비밀 파일이 커밋돼 있습니다: ${path.relative(root, full)}`);
        }
      }
    }
  };
  visit(desktopRoot);
  const steamworksSourcePath = path.join(
    desktopRoot,
    "src",
    "steam",
    "steamworks.ts",
  );
  if (existsSync(steamworksSourcePath)) {
    const steamworksSource = readText(
      path.join("src", "steam", "steamworks.ts"),
    );
    check(
      !/from\s+["']greenworks["']/u.test(steamworksSource) &&
        !/require\(\s*["']greenworks["']\s*\)/u.test(steamworksSource),
      "Steamworks 미연동 상태인데 greenworks를 가져오고 있습니다",
    );
  }

  // --- 7. 업데이트 피드 생성기 구문 검사 ---
  const generatorPath = path.join(root, "scripts", "generate-desktop-update-manifest.mjs");
  if (!existsSync(generatorPath)) {
    fail("파일이 없습니다: scripts/generate-desktop-update-manifest.mjs");
  } else {
    const syntax = spawnSync(
      process.execPath,
      ["--check", generatorPath],
      { encoding: "utf8" },
    );
    check(
      syntax.status === 0,
      "업데이트 피드 생성기 구문 검사 실패",
    );
  }

  // --- 수동 확인 목록 (코드로 확인할 수 없어 실패로 세지 않는다) ---
  manual.push(
    "Windows 설치 프로그램 빌드: Windows에서 pnpm --filter @toonstudio/desktop run installer:win을 실행하세요.",
    "macOS 설치 프로그램 빌드: Mac에서 pnpm --filter @toonstudio/desktop run installer:mac을 실행하세요.",
    "Windows 코드 서명: CSC_LINK(인증서 파일 경로)·CSC_KEY_PASSWORD 환경 변수를 두고 빌드하세요.",
    "macOS 서명·공증: Developer ID Application 인증서를 키체인에 두고 빌드한 뒤, xcrun notarytool submit으로 DMG를 공증하고 stapler로 스테이플하세요.",
    "자동 업데이트 피드 게시: 설치 파일을 받아 scripts/generate-desktop-update-manifest.mjs로 latest.yml·latest-mac.yml을 만들고 apps/web/public/desktop/updates/에 넣어 웹을 배포하세요.",
    "Steam 스토어 스크린샷: 실행 중인 데스크톱 앱에서 1920x1080 이상 스크린샷을 5장 이상 캡처하세요.",
    "Steam 앱 생성: Steamworks에 앱을 만들고 App ID를 받아 VDF 템플릿의 자리 표시자를 채우세요. 가격은 사업자등록·요금제 확정 뒤에 정하세요.",
    "Steamworks SDK 연동: SDK를 받아 greenworks 동적 로딩으로 도전 과제·클라우드 저장을 연결하세요.",
    "실제 Steam 제출: 스토어 페이지 검토 요청과 심사는 사람이 직접 해야 합니다.",
  );

  return { failures, warnings, manual };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { failures, warnings, manual } = verifyDesktopRelease();
  for (const warning of warnings) console.log(`경고: ${warning}`);
  if (manual.length > 0) {
    console.log("\n수동 확인 목록:");
    for (const item of manual) console.log(`- ${item}`);
  }
  if (failures.length > 0) {
    console.error(`\n데스크톱 출시 준비 검사 실패 (${failures.length}건):`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log("\n데스크톱 출시 준비 검사를 통과했습니다.");
}
