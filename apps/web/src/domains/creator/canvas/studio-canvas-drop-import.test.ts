// @vitest-environment jsdom

import type { ChangeEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_CANVAS_DROP_MAX_FILE_BYTES,
  STUDIO_CANVAS_DROP_MAX_IMAGE_BATCH_BYTES,
  STUDIO_CANVAS_DROP_MAX_MULTI_FILES,
  classifyStudioCanvasDropFile,
  clearStudioCanvasPending3dDrops,
  consumeStudioCanvasPending3dDrop,
  dispatchStudioCanvasFileDrop,
  handleStudioCanvasDragLeave,
  handleStudioCanvasDragOver,
  peekStudioCanvasPending3dDrop,
  placeStudioCanvasDroppedImages,
  planStudioCanvasFileDrop,
  planStudioCanvasMultiFileDrop,
  readStudioDroppedClipWork,
  runStudioCanvasDropImport,
  studioCanvasDropEmptyFileMessage,
  studioCanvasDropImportBusyMessage,
  studioCanvasDropImportStartFailure,
  studioCanvasDropMimeMismatchMessage,
  studioCanvasDropMultiImageNotice,
  studioCanvasDropProjectBackupGuide,
  studioCanvasDropRejectHint,
  studioCanvasDropTargetNotice,
  studioCanvasDropUnsupportedMessage,
  studioTransferMayCarryCanvasDocument,
  type StudioCanvasDropImportContext,
  type StudioCanvasDropImportHandlers,
} from "./studio-canvas-drop-import";
import { STUDIO_CLIP_INTERCHANGE_CAPABILITY_DEFINITION } from "../workspace/interchange-capability-clip";
import { studioDroppedFolders } from "./studio-canvas-drop-feedback";

const file = (name: string, extra: { size?: number; type?: string } = {}) => ({ name, ...extra });

afterEach(() => {
  clearStudioCanvasPending3dDrops();
});

