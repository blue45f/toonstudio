/**
 * 앱 마켓 출시 준비 검사를 저장소 파일 기준으로 실행한다.
 *
 * 검사 항목: PWA 매니페스트·아이콘·스플래시, 딥링크 선언, 출시 서명 설정,
 * 버전 일치, 릴리스 노트, 개인정보·약관 연결, 앱 식별자.
 * 스토어 콘솔에서만 할 수 있는 일(서명 팀, Associated Domains, 서버 연동
 * 파일, 네이티브 푸시, 등록 정보)은 마지막에 수동 확인 목록으로 출력한다.
 *
 * 사용법: pnpm --filter @toonstudio/mobile run verify:store-release
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const mobileRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const repoRoot = path.resolve(mobileRoot, "..", "..");
const webRoot = path.join(repoRoot, "apps", "web");

const failures = [];
const warnings = [];
const manual = [];

function fail(message) {
  failures.push(message);
}

function check(condition, message) {
  if (!condition) fail(message);
}

function readText(relativePath, base = mobileRoot) {
  return readFileSync(path.join(base, relativePath), "utf8");
}

function requireFile(relativePath, base = mobileRoot) {
  const full = path.join(base, relativePath);
  check(existsSync(full), `파일이 없습니다: ${relativePath}`);
  return full;
}

function requireText(source, text, label) {
  check(source.includes(text), `${label} 누락: ${text}`);
}

/** PNG IHDR에서 가로·세로 크기를 읽는다. */
function pngSize(fullPath) {
  const buffer = readFileSync(fullPath);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(signature)) return null;
  if (buffer.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function requirePngSize(relativePath, width, height, base = mobileRoot) {
  const full = requireFile(relativePath, base);
  if (!existsSync(full)) return;
  const size = pngSize(full);
  check(
    size !== null && size.width === width && size.height === height,
    `이미지 크기가 ${width}x${height}가 아닙니다: ${relativePath}` +
      (size ? ` (실제 ${size.width}x${size.height})` : " (PNG가 아닙니다)"),
  );
}

// --- 1. PWA 매니페스트 ---
const manifestPath = requireFile(
  path.join("public", "manifest.webmanifest"),
  webRoot,
);
let manifest = null;
if (existsSync(manifestPath)) {
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch {
    fail("manifest.webmanifest JSON 파싱 실패");
  }
}
if (manifest) {
  check(manifest.name?.trim(), "매니페스트 name이 비어 있습니다");
  check(manifest.short_name?.trim(), "매니페스트 short_name이 비어 있습니다");
  check(manifest.start_url?.trim(), "매니페스트 start_url이 비어 있습니다");
  check(
    manifest.display === "standalone",
    `매니페스트 display가 standalone이 아닙니다: ${manifest.display}`,
  );
  check(manifest.theme_color?.trim(), "매니페스트 theme_color가 비어 있습니다");
  check(
    manifest.background_color?.trim(),
    "매니페스트 background_color가 비어 있습니다",
  );
  const iconSizes = (manifest.icons ?? []).map((icon) => icon.sizes);
  check(iconSizes.includes("192x192"), "매니페스트 아이콘 192x192 누락");
  check(iconSizes.includes("512x512"), "매니페스트 아이콘 512x512 누락");
  check(
    (manifest.icons ?? []).some((icon) => icon.purpose === "maskable"),
    "매니페스트 maskable 아이콘 누락",
  );
  const forms = (manifest.screenshots ?? []).map((shot) => shot.form_factor);
  check(forms.includes("wide"), "매니페스트 스크린샷 wide 누락");
  check(forms.includes("narrow"), "매니페스트 스크린샷 narrow 누락");
}

// --- 2. 공개 아이콘·스크린샷 파일 ---
for (const file of [
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-192.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png",
  "screenshot-wide.png",
  "screenshot-narrow.png",
]) {
  requireFile(path.join("public", file), webRoot);
}
requirePngSize(path.join("public", "icon-192.png"), 192, 192, webRoot);
requirePngSize(path.join("public", "icon-512.png"), 512, 512, webRoot);

// --- 3. 아이콘·스플래시 원본 ---
requirePngSize(path.join("resources", "icon.png"), 1024, 1024);
requirePngSize(path.join("resources", "splash.png"), 2732, 2732);
requirePngSize(path.join("resources", "splash-dark.png"), 2732, 2732);

// --- 4. 딥링크 선언 ---
const androidManifest = readText(
  path.join("android", "app", "src", "main", "AndroidManifest.xml"),
);
requireText(
  androidManifest,
  'android:autoVerify="true"',
  "Android App Links autoVerify",
);
requireText(
  androidManifest,
  'android:host="toonstudio.cloud"',
  "Android App Links 호스트",
);
requireText(
  androidManifest,
  '<data android:scheme="toonstudio" />',
  "Android 커스텀 스킴(toonstudio://)",
);
const infoPlist = readText(path.join("ios", "App", "App", "Info.plist"));
requireText(infoPlist, "<key>CFBundleURLTypes</key>", "iOS CFBundleURLTypes");
requireText(infoPlist, "<string>toonstudio</string>", "iOS 커스텀 스킴");

// --- 5. 출시 서명 설정 ---
const buildGradle = readText(path.join("android", "app", "build.gradle"));
requireText(buildGradle, "signingConfigs", "Android signingConfigs");
requireText(
  buildGradle,
  "keystore.properties",
  "Android keystore.properties 연동",
);
requireText(buildGradle, "signingConfig signingConfigs.release", "출시 서명 연결");
requireFile(path.join("android", "app", "keystore.properties.example"));
const androidGitignore = readText(path.join("android", ".gitignore"));
for (const pattern of ["*.keystore", "keystore.properties", "google-services.json"]) {
  const ignored = androidGitignore
    .split("\n")
    .some((line) => line.trim() === pattern);
  check(ignored, `.gitignore에 ${pattern} 무시 규칙이 없습니다`);
}

// --- 6. 버전 일치 ---
const mobilePackage = JSON.parse(readText("package.json"));
const packageVersion = mobilePackage.version;
const versionNameMatch = buildGradle.match(/versionName\s+"([^"]+)"/);
const versionCodeMatch = buildGradle.match(/versionCode\s+(\d+)/);
const androidVersionName = versionNameMatch?.[1];
const androidVersionCode = versionCodeMatch
  ? Number.parseInt(versionCodeMatch[1], 10)
  : null;
