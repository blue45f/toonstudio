import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import nodeTest from "node:test";
import { fileURLToPath } from "node:url";
import { test as vitestTest } from "vitest";
import { parse } from "yaml";

// GHSA-rwwr-mcmf-whxp(plist < 5.0.1)와 GHSA-wp8c-jm64-5g84(parse5 < 8.1.1)를 막는 overrides의 회귀 시험.
// plist 5는 ESM 전용이고 <data>를 Buffer가 아닌 Uint8Array로 돌려준다. 이 저장소에서 plist를 끌어오는 쪽은
// 모두 CommonJS라서, 버전 고정과 함께 데스크톱 패키징과 모바일 동기화가 쓰는 실제 경로를 지킨다.
const test = process.env.VITEST ? vitestTest : nodeTest;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INFO_PLIST = join(ROOT, "apps/mobile/ios/App/App/Info.plist");
const PLIST_VERSION = "5.2.2";
const PARSE5_VERSION = "8.1.1";

const requireFrom = (base, ...chain) =>
  chain.reduce((current, name) => createRequire(current.resolve(name)), createRequire(base));
const builderRequire = requireFrom(join(ROOT, "apps/desktop/package.json"), "electron-builder", "app-builder-lib");
const mobilePackage = join(ROOT, "apps/mobile/package.json");
const capacitorRequire = requireFrom(mobilePackage, "@capacitor/cli/package.json");
const trapezeRequire = requireFrom(mobilePackage, "@capacitor/assets/package.json", "@trapezedev/project");
const nativeRunRequire = requireFrom(capacitorRequire.resolve("native-run"), "native-run");

test("plist와 parse5의 취약 범위를 공식 수정 릴리스로 고정하고 낮은 버전을 남기지 않는다", () => {
  const workspace = parse(readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8"));
  const lock = parse(readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8"));
  for (const [key, version] of [["plist@<5.0.1", PLIST_VERSION], ["parse5@>=7.0.0 <8.1.1", PARSE5_VERSION]]) {
    assert.equal(workspace.overrides[key], version, key);
    assert.equal(lock.overrides[key], version, key);
  }
  const locked = (name) => Object.keys(lock.packages).filter((key) => new RegExp(`^${name}@\\d`, "u").test(key));
  assert.deepEqual(locked("plist"), [`plist@${PLIST_VERSION}`]);
  assert.deepEqual(locked("parse5"), [`parse5@${PARSE5_VERSION}`]);
});

test("자기 자신을 가리키는 바이너리 plist는 호출 스택을 다 쓰기 전에 거절한다", () => {
  // 원소 하나가 자기 자신인 배열: 머리말 8바이트, 배열 표식·참조 2바이트, 위치표 1바이트, 꼬리 32바이트.
  const bytes = new Uint8Array(8 + 2 + 1 + 32);
  bytes.set(new TextEncoder().encode("bplist00"), 0);
  bytes.set([0xa1, 0x00, 0x08], 8);
  bytes[11 + 6] = 1;
  bytes[11 + 7] = 1;
  bytes[11 + 15] = 1;
  bytes[11 + 31] = 10;
  assert.throws(() => builderRequire("plist").parse(bytes), /circular object reference/u);
});

test("데스크톱 패키징 도구가 Info.plist를 읽고 다시 써도 같은 값이다", async () => {
  const { parsePlistFile, savePlistFile } = builderRequire("app-builder-lib/out/util/plist.js");
  const info = await parsePlistFile(INFO_PLIST);
  assert.equal(info.CFBundleDisplayName, "툰스튜디오");
  assert.equal(info.LSRequiresIPhoneOS, true);
  const directory = mkdtempSync(join(tmpdir(), "toonstudio-plist-"));
  try {
    const copy = join(directory, "Info.plist");
    await savePlistFile(copy, { ...info, 정수: 42, 실수: 0.5 });
    assert.match(readFileSync(copy, "utf8"), /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<!DOCTYPE plist PUBLIC/u);
    assert.deepEqual(await parsePlistFile(copy), { ...info, 정수: 42, 실수: 0.5 });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  for (const name of ["@electron/osx-sign", "@electron/universal"]) {
    const { build, parse: read } = requireFrom(builderRequire.resolve(name), name)("plist");
    assert.deepEqual(read(build({ entitlement: true })), { entitlement: true }, name);
  }
});

test("Capacitor 동기화와 아이콘 생성 경로가 같은 파일을 같은 값으로 읽는다", async () => {
  const text = readFileSync(INFO_PLIST, "utf8");
  const expected = capacitorRequire("plist").parse(text);
  assert.equal(expected.CFBundleDisplayName, "툰스튜디오");
  const { parsePlist, parsePlistString } = trapezeRequire("@trapezedev/project/dist/util/plist.js");
  assert.deepEqual(await parsePlist(INFO_PLIST), expected);
  assert.deepEqual(parsePlistString(text), expected);
  const simplePlist = requireFrom(trapezeRequire.resolve("xcode"), "xcode")("simple-plist");
  assert.deepEqual(simplePlist.parse(text), expected);
  assert.deepEqual(simplePlist.parse(simplePlist.stringify(expected)), expected);
});

test("아이폰 실기기 페어링 기록을 XML과 바이너리 두 형식 모두 읽는다", async () => {
  const { UsbmuxdClient } = nativeRunRequire("native-run/dist/ios/lib/client/usbmuxd.js");
  const plist = nativeRunRequire("plist");
  const record = { HostID: "HOST-0001", RootCertificate: new TextEncoder().encode("인증서") };
  const read = (payload) => {
    const response = plist.parse(plist.build({ PairRecordData: payload }));
    return UsbmuxdClient.prototype.readPairRecord.call({ protocolClient: { sendMessage: async () => response } }, "UDID");
  };
  for (const payload of [Buffer.from(plist.build(record)), Buffer.from(builderRequire("plist").buildBinary(record))]) {
    const pair = await read(payload);
    assert.equal(pair.HostID, "HOST-0001");
    assert.equal(Buffer.from(pair.RootCertificate).toString("utf8"), "인증서");
  }
});