describe("classifyStudioCanvasDropFile", () => {
  it("지원 포맷을 image · psd · 3d-scene · 3d-character-vrm · 3d-motion-vrma · unsupported 로 정확히 분류한다", () => {
    for (const name of ["cut.png", "cut.JPG", "cut.jpeg", "cut.webp", "icon.SVG", "motion.APNG", "night.avif"]) {
      expect(classifyStudioCanvasDropFile(file(name, { size: 1024 }))).toMatchObject({
        category: "image",
        valid: true,
      });
    }
    expect(classifyStudioCanvasDropFile(file("cover.PSD", { size: 2048 }))).toMatchObject({
      category: "psd",
      importTarget: "psd",
      valid: true,
    });
    for (const name of ["school.glb", "cafe.GLTF", "desk.obj", "house.skp"]) {
      expect(classifyStudioCanvasDropFile(file(name, { size: 4096 }))).toMatchObject({
        category: "3d-scene",
        importTarget: "3d-scene",
        valid: true,
        notice: "3D 배경 파일을 바로 장면 도우미로 불러옵니다.",
      });
    }
    expect(classifyStudioCanvasDropFile(file("hero.vrm", { size: 4096 }))).toMatchObject({
      category: "3d-character-vrm",
      importTarget: "3d-character-vrm",
      valid: true,
      notice: "캐릭터(VRM) 파일을 포즈 작업대로 연결합니다.",
    });
    expect(classifyStudioCanvasDropFile(file("walk.VRMA", { size: 4096 }))).toMatchObject({
      category: "3d-motion-vrma",
      importTarget: "3d-motion-vrma",
      valid: true,
      notice: "캐릭터 모션(VRMA) 파일을 포즈 작업대로 연결합니다.",
    });
    for (const name of ["notes.txt", "archive.pdf", ".png", "evil.glb.exe", "no-extension"]) {
      expect(classifyStudioCanvasDropFile(file(name, { size: 512 }))).toMatchObject({
        category: "unsupported",
        valid: false,
        rejectionReason: "unsupported-extension",
      });
    }
  });

  it("원시 MIME만 신뢰하지 않고 확장자·MIME 불일치 및 위험 타입을 차단한다", () => {
    // 위조 MIME을 가진 미지원 확장자는 무조건 unsupported
    expect(classifyStudioCanvasDropFile(file("payload.exe", { size: 512, type: "image/png" }))).toMatchObject({
      category: "unsupported",
      valid: false,
      rejectionReason: "unsupported-extension",
    });
    expect(classifyStudioCanvasDropFile(file("script.html", { size: 512, type: "model/gltf-binary" }))).toMatchObject({
      category: "unsupported",
      valid: false,
      rejectionReason: "unsupported-extension",
    });
    // 정상 확장자라도 HTML/스크립트/불일치 MIME이면 차단
    expect(classifyStudioCanvasDropFile(file("fake.png", { size: 512, type: "text/html" }))).toMatchObject({
      category: "image",
      valid: false,
      rejectionReason: "mime-mismatch",
      errorMessage: studioCanvasDropMimeMismatchMessage(),
    });
    expect(classifyStudioCanvasDropFile(file("fake.svg", { size: 512, type: "application/javascript" }))).toMatchObject({
      category: "image",
      valid: false,
      rejectionReason: "mime-mismatch",
    });
    expect(classifyStudioCanvasDropFile(file("fake.glb", { size: 512, type: "image/png" }))).toMatchObject({
      category: "3d-scene",
      valid: false,
      rejectionReason: "mime-mismatch",
    });
    // OS 드롭에서 흔한 빈 MIME·octet-stream·OBJ text/plain 은 허용
    expect(classifyStudioCanvasDropFile(file("room.glb", { size: 512, type: "" }))).toMatchObject({
      category: "3d-scene",
      valid: true,
    });
    expect(classifyStudioCanvasDropFile(file("prop.obj", { size: 512, type: "text/plain" }))).toMatchObject({
      category: "3d-scene",
      valid: true,
    });
    expect(classifyStudioCanvasDropFile(file("hero.vrm", { size: 512, type: "application/octet-stream" }))).toMatchObject({
      category: "3d-character-vrm",
      valid: true,
    });
  });

  it("빈 파일과 카테고리별 용량 상한 초과 파일을 차단한다", () => {
    expect(classifyStudioCanvasDropFile(file("empty.glb", { size: 0 }))).toMatchObject({
      category: "3d-scene",
      valid: false,
      rejectionReason: "empty-file",
      errorMessage: studioCanvasDropEmptyFileMessage(),
    });
    expect(
      classifyStudioCanvasDropFile(file("huge.png", { size: STUDIO_CANVAS_DROP_MAX_FILE_BYTES.image + 1 })),
    ).toMatchObject({
      category: "image",
      valid: false,
      rejectionReason: "file-too-large",
    });
    expect(
      classifyStudioCanvasDropFile(file("huge.glb", { size: STUDIO_CANVAS_DROP_MAX_FILE_BYTES["3d-scene"] + 1 })),
    ).toMatchObject({
      category: "3d-scene",
      valid: false,
      rejectionReason: "file-too-large",
    });
    expect(
      classifyStudioCanvasDropFile(file("huge.vrma", { size: STUDIO_CANVAS_DROP_MAX_FILE_BYTES["3d-motion-vrma"] + 1 })),
    ).toMatchObject({
      category: "3d-motion-vrma",
      valid: false,
      rejectionReason: "file-too-large",
    });
  });
});

