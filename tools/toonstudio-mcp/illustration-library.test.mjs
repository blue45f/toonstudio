import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { crc32 } from "node:zlib";
import { createIllustrationLibrary, isValidIllustrationImage } from "./illustration-library.mjs";

const png = { mimeType: "image/png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4zEpUUAAAAAElFTkSuQmCC" };
const jpeg = { mimeType: "image/jpeg", base64:
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/"
  + "2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/"
  + "xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL+AD//Z" };
const comic = { operationId: "illustration-test-operation-0001", kind: "comic", title: "은하수의 종착역", styleId: "webtoon-clean", images: [png, jpeg] };
const portrait = { ...comic, operationId: "illustration-test-portrait-0001", kind: "character", images: [jpeg] };
const bytes = image => Buffer.from(image.base64, "base64");
const sha = value => createHash("sha256").update(value).digest("hex");
const refused = code => ({ ok: false, code });

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "toonstudio-illustrations-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const stateFile = join(dir, "state.json");
  const scope = (ownerId = "owner-one") => createIllustrationLibrary({ stateFile, ownerId });
  return { dir, stateFile, root: stateFile + ".illustrations", scope, library: scope() };
}

test("다섯 쪽의 종류·순서·바이트와 소유자 전용 파일 권한이 다시 열어도 유지된다", async t => {
  const { dir, scope, library, root } = await fixture(t);
  const images = [png, jpeg, png, jpeg, png];
  const result = await library.save({ ...comic, images });
  assert.equal(result.ok, true);
  const { item } = result;
  assert.match(item.id, /^[0-9a-f]{64}$/u);
  assert.equal(item.storage, "local-device");
  assert.equal(item.pageCount, 5);
  assert.equal(item.styleId, comic.styleId);
  assert.deepEqual(await scope().get("comic", item.id), result);
  const recordDir = dirname(join(dir, item.images[0].fileName));
  const recordPath = join(recordDir, "record.json");
  if (process.platform !== "win32") {
    for (const folder of [root, dirname(recordDir), recordDir]) assert.equal((await lstat(folder)).mode & 0o777, 0o700);
    assert.equal((await lstat(recordPath)).mode & 0o777, 0o600);
  }
  for (const [index, page] of item.images.entries()) {
    const expected = bytes(images[index]);
    const path = join(dir, page.fileName);
    assert.equal(page.page, index + 1);
    assert.equal(page.mimeType, images[index].mimeType);
    assert.equal(page.byteLength, expected.length);
    assert.equal(page.sha256, sha(expected));
    assert.equal(dirname(path), recordDir);
    assert.deepEqual(await readFile(path), expected);
    if (process.platform !== "win32") assert.equal((await lstat(path)).mode & 0o777, 0o600);
  }
  const output = JSON.stringify([result, await library.list("comic")]) + await readFile(recordPath, "utf8");
  for (const privateValue of ["owner-one", comic.operationId, dir, png.base64, jpeg.base64]) assert.equal(output.includes(privateValue), false);
});

test("같은 작업의 동시 실행과 재시작은 결과 한 건만 보관하며 다른 내용으로 덮어쓰지 않는다", async t => {
  const { dir, scope } = await fixture(t);
  const results = await Promise.all(Array.from({ length: 6 }, () => scope().save(comic)));
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(results.filter(result => result.code === "already-saved").length, 5);
  const saved = results.find(result => result.ok);
  assert.deepEqual(await scope().save({ ...portrait, operationId: comic.operationId }), refused("already-saved"));
  assert.deepEqual(await scope().get("comic", saved.item.id), saved);
  assert.deepEqual(await scope().list("character"), { ok: true, items: [] });
  assert.equal((await readdir(dir, { recursive: true })).some(path => path.includes(".pending-")), false);
});

