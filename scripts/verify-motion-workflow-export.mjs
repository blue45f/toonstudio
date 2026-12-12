import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";

const artifact = (name) => fileURLToPath(new URL("../artifacts/motion-production-browser/" + name, import.meta.url));

/** 생성 공급자만 모의 처리한다. MP4 원본과 다운로드한 WebM은 브라우저 밖에서 독립적으로 만들고 읽는다. */
export async function verifyMotionWorkflowExport(page) {
  const source = artifact("workflow-source.mp4");
  const output = artifact("workflow-converted.webm");
  // Chromium 배포판의 H.264 지원 여부와 무관하게 재생 가능한 MP4 원본이다.
  execFileSync("ffmpeg", ["-y", "-v", "error", "-filter_complex_threads", "1",
    "-f", "lavfi", "-i", "color=c=red:s=160x90:r=24:d=0.25",
    "-f", "lavfi", "-i", "color=c=blue:s=160x90:r=24:d=0.25",
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0", "-an", "-c:v", "libvpx-vp9",
    "-threads", "1", "-g", "1", "-pix_fmt", "yuv420p", source]);
  const bytes = await readFile(source);
  // 이 모듈은 Node 파일 경로가 아니라 검증용 Vite 서버에서 브라우저가 읽는 주소다.
  const fixtureStoreUrl = new URL("/apps/web/tools/motion-production/motion-fixture-store.ts", page.url()).href;
  const contractUrl = new URL("/apps/web/src/domains/creator/generative/motion-production-contract.ts", page.url()).href;
  const jobId = await page.evaluate(async ({ input, fixtureStoreUrl, contractUrl }) => {
    const [{ motionProductionRepository: repository }, { motionScope }] = await Promise.all([
      import(fixtureStoreUrl),
      import(contractUrl),
    ]);
    const scope = motionScope("render-actor", "render-project", "fixture-only-motion-key");
    const queued = (await repository.list(scope)).find((job) => job.state === "queued" && job.providerId === "123");
    if (!queued) throw new Error("시험에 사용할 접수 기록이 없어요.");
    const ready = { ...queued, state: "ready" };
    await repository.upsert(scope, ready);
    const original = new Blob([Uint8Array.from(input)], { type: "video/mp4" });
    const stored = await repository.saveArtifact(ready, original);
    await repository.upsert(scope, { ...ready, state: "completed", artifact: stored });
    return ready.id;
  }, { input: [...bytes], fixtureStoreUrl, contractUrl });
  const workflow = {
    version: 1, id: "export-test", title: "실제 영상 변환",
    nodes: [{ id: "source", kind: "video", label: "원본", assetId: "motion-job:" + jobId },
      { id: "output", kind: "export", label: "완성 영상", media: "video", format: "webm" }],
    edges: [{ id: "source-output", from: "source", to: "output", input: "source" }],
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.getByRole("tab", { name: "제작 흐름", exact: true }).click();
  await button("실행 기록 다시 읽기").click();
  await page.getByLabel("흐름 JSON 가져오기 · 512KiB 이하", { exact: true }).setInputFiles({
    name: "workflow.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(workflow)),
  });
  await expect(page.getByLabel("흐름 제목", { exact: true })).toHaveValue(workflow.title);
  await button("현재 흐름 저장").click();
  await expect(page.getByText("현재 흐름을 이 기기의 계정·작품별 저장 공간에 보관했어요.", { exact: true })).toBeVisible();
  await button("선택 경로 계획").click();
  const audio = page.getByRole("combobox", { name: "변환할 영상의 소리", exact: true });
  await expect(audio).toHaveValue("source");
  await audio.selectOption("silent");
  await page.getByRole("combobox", { name: "출력 화면 비율", exact: true }).selectOption("1:1");
  const [converted] = await Promise.all([page.waitForEvent("download"), button("WebM으로 변환해 내려받기").click()]);
  assert.equal(converted.suggestedFilename(), "toonstudio-" + jobId + ".webm");
  await converted.saveAs(output);
  const streams = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-threads", "1", "-count_frames", "-show_streams", "-of", "json", output], { encoding: "utf8" })).streams;
  assert.equal(streams.length, 1, "무음 요청에 다른 트랙이 들어갔어요.");
  const [video] = streams;
  assert.ok(["vp8", "vp9"].includes(video.codec_name), "WebM 영상 코덱이 아니에요.");
  assert.deepEqual([video.width, video.height, Number(video.nb_read_frames)], [720, 720, 12], "선택한 크기나 영상 길이가 달라요.");
  const colors = execFileSync("ffmpeg", ["-v", "error", "-threads", "1", "-i", output, "-filter_threads", "1", "-vf", "crop=8:8,scale=1:1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]);
  assert.ok(colors[0] > 180 && colors[2] < 70 && colors.at(-3) < 70 && colors.at(-1) > 180, "영상 첫 장면과 마지막 장면이 원본과 달라요.");
  const [original] = await Promise.all([page.waitForEvent("download"), button("검증 원본 내려받기").click()]);
  assert.equal(original.suggestedFilename(), "motion-" + jobId + ".mp4");
  assert.deepEqual(await readFile(await original.path()), bytes, "형식 변환 뒤 원본 바이트가 달라졌어요.");
}