describe("planStudioCanvasFileDrop", () => {
  it("PSD·ORA·CBZ·WILL·브러시 팩·3D·VRM·VRMA를 알맞은 가져오기 흐름으로 보낸다(대소문자 무시)", () => {
    expect(planStudioCanvasFileDrop([file("cover.PSD")])).toMatchObject({ kind: "import", target: "psd" });
    expect(planStudioCanvasFileDrop([file("layers.ora")])).toMatchObject({ kind: "import", target: "interchange" });
    expect(planStudioCanvasFileDrop([file("episode.CBZ")])).toMatchObject({ kind: "import", target: "interchange" });
    expect(planStudioCanvasFileDrop([file("ink.will")])).toMatchObject({ kind: "import", target: "interchange" });
    expect(planStudioCanvasFileDrop([file("street.GLB")])).toMatchObject({ kind: "import", target: "3d-scene" });
    expect(planStudioCanvasFileDrop([file("room.skp")])).toMatchObject({ kind: "import", target: "3d-scene" });
    expect(planStudioCanvasFileDrop([file("avatar.VRM")])).toMatchObject({ kind: "import", target: "3d-character-vrm" });
    expect(planStudioCanvasFileDrop([file("run.vrma")])).toMatchObject({ kind: "import", target: "3d-motion-vrma" });
    for (const name of ["a.abr", "b.myb", "c.kpp", "d.sut", "e.sutg", "f.bundle"]) {
      expect(planStudioCanvasFileDrop([file(name)])).toMatchObject({ kind: "import", target: "brush-pack" });
    }
  });

  it("받은 File 객체를 그대로 돌려준다", () => {
    const psd = new File(["x"], "cover.psd");
    const plan = planStudioCanvasFileDrop([psd]);
    expect(plan.kind).toBe("import");
    if (plan.kind === "import") expect(plan.file).toBe(psd);
  });

  it("이미지와 섞여 있어도 작업·3D 파일을 우선하고 첫 번째 유효 파일 하나만 고른다", () => {
    const plan = planStudioCanvasFileDrop([file("photo.png"), file("a.psd"), file("b.cbz")]);
    expect(plan).toMatchObject({ kind: "import", target: "psd" });
    if (plan.kind === "import") expect(plan.file.name).toBe("a.psd");

    const vrmPlan = planStudioCanvasFileDrop([file("ref.webp"), file("hero.vrm")]);
    expect(vrmPlan).toMatchObject({ kind: "import", target: "3d-character-vrm" });
  });

  it("프로젝트 백업은 끌어 놓아 열지 않고 어디서 여는지만 알려 준다", () => {
    for (const name of ["backup.json", "work.toonstudio", "work.toonproject.zip", "archive.zip"]) {
      expect(planStudioCanvasFileDrop([file(name)])).toEqual({
        kind: "guide",
        message: studioCanvasDropProjectBackupGuide(),
      });
    }
    // 작업 파일이 함께 있으면 그쪽이 먼저다(백업 안내보다 가져오기).
    expect(planStudioCanvasFileDrop([file("backup.json"), file("a.psd")])).toMatchObject({ kind: "import", target: "psd" });
  });

  it("이미지·알 수 없는 형식은 기존 이미지 드롭 경로에 맡긴다", () => {
    expect(planStudioCanvasFileDrop([file("photo.png")])).toEqual({ kind: "none" });
    expect(planStudioCanvasFileDrop([file("notes.txt")])).toEqual({ kind: "none" });
    expect(planStudioCanvasFileDrop([file("psd-notes.txt")])).toEqual({ kind: "none" });
    expect(planStudioCanvasFileDrop([])).toEqual({ kind: "none" });
  });

  it("확장자가 이름 중간에 있는 파일은 작업 파일로 보지 않는다", () => {
    expect(planStudioCanvasFileDrop([file("my.psd.png")])).toEqual({ kind: "none" });
    expect(planStudioCanvasFileDrop([file("story.cbz.txt")])).toEqual({ kind: "none" });
    expect(planStudioCanvasFileDrop([file("hero.vrm.png")])).toEqual({ kind: "none" });
  });

  it("용량 초과 3D 파일은 reject 계획을 반환한다", () => {
    const oversized = file("city.glb", { size: STUDIO_CANVAS_DROP_MAX_FILE_BYTES["3d-scene"] + 1 });
    expect(planStudioCanvasFileDrop([oversized])).toMatchObject({
      kind: "reject",
      reason: "file-too-large",
      file: oversized,
    });
  });
});

describe("planStudioCanvasMultiFileDrop", () => {
  it("여러 이미지를 안전하게 통과시키고 미지원·위조 파일은 분리해 안내한다", () => {
    const plan = planStudioCanvasMultiFileDrop([
      file("cut1.png", { size: 1024, type: "image/png" }),
      file("bad.exe", { size: 512, type: "image/png" }),
      file("cut2.webp", { size: 2048, type: "image/webp" }),
      file("vector.svg", { size: 512, type: "image/svg+xml" }),
    ]);
    expect(plan.primaryImport).toBeNull();
    expect(plan.images.map((item) => item.name)).toEqual(["cut1.png", "cut2.webp", "vector.svg"]);
    expect(plan.rejected).toHaveLength(1);
    expect(plan.rejected[0]).toMatchObject({ reason: "unsupported-extension", category: "unsupported" });
    expect(plan.notice).toBe(studioCanvasDropMultiImageNotice(3, 1));
    expect(plan.errorMessage).toBeNull();
  });

  it("다중 드롭 개수 상한과 이미지 누적 용량 상한을 지킨다", () => {
    const many = Array.from({ length: STUDIO_CANVAS_DROP_MAX_MULTI_FILES + 2 }, (_, idx) =>
      file(`frame-${idx + 1}.png`, { size: 1024, type: "image/png" }),
    );
    const countPlan = planStudioCanvasMultiFileDrop(many);
    expect(countPlan.images).toHaveLength(STUDIO_CANVAS_DROP_MAX_MULTI_FILES);
    expect(countPlan.rejected).toHaveLength(2);
    expect(countPlan.rejected.every((entry) => entry.reason === "batch-limit")).toBe(true);

    const chunkBytes = Math.floor(STUDIO_CANVAS_DROP_MAX_FILE_BYTES.image); // 12 MiB each
    const fiveHeavy = Array.from({ length: 5 }, (_, idx) =>
      file(`heavy-${idx + 1}.png`, { size: chunkBytes, type: "image/png" }),
    );
    const sizePlan = planStudioCanvasMultiFileDrop(fiveHeavy);
    expect(sizePlan.images).toHaveLength(Math.floor(STUDIO_CANVAS_DROP_MAX_IMAGE_BATCH_BYTES / chunkBytes));
    expect(sizePlan.rejected).toHaveLength(1);
    expect(sizePlan.rejected[0]?.reason).toBe("batch-size-limit");
  });

  it("3D·VRM·VRMA가 포함되면 지연 라우팅 대상과 평이한 한국어 안내를 반환한다", () => {
    const plan = planStudioCanvasMultiFileDrop([
      file("ref.jpg", { size: 1024 }),
      file("street.gltf", { size: 8192, type: "model/gltf+json" }),
    ]);
    expect(plan.primaryImport).toMatchObject({ target: "3d-scene" });
    expect(plan.notice).toBe("3D 배경 파일을 바로 장면 도우미로 불러옵니다.");
  });
});