check(androidVersionName, "Android versionName을 읽을 수 없습니다");
check(androidVersionCode !== null, "Android versionCode를 읽을 수 없습니다");
const pbxproj = readText(
  path.join("ios", "App", "App.xcodeproj", "project.pbxproj"),
);
const marketingVersions = [...pbxproj.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map(
  (match) => match[1],
);
const buildNumbers = [...pbxproj.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map(
  (match) => Number.parseInt(match[1], 10),
);
check(
  marketingVersions.length > 0 &&
    marketingVersions.every((value) => value === packageVersion),
  `iOS MARKETING_VERSION이 package.json(${packageVersion})과 다릅니다: ${marketingVersions.join(", ")}`,
);
check(
  androidVersionName === packageVersion,
  `Android versionName(${androidVersionName})이 package.json(${packageVersion})과 다릅니다`,
);
check(
  buildNumbers.length > 0 &&
    buildNumbers.every((value) => value === androidVersionCode),
  `iOS 빌드 번호(${buildNumbers.join(", ")})와 Android versionCode(${androidVersionCode})가 다릅니다`,
);

// --- 7. 릴리스 노트 ---
const releaseNotesPath = requireFile("release-notes.json");
let releaseNotes = null;
if (existsSync(releaseNotesPath)) {
  try {
    releaseNotes = JSON.parse(readFileSync(releaseNotesPath, "utf8"));
  } catch {
    fail("release-notes.json JSON 파싱 실패");
  }
}
if (releaseNotes) {
  const current = (releaseNotes.releases ?? []).find(
    (entry) => entry.version === packageVersion,
  );
  check(current, `release-notes.json에 ${packageVersion} 항목이 없습니다`);
  if (current) {
    check(
      (current.notes?.ko ?? []).length > 0,
      `${packageVersion} 릴리스 노트(한국어)가 비어 있습니다`,
    );
    if ((current.notes?.en ?? []).length === 0) {
      warnings.push(`${packageVersion} 릴리스 노트(영어)가 비어 있습니다`);
    }
    check(
      current.versionCode === androidVersionCode,
      `릴리스 노트 versionCode(${current.versionCode})와 Android versionCode(${androidVersionCode})가 다릅니다`,
    );
  }
}

// --- 8. 개인정보·약관 연결 ---
const legalRoutes = readText(
  path.join("src", "app", "routes", "groups", "legal.routes.tsx"),
  webRoot,
);
requireText(legalRoutes, 'path: "/privacy"', "개인정보처리방침 경로 /privacy");
requireText(legalRoutes, 'path: "/terms"', "이용약관 경로 /terms");

// --- 9. 앱 식별자 ---
const capacitorConfig = readText("capacitor.config.ts");
requireText(
  capacitorConfig,
  'appId: "cloud.toonstudio.app"',
  "Capacitor appId",
);
requireText(capacitorConfig, 'appName: "툰스튜디오"', "Capacitor appName");
requireFile(
  path.join(
    "src",
    "domains",
    "creator",
    "production-hub",
    "production-push-client.ts",
  ),
  webRoot,
);

// --- 수동 확인 목록 (코드로 확인할 수 없어 실패로 세지 않는다) ---
manual.push(
  "iOS 서명 팀: Xcode Signing & Capabilities에서 Apple Developer 팀을 고르세요.",
  "iOS Associated Domains: Xcode에서 applinks:toonstudio.cloud를 켜고, 서버에 .well-known/apple-app-site-association을 게시하세요.",
  "Android App Links 서버 파일: 서버에 .well-known/assetlinks.json을 게시하세요. (출시 키스토어 SHA-256 지문이 필요합니다.)",
  "네이티브 푸시: Firebase에 앱을 등록해 google-services.json을 두고 푸시 플러그인을 추가하세요. (웹 푸시는 연결돼 있습니다.)",
  "APNs: Apple Developer 계정에서 푸시 알림 capability와 APNs 키를 설정하세요.",
  "연령 등급: Play Console 콘텐츠 등급 설문과 App Store Connect 연령 등급을 등록하세요.",
  "스토어 등록 정보: 소개글·카테고리·스크린샷·개인정보처리방침 URL을 두 스토어 콘솔에서 채우세요.",
  "실제 스토어 제출: 개발자 계정 등록과 심사 제출은 사람이 직접 해야 합니다.",
);

for (const warning of warnings) console.log(`경고: ${warning}`);
if (manual.length > 0) {
  console.log("\n수동 확인 목록:");
  for (const item of manual) console.log(`- ${item}`);
}
if (failures.length > 0) {
  console.error(`\n앱 마켓 출시 준비 검사 실패 (${failures.length}건):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log("\n앱 마켓 출시 준비 검사를 통과했습니다.");