test("생성 전 입력과 기기 중복 여부를 원장 없이도 확인하며 다른 계정까지 잠그지 않는다", async t => {
  const { scope, library } = await fixture(t);
  const { images, ...description } = comic;
  const request = { ...description, pageCount: images.length };
  for (const pageCount of [0, 6, 1.5, "1", Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(await library.check({ ...request, pageCount }), refused("invalid-input"));
  }
  assert.deepEqual(await library.check({ ...request, kind: "character" }), refused("invalid-input"));
  assert.deepEqual(await library.check({ ...request, outputPath: "/tmp" }), refused("invalid-input"));
  assert.deepEqual(await library.check(request), { ok: true });
  assert.deepEqual(await library.list("comic"), { ok: true, items: [] });
  assert.equal((await library.save(comic)).ok, true);
  assert.deepEqual(await scope().check(request), refused("already-saved"));
  assert.deepEqual(await scope("owner-two").check(request), { ok: true });
});

test("계정 및 작품 종류를 분리하며 소유자가 다른 보관소로 복사된 기록을 거절한다", async t => {
  const { dir, scope, library } = await fixture(t);
  const other = scope("owner-two");
  const first = await library.save(comic);
  assert.deepEqual(await other.list("comic"), { ok: true, items: [] });
  assert.deepEqual(await other.get("comic", first.item.id), refused("not-found"));
  assert.deepEqual(await library.get("character", first.item.id), refused("not-found"));
  const second = await other.save(comic);
  assert.notEqual(second.item.id, first.item.id);
  const recordOf = entry => join(dirname(join(dir, entry.item.images[0].fileName)), "record.json");
  await copyFile(recordOf(first), recordOf(second));
  assert.deepEqual(await other.get("comic", second.item.id), refused("corrupt-record"));
  assert.deepEqual(await other.list("comic"), refused("corrupt-record"));
  assert.deepEqual(await library.get("comic", first.item.id), first);
});

test("최근 10건만 종류별로 표시하고 목록 밖의 만화도 ID로 열 수 있다", async t => {
  const { library } = await fixture(t);
  const saved = [];
  for (let index = 0; index < 12; index++) {
    const result = await library.save({ ...comic, operationId: comic.operationId + index, title: "장면 " + index });
    saved.push(result.item);
  }
  const character = await library.save(portrait);
  const listed = await library.list("comic");
  const ordered = saved.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  assert.deepEqual(listed.items.map(item => item.id), ordered.slice(0, 10).map(item => item.id));
  assert.equal(listed.items.every(item => item.storage === "local-device" && !("images" in item)), true);
  assert.deepEqual(await library.get("comic", ordered[11].id), { ok: true, item: ordered[11] });
  const portraits = await library.list("character");
  assert.equal(portraits.items.length, 1);
  assert.equal(portraits.items[0].fileName, character.item.images[0].fileName);
});

test("출력 폴더·토큰·원고 등 허용하지 않은 입력과 잘못된 장수를 파일을 쓰기 전에 거절한다", async t => {
  const { dir, stateFile, library } = await fixture(t);
  for (const edit of [
    { outputPath: "../outside" }, { prompt: "전송할 원고" }, { token: "세션" }, { title: "Bearer sample" },
    { title: "data:image/png;base64," + png.base64 }, { title: "a\nb" }, { title: " " }, { title: "x".repeat(161) },
    { kind: "../outside" }, { styleId: "../../outside" }, { operationId: "../outside-operation" },
    { images: [] }, { images: Array(6).fill(png) }, { images: [png, { ...jpeg, fileName: "../outside" }] },
    { kind: "character", images: [png, png] }, { images: [png, { ...jpeg, base64: "not-base64" }] },
  ]) assert.deepEqual(await library.save({ ...comic, ...edit }), refused("invalid-input"));
  assert.deepEqual(await library.list("../comic"), refused("invalid-input"));
  assert.deepEqual(await library.get("comic", "../other-owner"), refused("invalid-input"));
  assert.deepEqual(await createIllustrationLibrary({ stateFile, ownerId: "../other" }).save(comic), refused("storage-unavailable"));
  assert.deepEqual(await readdir(dir), []);
});

test("위장 MIME·잘린 파일·압축 손상·비정상 크기·후행 바이트를 검사한다", () => {
  assert.equal(isValidIllustrationImage(png), true);
  assert.equal(isValidIllustrationImage(jpeg), true);
  const invalidPng = bytes(png);
  invalidPng[42] ^= 1;
  const oversized = bytes(png);
  oversized.writeUInt32BE(8193, 16);
  oversized.writeUInt32BE(crc32(oversized.subarray(12, 29)), 29);
  for (const image of [png, jpeg]) {
    const data = bytes(image);
    for (const base64 of [data.subarray(0, -3).toString("base64"), Buffer.concat([data, Buffer.from([1])]).toString("base64"),
      " " + image.base64, "", "AA==", "AA===", "a".repeat(16 * 1024 * 1024 + 1)]) {
      assert.equal(isValidIllustrationImage({ ...image, base64 }), false);
    }
  }
  for (const image of [{ ...png, mimeType: jpeg.mimeType }, { ...jpeg, mimeType: png.mimeType },
    { ...png, base64: invalidPng.toString("base64") }, { ...png, base64: oversized.toString("base64") },
    { ...jpeg, base64: "/9j/2Q==" }, { ...png, mimeType: "image/svg+xml" }]) assert.equal(isValidIllustrationImage(image), false);
});

test("손상된 이미지나 영수증을 정상 기록으로 돌려주거나 자동 복원하지 않는다", async t => {
  const { library, dir } = await fixture(t);
  const result = await library.save(comic);
  const path = join(dir, result.item.images[0].fileName);
  const damaged = bytes(png);
  damaged[45] ^= 1;
  await writeFile(path, damaged);
  assert.deepEqual(await library.get("comic", result.item.id), refused("corrupt-record"));
  assert.deepEqual(await library.list("comic"), refused("corrupt-record"));
  assert.deepEqual(await library.save(comic), refused("corrupt-record"));
  assert.deepEqual(await readFile(path), damaged);
  await writeFile(path, bytes(png));
  const manifest = join(dirname(path), "record.json");
  const json = JSON.parse(await readFile(manifest, "utf8"));
  json.record.title = "조작한 제목";
  await writeFile(manifest, JSON.stringify(json));
  assert.deepEqual(await library.list("comic"), refused("corrupt-record"));
  await writeFile(manifest, "{");
  assert.deepEqual(await library.get("comic", result.item.id), refused("corrupt-record"));
  await rm(manifest);
  assert.deepEqual(await library.save(comic), refused("corrupt-record"));
});

test("보관소와 상태 파일의 부모가 링크면 외부 폴더를 읽거나 쓰지 않는다", async t => {
  const { dir, root, library } = await fixture(t);
  const external = join(dir, "external");
  await mkdir(external, { mode: 0o700 });
  await symlink(external, root, "dir");
  assert.deepEqual(await library.save(comic), refused("corrupt-record"));
  const alternate = createIllustrationLibrary({ ownerId: "owner-one", stateFile: join(root, "nested", "state.json") });
  assert.deepEqual(await alternate.save(comic), refused("corrupt-record"));
  assert.deepEqual(await readdir(external), []);
});

test("정상 원고와 같은 내용이어도 심볼릭 링크·하드 링크·공개 파일·연결된 기록 폴더를 거절한다", async t => {
  const { dir, library } = await fixture(t);
  const { item } = await library.save(comic);
  const path = join(dir, item.images[0].fileName);
  const backup = join(dir, "backup.png");
  await rename(path, backup);
  await symlink(backup, path, "file");
  assert.deepEqual(await library.get("comic", item.id), refused("corrupt-record"));
  await rm(path);
  await link(backup, path);
  assert.deepEqual(await library.list("comic"), refused("corrupt-record"));
  await rm(backup);
  if (process.platform !== "win32") {
    await chmod(path, 0o644);
    assert.deepEqual(await library.list("comic"), refused("corrupt-record"));
    await chmod(path, 0o600);
  }
  const folder = dirname(path);
  const outside = join(dir, "other");
  await rename(folder, outside);
  await symlink(outside, folder, "dir");
  assert.deepEqual(await library.get("comic", item.id), refused("corrupt-record"));
  assert.deepEqual(await library.save(comic), refused("corrupt-record"));
  assert.deepEqual(await readFile(join(outside, "page-01.png")), bytes(png));
});