describe("studioTransferMayCarryCanvasDocument", () => {
  it("끄는 중에는 형식만 보이므로 zip 계열·PSD·3D/VRM·옥텟 스트림 파일을 작업 파일 후보로 본다", () => {
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "application/zip" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "application/vnd.comicbook+zip" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "image/vnd.adobe.photoshop" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "Application/Octet-Stream" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "model/gltf-binary" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "model/gltf+json" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "model/obj" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "model/vrm" }])).toBe(true);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "application/vnd.sketchup.skp" }])).toBe(true);
  });

  it("이미지·텍스트·파일이 아닌 항목은 후보가 아니다", () => {
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "image/png" }])).toBe(false);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "string", type: "application/zip" }])).toBe(false);
    expect(studioTransferMayCarryCanvasDocument([{ kind: "file", type: "" }])).toBe(false);
    expect(studioTransferMayCarryCanvasDocument([])).toBe(false);
    expect(studioTransferMayCarryCanvasDocument(null)).toBe(false);
    expect(studioTransferMayCarryCanvasDocument(undefined)).toBe(false);
  });
});

describe("runStudioCanvasDropImport", () => {
  type Handler = (event: ChangeEvent<HTMLInputElement>) => unknown;
  type LazyFileHandler = (file: File) => unknown;
  const psdFile = new File(["x"], "cover.psd");

  function setup(overrides: Partial<StudioCanvasDropImportContext> = {}, handlerResult: unknown = undefined) {
    const handlers = {
      psd: vi.fn<Handler>(() => handlerResult),
      interchange: vi.fn<Handler>(() => handlerResult),
      brushPack: vi.fn<Handler>(() => handlerResult),
      scene3d: vi.fn<LazyFileHandler>(() => handlerResult),
      characterVrm: vi.fn<LazyFileHandler>(() => handlerResult),
      motionVrma: vi.fn<LazyFileHandler>(() => handlerResult),
    } satisfies StudioCanvasDropImportHandlers;
    const setError = vi.fn<(message: string | null) => void>();
    const setNotice = vi.fn<(message: string | null) => void>();
    const context: StudioCanvasDropImportContext = {
      documentLocked: false,
      lockMessage: () => "공동 편집 잠금",
      documentImportBusy: false,
      brushPackBusy: false,
      setError,
      setNotice,
      ...overrides,
    };
    return { handlers, setError, setNotice, context };
  }

  it("대상에 맞는 핸들러에 입력창 변경 이벤트 모양으로 파일을 넘기고 이전 오류를 지운다", () => {
    for (const [target, key] of [["psd", "psd"], ["interchange", "interchange"], ["brush-pack", "brushPack"]] as const) {
      const { handlers, setError, setNotice, context } = setup();
      runStudioCanvasDropImport({ kind: "import", target, file: psdFile }, handlers, context);
      expect(handlers[key]).toHaveBeenCalledTimes(1);
      const event = handlers[key].mock.calls[0]?.[0];
      expect(event?.target.files?.[0]).toBe(psdFile);
      expect(event?.target.value).toBe("");
      expect(setError).toHaveBeenLastCalledWith(null);
      expect(setNotice).toHaveBeenLastCalledWith(studioCanvasDropTargetNotice(target));
      for (const other of ["psd", "interchange", "brushPack"] as const) {
        if (other !== key) expect(handlers[other]).not.toHaveBeenCalled();
      }
    }
  });

  it("3D·VRM·VRMA 파일은 정적 3D 의존 없이 대기 슬롯에 보관하고 지연 콜백과 한국어 알림을 호출한다", () => {
    const cases = [
      ["3d-scene", "scene3d", new File(["glb"], "school.glb"), "3D 배경 파일을 바로 장면 도우미로 불러옵니다."],
      ["3d-character-vrm", "characterVrm", new File(["vrm"], "hero.vrm"), "캐릭터(VRM) 파일을 포즈 작업대로 연결합니다."],
      ["3d-motion-vrma", "motionVrma", new File(["vrma"], "jump.vrma"), "캐릭터 모션(VRMA) 파일을 포즈 작업대로 연결합니다."],
    ] as const;

    for (const [target, handlerKey, droppedFile, expectedNotice] of cases) {
      const { handlers, setError, setNotice, context } = setup();
      runStudioCanvasDropImport({ kind: "import", target, file: droppedFile }, handlers, context);
      expect(setError).toHaveBeenLastCalledWith(null);
      expect(setNotice).toHaveBeenLastCalledWith(expectedNotice);
      expect(handlers[handlerKey]).toHaveBeenCalledExactlyOnceWith(droppedFile);
      expect(peekStudioCanvasPending3dDrop(target)?.file).toBe(droppedFile);
      expect(consumeStudioCanvasPending3dDrop(target)?.file).toBe(droppedFile);
      expect(peekStudioCanvasPending3dDrop(target)).toBeNull();
    }
  });

  it("공동 편집 잠금이면 문서·3D·VRM 가져오기를 막고 이유를 알리지만 브러시 팩은 막지 않는다", () => {
    const locked = setup({ documentLocked: true });
    runStudioCanvasDropImport({ kind: "import", target: "psd", file: psdFile }, locked.handlers, locked.context);
    expect(locked.handlers.psd).not.toHaveBeenCalled();
    expect(locked.setError).toHaveBeenCalledWith("공동 편집 잠금");

    const locked3d = setup({ documentLocked: true });
    runStudioCanvasDropImport(
      { kind: "import", target: "3d-scene", file: new File(["glb"], "room.glb") },
      locked3d.handlers,
      locked3d.context,
    );
    expect(locked3d.handlers.scene3d).not.toHaveBeenCalled();
    expect(locked3d.setError).toHaveBeenCalledWith("공동 편집 잠금");

    const brush = setup({ documentLocked: true });
    runStudioCanvasDropImport({ kind: "import", target: "brush-pack", file: new File(["x"], "a.myb") }, brush.handlers, brush.context);
    expect(brush.handlers.brushPack).toHaveBeenCalledTimes(1);
  });

  it("이미 진행 중인 가져오기가 있으면 조용히 무시하지 않고 안내한다", () => {
    const busy = setup({ documentImportBusy: true });
    runStudioCanvasDropImport({ kind: "import", target: "interchange", file: new File(["x"], "a.cbz") }, busy.handlers, busy.context);
    expect(busy.handlers.interchange).not.toHaveBeenCalled();
    expect(busy.setError).toHaveBeenCalledWith(studioCanvasDropImportBusyMessage());

    const brushBusy = setup({ brushPackBusy: true });
    runStudioCanvasDropImport({ kind: "import", target: "brush-pack", file: new File(["x"], "a.kpp") }, brushBusy.handlers, brushBusy.context);
    expect(brushBusy.handlers.brushPack).not.toHaveBeenCalled();
    expect(brushBusy.setError).toHaveBeenCalledWith(studioCanvasDropImportBusyMessage());

    // 문서 가져오기가 진행 중이어도 브러시 팩은 별개 흐름이다.
    const mixed = setup({ documentImportBusy: true });
    runStudioCanvasDropImport({ kind: "import", target: "brush-pack", file: new File(["x"], "a.kpp") }, mixed.handlers, mixed.context);
    expect(mixed.handlers.brushPack).toHaveBeenCalledTimes(1);
  });

  it("핸들러가 거절하거나 던지면 오류 줄로 알린다", async () => {
    const rejected = setup({}, Promise.reject(new Error("PSD를 읽지 못했어요.")));
    runStudioCanvasDropImport({ kind: "import", target: "psd", file: psdFile }, rejected.handlers, rejected.context);
    await Promise.resolve();
    await Promise.resolve();
    expect(rejected.setError).toHaveBeenLastCalledWith("PSD를 읽지 못했어요.");

    const thrown = setup();
    thrown.handlers.psd.mockImplementation(() => {
      throw new Error("");
    });
    runStudioCanvasDropImport({ kind: "import", target: "psd", file: psdFile }, thrown.handlers, thrown.context);
    expect(thrown.setError).toHaveBeenLastCalledWith(studioCanvasDropImportStartFailure());
  });
});

