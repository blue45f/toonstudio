import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const nativeAssets = {
  ios: "ios/App/App",
  android: "android/app/src/main/assets",
};

const target = nativeAssets[process.env.CAPACITOR_PLATFORM_NAME];
if (target) {
  const expected = JSON.parse(process.env.CAPACITOR_CONFIG).server;
  const packaged = JSON.parse(await readFile(join(target, "capacitor.config.json"), "utf8")).server;

  if (JSON.stringify(packaged) !== JSON.stringify(expected) || !packaged?.url) {
    throw new Error("네이티브 번들의 연결 설정이 현재 Capacitor 설정과 일치하지 않습니다.");
  }

  await Promise.all([
    packagePage("index.html", "launch.js", packaged.url),
    packagePage("offline.html", "offline.js", packaged.url),
  ]);
}

async function packagePage(page, pageScript, url) {
  const [html, style, sharedScript, action, icon] = await Promise.all([
    readFile(join("shell", page), "utf8"),
    readFile(join("shell", "mobile.css"), "utf8"),
    readFile(join("shell", "server.js"), "utf8"),
    readFile(join("shell", pageScript), "utf8"),
    readFile(join("shell", "icon-192.png"), "base64"),
  ]);

  // Android의 로컬 오류 페이지에서 네트워크 없이 모든 리소스를 사용한다.
  const connection = JSON.stringify(url).replaceAll("<", "\\u003c");
  const css = style.replace(/\r\n?/g, "\n");
  const script = `window.toonStudioMobileServerUrl = ${connection};\n${sharedScript}\n${action}`.replace(/\r\n?/g, "\n");
  const replacements = new Map([
    ["navigate-to https://www.toonstudio.cloud", `navigate-to ${new URL(url).origin}`],
    ["style-src 'self'; script-src 'self'", `style-src ${cspHash(css)}; script-src ${cspHash(script)}`],
    ['<link rel="stylesheet" href="mobile.css" />', `<style>${css}</style>`],
    ['<script src="server.js" defer></script>', ""],
    [`<script src="${pageScript}" defer></script>`, ""],
    ['src="icon-192.png"', `src="data:image/png;base64,${icon}"`],
    ["</body>", `<script>${script}</script>\n  </body>`],
  ]);
  let output = html;
  for (const [from, to] of replacements) {
    if (!output.includes(from)) throw new Error(`모바일 셸 패키징에 필요한 마크업이 ${page}에 없습니다.`);
    output = output.replace(from, () => to);
  }

  const destination = join(target, "public", page);
  if (process.argv.includes("--verify")) {
    if (await readFile(destination, "utf8") !== output) {
      throw new Error(`패키징된 ${page}가 현재 모바일 셸 또는 연결 설정과 일치하지 않습니다.`);
    }
  } else {
    await writeFile(destination, output);
  }
}

function cspHash(value) {
  return `'sha256-${createHash("sha256").update(value).digest("base64")}'`;
}