describe("여러 쪽짜리 CLIP 작품", () => {
  it("파일을 골라 가져올 때와 같은 크기까지 받는다", () => {
    const { maxFileBytes } = STUDIO_CLIP_INTERCHANGE_CAPABILITY_DEFINITION.sizeBudget;
    for (const name of ["page1.clip", "PAGE1.CLIP", "책.cmc"]) {
      expect(classifyStudioCanvasDropFile(file(name, { size: maxFileBytes }))).toMatchObject({ importTarget: "interchange", valid: true });
      expect(classifyStudioCanvasDropFile(file(name, { size: (maxFileBytes ?? 0) + 1 })))
        .toMatchObject({ valid: false, rejectionReason: "file-too-large", errorMessage: expect.stringContaining("최대 1GB") });
    }
    // 다른 작업 문서의 한도는 그대로다.
    expect(classifyStudioCanvasDropFile(file("page1.ora", { size: 128 * 1024 * 1024 + 1 })))
      .toMatchObject({ valid: false, errorMessage: expect.stringContaining("최대 128MB") });
  });

  it("작품 파일과 페이지 파일을 수를 세지 않고 함께 넘긴다", () => {
    const pages = Array.from({ length: 30 }, (_value, index) => file(`page${index + 1}.clip`));
    const plan = planStudioCanvasMultiFileDrop([file("cover.png"), ...pages, file("책.cmc")]);
    expect(plan).toMatchObject({ images: [], rejected: [], errorMessage: null, notice: studioCanvasDropTargetNotice("interchange") });
    expect(plan.primaryImport).toMatchObject({ target: "interchange", file: { name: "page1.clip" } });
    expect(plan.primaryImport?.files).toHaveLength(31);
    // 하나뿐인 .clip은 앞선 방식대로 하나만 넘긴다.
    expect(planStudioCanvasMultiFileDrop([file("a.clip")]).primaryImport).toEqual({ target: "interchange", file: expect.objectContaining({ name: "a.clip" }) });
  });

  it("읽을 수 없는 파일은 빼고 까닭을 남긴다", () => {
    const plan = planStudioCanvasMultiFileDrop([file("책.cmc"), file("page1.clip", { size: 0 }), file("page2.clip")]);
    expect(plan.primaryImport?.files?.map(({ name }) => name)).toEqual(["책.cmc", "page2.clip"]);
    expect(plan.rejected.map(({ file: { name }, reason }) => [name, reason])).toEqual([["page1.clip", "empty-file"]]);
    expect(planStudioCanvasMultiFileDrop([file("page1.clip", { size: 0 }), file("page2.clip", { size: 0 })])).toMatchObject({ primaryImport: null, errorMessage: studioCanvasDropEmptyFileMessage() });
  });

  it("가져오기 핸들러에 모든 파일을 한 번에 넘긴다", () => {
    const interchange = vi.fn();
    const files = [new File(["x"], "책.cmc"), new File(["x"], "page1.clip")];
    runStudioCanvasDropImport({ kind: "import", target: "interchange", file: files[0]!, files }, { psd: vi.fn(), interchange, brushPack: vi.fn() }, {
      documentLocked: false, lockMessage: () => "", documentImportBusy: false, brushPackBusy: false, setError: vi.fn(),
    });
    expect(interchange.mock.calls[0]![0].target.files).toEqual(files);
  });

  it("놓은 폴더에 바로 든 작품의 파일만 읽는다", async () => {
    const entry = (name: string, isFile = true) => ({ name, isFile, isDirectory: !isFile, file: (resolve: (found: File) => void) => resolve(new File(["x"], name)) });
    const batches = [[entry("책.cmc"), entry("page1.clip")], [entry("page2.CLIP"), entry("메모.txt"), entry("backup.clip", false)], [entry("page3.clip")]];
    const folder = () => {
      const rest = [...batches];
      return { isDirectory: true, createReader: () => ({ readEntries: (resolve: (entries: unknown[]) => void) => resolve(rest.shift() ?? []) }) } as unknown as FileSystemDirectoryEntry;
    };
    expect((await readStudioDroppedClipWork([folder()])).map(({ name }) => name)).toEqual(["책.cmc", "page1.clip", "page2.CLIP", "page3.clip"]);
    expect(await readStudioDroppedClipWork([])).toEqual([]);
    const broken = { createReader: () => ({ readEntries: (_resolve: unknown, reject: (cause: Error) => void) => reject(new Error("권한 없음")) }) } as unknown as FileSystemDirectoryEntry;
    await expect(readStudioDroppedClipWork([broken])).rejects.toThrow("권한 없음");
  });

  it("놓은 것 가운데 폴더만 고른다", () => {
    const item = (entry: unknown) => ({ webkitGetAsEntry: () => entry }) as unknown as DataTransferItem;
    const directory = { isDirectory: true };
    expect(studioDroppedFolders([item(directory), item({ isDirectory: false }), item(null), {} as DataTransferItem])).toEqual([directory]);
    expect(studioDroppedFolders(null)).toEqual([]);
  });
});

describe("dispatchStudioCanvasFileDrop", () => {
  it("작업·3D 파일은 가져오기로, 프로젝트 백업과 크기 초과는 안내·오류로 처리하고 true 를 돌려준다", () => {
    const importDocument = vi.fn();
    const setError = vi.fn();
    const psd = new File(["x"], "cover.psd");
    const glb = new File(["x"], "bg.glb");

    expect(dispatchStudioCanvasFileDrop([psd], importDocument, setError)).toBe(true);
    expect(importDocument).toHaveBeenCalledWith({ kind: "import", target: "psd", file: psd });
    expect(setError).not.toHaveBeenCalled();

    expect(dispatchStudioCanvasFileDrop([glb], importDocument, setError)).toBe(true);
    expect(importDocument).toHaveBeenLastCalledWith({ kind: "import", target: "3d-scene", file: glb });

    expect(dispatchStudioCanvasFileDrop([new File(["x"], "backup.json")], importDocument, setError)).toBe(true);
    expect(importDocument).toHaveBeenCalledTimes(2);
    expect(setError).toHaveBeenCalledWith(studioCanvasDropProjectBackupGuide());

    expect(dispatchStudioCanvasFileDrop([new File([], "empty.vrm")], importDocument, setError)).toBe(true);
    expect(setError).toHaveBeenLastCalledWith(studioCanvasDropEmptyFileMessage());
  });

  it("이미지·알 수 없는 형식은 false 를 돌려 기존 이미지 드롭 경로에 맡긴다", () => {
    const importDocument = vi.fn();
    const setError = vi.fn();
    expect(dispatchStudioCanvasFileDrop([new File(["x"], "photo.png")], importDocument, setError)).toBe(false);
    expect(importDocument).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });
});

describe("사용자 문구", () => {
  it("모든 안내 문구가 비어 있지 않고 서로 다르다", () => {
    const messages = [
      studioCanvasDropProjectBackupGuide(),
      studioCanvasDropUnsupportedMessage(),
      studioCanvasDropImportBusyMessage(),
      studioCanvasDropImportStartFailure(),
      studioCanvasDropEmptyFileMessage(),
      studioCanvasDropMimeMismatchMessage(),
      studioCanvasDropTargetNotice("3d-scene"),
      studioCanvasDropTargetNotice("3d-character-vrm"),
      studioCanvasDropTargetNotice("3d-motion-vrma"),
    ];
    expect(messages.every((message) => message.trim().length > 0)).toBe(true);
    expect(new Set(messages).size).toBe(messages.length);
    // 받을 수 없는 파일 안내는 놓을 수 있는 종류를 구체적으로 알려 준다.
    expect(studioCanvasDropUnsupportedMessage()).toContain("PSD");
    expect(studioCanvasDropUnsupportedMessage()).toContain(".glb");
    expect(studioCanvasDropUnsupportedMessage()).toContain(".vrm");
  });
});

describe("끌어 오는 동안의 놓기 표시", () => {
  function dragEventOver(target: HTMLElement, items: Array<{ kind: string; type: string }>) {
    const preventDefault = vi.fn();
    const dataTransfer = { types: ["Files"], items, files: [], dropEffect: "" };
    const event = { currentTarget: target, clientX: 30, clientY: 40, relatedTarget: null, dataTransfer, preventDefault };
    return { event: event as unknown as Parameters<typeof handleStudioCanvasDragOver>[0], dataTransfer, preventDefault };
  }

  it("놓을 수 없는 파일은 놓기 전에 거절 상태를 데이터셋으로만 표시하고 놓기를 막는다", () => {
    const target = document.createElement("div");
    target.dataset.studioAssetDropActive = "true";
    target.style.setProperty("--studio-asset-drop-x", "10px");
    const { event, dataTransfer, preventDefault } = dragEventOver(target, [{ kind: "file", type: "application/pdf" }]);
    handleStudioCanvasDragOver(event);
    expect(preventDefault).toHaveBeenCalled();
    expect(dataTransfer.dropEffect).toBe("none");
    expect(target.dataset.studioAssetDropActive).toBe("reject");
    expect(target.style.getPropertyValue("--studio-asset-drop-x")).toBe("");
    handleStudioCanvasDragLeave(event as never);
    expect(target.dataset.studioAssetDropActive).toBeUndefined();
  });

  it("놓을 수 있는 파일은 복사 표시와 포인터 위치를 그대로 쓴다", () => {
    const target = document.createElement("div");
    const { event, dataTransfer } = dragEventOver(target, [{ kind: "file", type: "image/png" }]);
    handleStudioCanvasDragOver(event);
    expect(dataTransfer.dropEffect).toBe("copy");
    expect(target.dataset.studioAssetDropActive).toBe("true");
    expect(target.style.getPropertyValue("--studio-asset-drop-x")).toBe("30px");
  });

  it("files 없이 text/plain items만 있는 OBJ 드래그 오버도 캔버스에서 copy로 허용한다", () => {
    const target = document.createElement("div");
    const { event, dataTransfer, preventDefault } = dragEventOver(target, [
      { kind: "file", type: "text/plain;charset=utf-8" },
    ]);
    handleStudioCanvasDragOver(event);
    expect(preventDefault).toHaveBeenCalled();
    expect(dataTransfer.dropEffect).toBe("copy");
    expect(target.dataset.studioAssetDropActive).toBe("true");
  });

  it("거절 안내의 형식 목록은 실제 지원 확장자에서 만든다", () => {
    const hint = studioCanvasDropRejectHint();
    expect(hint).toContain("놓을 수 없어요");
    for (const ext of ["PSD", "ORA", "CBZ", "WILL", "CLIP", "GLB", "GLTF", "OBJ", "SKP", "VRM", "VRMA"]) {
      expect(hint).toContain(ext);
    }
    // 목록에 있는 형식은 실제로 받아 준다.
    expect(classifyStudioCanvasDropFile(file("a.clip")).importTarget).toBe("interchange");
    expect(classifyStudioCanvasDropFile(file("a.skp")).category).toBe("3d-scene");
  });
});

describe("여러 이미지를 함께 놓기", () => {
  const images = ["a.png", "b.png", "c.png"].map((name) => new File([name], name, { type: "image/png" }));

  async function drop({ broken, changedAfter, accept = true }: { broken?: string; changedAfter?: string; accept?: boolean } = {}) {
    let changed = false;
    const commits: string[][] = [];
    const setNotice = vi.fn();
    const setError = vi.fn();
    await placeStudioCanvasDroppedImages(images, 0, { x: 100, y: 200 }, {
      loadImage: async ({ name }) => {
        if (name === broken) throw new Error(`${name} 을 읽지 못했어요.`);
        if (name === changedAfter) changed = true;
        return { src: name, width: 10, height: 10 };
      },
      isScopeCurrent: () => !changed,
      placeAll: (dropped) => {
        // 무엇이든 넣으면 원고가 바뀐 것으로 센다.
        changed = true;
        commits.push(dropped.map(({ loaded, point }) => `${loaded.src} ${point.x},${point.y}`));
        return accept;
      },
      setNotice, setError, fallbackErrorMessage: "이미지를 추가하지 못했어요.",
    });
    return { commits, notice: setNotice.mock.calls.flat(), error: setError.mock.calls.flat() };
  }

  it("첫 장 때문에 나머지가 취소되지 않게 모두 한 번에 넣는다", async () => {
    expect(await drop()).toEqual({
      commits: [["a.png 100,200", "b.png 124,224", "c.png 148,248"]],
      notice: [studioCanvasDropMultiImageNotice(3)],
      error: [],
    });
  });

  it("한 장을 읽지 못해도 나머지는 넣고 까닭을 알린다", async () => {
    expect(await drop({ broken: "b.png" })).toEqual({
      commits: [["a.png 100,200", "c.png 124,224"]],
      notice: [],
      error: ["b.png 을 읽지 못했어요."],
    });
  });

  it("읽는 사이 원고가 달라지면 한 장도 넣지 않는다", async () => {
    expect(await drop({ changedAfter: "b.png" })).toEqual({ commits: [], notice: [], error: [] });
  });

  it("원고가 받지 않으면 놓았다고 알리지 않는다", async () => {
    expect((await drop({ accept: false })).notice).toEqual([]);
  });
});
