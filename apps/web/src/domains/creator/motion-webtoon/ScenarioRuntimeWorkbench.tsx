import { useLayoutEffect, useRef, useState, type JSX } from "react";
import {
  exportComfyUiContiWorkflowJson,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";

import {
  scenarioCutInputFingerprint,
  scenarioSceneInputFingerprint,
  scenarioShotInputFingerprint,
} from "./scenario-runtime-identity";
import { ScenarioRuntimeBindingBar } from "./ScenarioRuntimeBindingBar";
import {
  executeLiveComfyContiRender,
  executeLiveLlmCompletion,
  executeLiveT2vShotRender,
  loadSavedScenarioRuntimeConfig,
  probeScenarioEndpoint,
  saveScenarioRuntimeConfig,
  type ScenarioEndpointProbeState,
  type ScenarioRuntimeConfig,
  type ScenarioRuntimeRole,
  type ScenarioRuntimeTokens,
} from "./scenario-runtime-endpoint-client";

export interface ScenarioRenderedImage {
  readonly dataUrl: string;
  readonly sceneFingerprint: string;
}
export interface ScenarioRenderedVideo {
  readonly url: string;
  readonly sceneFingerprint: string;
}
interface Props {
  readonly actorId: string | null;
  readonly graph: ScenarioNodeGraphDocument;
  readonly selectedSceneNumber: number;
  readonly tone: ToneStyleProfile;
  readonly onEdit: (graph: ScenarioNodeGraphDocument) => boolean;
  readonly onImages: (
    projectId: string,
    images: Readonly<Record<string, ScenarioRenderedImage>>
  ) => void;
  readonly onVideos?: (
    projectId: string,
    videos: Readonly<Record<string, ScenarioRenderedVideo>>
  ) => void;
  readonly onApplied?: (tab: "writer" | "conti" | "director") => void;
}
interface ComfyReceipt {
  readonly projectId: string;
  readonly sceneId: string;
  readonly cutId: string;
  readonly sceneFingerprint: string;
  readonly baseUrl: string;
  readonly token: string;
  readonly workflowJson: string;
  readonly checkpoint: string;
  readonly promptId: string | null;
}
const initialProbe = (): ScenarioEndpointProbeState => ({
  status: "idle",
  latencyMs: null,
  models: [],
  messageKo: "아직 연결을 확인하지 않았어요.",
});
const BUTTON =
  "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function ScenarioRuntimeWorkbench(props: Props): JSX.Element {
  const [config, setConfig] = useState(() =>
    loadSavedScenarioRuntimeConfig(props.actorId)
  );
  const [tokens, setTokens] = useState<ScenarioRuntimeTokens>({
    comfyToken: "",
    llmToken: "",
    t2vToken: "",
  });
  const [probes, setProbes] = useState({
    comfyui: initialProbe(),
    llm: initialProbe(),
    t2v: initialProbe(),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [textResult, setTextResult] = useState("");
  const [videos, setVideos] = useState<
    readonly {
      id: string;
      title: string;
      url: string;
      bytes: number;
      contentType: string;
    }[]
  >([]);
  const [images, setImages] = useState<Readonly<Record<string, string>>>({});
  const appliedImages = useRef<Readonly<Record<string, ScenarioRenderedImage>>>(
    {}
  );
  const appliedVideos = useRef<Readonly<Record<string, ScenarioRenderedVideo>>>(
    {}
  );
  const [receipt, setReceipt] = useState<ComfyReceipt | null>(null);
  const receiptRef = useRef<ComfyReceipt | null>(null);
  const current = useRef(props);
  current.current = props;
  const pending = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const mediaUrls = useRef(new Set<string>());
  useLayoutEffect(() => {
    alive.current = true;
    const urls = mediaUrls.current;
    return () => {
      alive.current = false;
      pending.current?.abort();
      pending.current = null;
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);
  const valid = (controller: AbortController): boolean =>
    alive.current &&
    pending.current === controller &&
    !controller.signal.aborted;
  const remember = (next: ComfyReceipt | null): void => {
    receiptRef.current = next;
    setReceipt(next);
  };
  const run = async (
    label: string,
    work: (controller: AbortController) => Promise<void>
  ): Promise<void> => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(label);
    setError("");
    setMessage("");
    try {
      await work(controller);
    } catch (cause) {
      if (valid(controller))
        setError(
          cause instanceof Error || cause instanceof DOMException
            ? cause.message
            : "생성 요청을 처리하지 못했어요."
        );
    } finally {
      if (alive.current && pending.current === controller) {
        pending.current = null;
        setBusy(null);
      }
    }
  };
  const cancel = (): void => {
    pending.current?.abort();
    pending.current = null;
    setBusy(null);
    setMessage(
      "브라우저 요청을 중단했어요. 이미 접수된 서버 작업은 계속될 수 있으며 ComfyUI는 같은 작업 번호로 다시 확인할 수 있어요."
    );
  };
  const changeConfig = (patch: Partial<ScenarioRuntimeConfig>): void => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveScenarioRuntimeConfig(next, props.actorId);
  };
  const probe = async (
    role: ScenarioRuntimeRole,
    controller: AbortController
  ): Promise<void> => {
    if (!valid(controller)) return;
    const url =
      role === "comfyui"
        ? config.comfyUiUrl
        : role === "llm"
        ? config.llmBaseUrl
        : config.t2vBaseUrl;
    if (role === "llm" && !url.trim()) {
      if (valid(controller))
        setProbes((value) => ({
          ...value,
          llm: {
            ...initialProbe(),
            messageKo:
              "통합 AI 설정의 허용된 텍스트 경로를 사용해요. 연결 점검은 해당 설정에서 할 수 있어요.",
          },
        }));
      return;
    }
    setProbes((value) => ({
      ...value,
      [role]: { ...value[role], status: "checking" },
    }));
    const token =
      role === "comfyui"
        ? tokens.comfyToken
        : role === "llm"
        ? tokens.llmToken
        : tokens.t2vToken;
    const result = await probeScenarioEndpoint(
      role,
      url,
      token,
      undefined,
      controller.signal
    );
    if (valid(controller)) {
      setProbes((value) => ({ ...value, [role]: result }));
      const firstModel = result.models[0];
      if (firstModel)
        setConfig((value) => {
          const next =
            role === "comfyui" && !value.comfyCheckpoint
              ? { ...value, comfyCheckpoint: firstModel }
              : role === "llm" && !value.llmModel
              ? { ...value, llmModel: firstModel }
              : value;
          if (next !== value) saveScenarioRuntimeConfig(next, props.actorId);
          return next;
        });
    }
  };
  const runLlm = (): void => {
    void run("LLM 본문 생성", async (controller) => {
      const scene = props.graph.scenes.find(
        (item) => item.sceneNumber === props.selectedSceneNumber
      );
      if (!scene) throw new Error("생성할 씬을 선택해 주세요.");
      const fingerprint = scenarioSceneInputFingerprint(props.graph, scene);
      const result = await executeLiveLlmCompletion({
        baseUrl: config.llmBaseUrl,
        model: config.llmModel,
        bearerToken: tokens.llmToken,
        signal: controller.signal,
        systemPrompt: `시나리오를 소설 비트로 작성한다. 대사와 사건을 보존한다. 문체 프로필: ${JSON.stringify(
          props.tone
        )}`,
        userPrompt: JSON.stringify({
          title: props.graph.title,
          worldSetting: props.graph.worldSetting,
          scene,
        }),
      });
      if (!valid(controller)) return;
      if (!result.ok) throw new Error(result.reasonKo);
      setTextResult(result.text);
      const graph = current.current.graph;
      if (
        graph.projectId !== props.graph.projectId ||
        (() => {
          const fresh = graph.scenes.find((item) => item.id === scene.id);
          return (
            !fresh ||
            scenarioSceneInputFingerprint(graph, fresh) !== fingerprint ||
            graph.title !== props.graph.title ||
            JSON.stringify(current.current.tone) !== JSON.stringify(props.tone)
          );
        })()
      ) {
        setMessage(
          "요청 후 씬이 바뀌어 생성 본문을 별도로 보관했어요. 아래 결과에서 복사할 수 있어요."
        );
        return;
      }
      const applied = current.current.onEdit({
        ...graph,
        scenes: graph.scenes.map((item) =>
          item.id !== scene.id
            ? item
            : {
                ...item,
                beats: item.beats.map((beat, index) =>
                  index === 0
                    ? {
                        ...beat,
                        generatedProse: result.text,
                        toneProfileId: props.tone.id,
                      }
                    : beat
                ),
              }
        ),
      });
      if (applied) {
        setMessage(`씬 #${scene.sceneNumber}에 실제 LLM 본문을 적용했어요.`);
        current.current.onApplied?.("writer");
      }
    });
  };
  const runComfy = (): void => {
    void run("ComfyUI 작업 확인", async (controller) => {
      let active = receiptRef.current;
      if (active && !active.promptId)
        throw new Error(
          "이전 제출의 접수 여부를 확인하지 못했어요. 서버 대기열을 확인한 뒤 새 요청을 허용해 주세요."
        );
      if (!active) {
        const scene = props.graph.scenes.find(
          (item) => item.sceneNumber === props.selectedSceneNumber
        );
        const cut = scene?.cuts[0];
        if (!scene || !cut)
          throw new Error("렌더링할 콘티 컷을 선택해 주세요.");
        active = {
          projectId: props.graph.projectId,
          sceneId: scene.id,
          cutId: cut.id,
          sceneFingerprint: scenarioCutInputFingerprint(
            props.graph,
            scene,
            cut
          ),
          baseUrl: config.comfyUiUrl,
          token: tokens.comfyToken,
          workflowJson: exportComfyUiContiWorkflowJson(props.graph, cut.id),
          checkpoint: config.comfyCheckpoint,
          promptId: null,
        };
        remember(active);
      }
      const operation = active;
      const result = await executeLiveComfyContiRender({
        comfyUiUrl: operation.baseUrl,
        bearerToken: operation.token,
        workflowJson: operation.workflowJson,
        checkpointOverride: operation.checkpoint,
        ...(operation.promptId ? { resumePromptId: operation.promptId } : {}),
        signal: controller.signal,
        onPromptAccepted: (promptId) => {
          if (valid(controller)) remember({ ...operation, promptId });
        },
      });
      if (!valid(controller)) return;
      if (!result.ok) {
        if (result.promptId)
          remember({ ...operation, promptId: result.promptId });
        else if (!result.submitted) remember(null);
        throw new Error(result.reasonKo);
      }
      if (result.status === "pending") {
        remember({ ...operation, promptId: result.promptId });
        setMessage(
          "ComfyUI가 작업 중이에요. 같은 작업 번호로 다시 조회하면 새 생성을 제출하지 않아요."
        );
        return;
      }
      if (
        Object.values({
          ...images,
          [operation.cutId]: result.imageDataUrl,
        }).reduce((total, value) => total + value.length, 0) > 64_000_000
      )
        throw new Error(
          "결과 보관 한도에 도달했어요. 기존 이미지를 다운로드한 뒤 닫고 같은 작업을 다시 조회해 주세요."
        );
      const graph = current.current.graph;
      if (
        graph.projectId !== operation.projectId ||
        (() => {
          const fresh = graph.scenes.find(
            (item) => item.id === operation.sceneId
          );
          const cut = fresh?.cuts.find((item) => item.id === operation.cutId);
          return (
            !fresh ||
            !cut ||
            scenarioCutInputFingerprint(graph, fresh, cut) !==
              operation.sceneFingerprint
          );
        })()
      ) {
        setMessage(
          "요청 후 씬이 바뀌어 현재 콘티를 덮어쓰지 않았어요. 결과 이미지는 아래에서 다운로드할 수 있어요."
        );
      } else {
        const next = {
          ...appliedImages.current,
          [operation.cutId]: {
            dataUrl: result.imageDataUrl,
            sceneFingerprint: operation.sceneFingerprint,
          },
        };
        appliedImages.current = next;
        current.current.onImages(graph.projectId, next);
        current.current.onApplied?.("conti");
        setMessage(
          "검증한 ComfyUI 이미지를 콘티와 모션 타임라인 연결에 적용했어요."
        );
      }
      setImages((value) => ({
        ...value,
        [operation.cutId]: result.imageDataUrl,
      }));
      remember(null);
    });
  };
  const runVideo = (): void => {
    void run("디렉터 영상 생성", async (controller) => {
      if (
        videos.length >= 4 ||
        videos.reduce((total, video) => total + video.bytes, 0) > 64_000_000
      )
        throw new Error(
          "보관한 영상을 다운로드한 뒤 닫으면 새 영상을 생성할 수 있어요."
        );
      const scene = props.graph.scenes.find(
        (item) => item.sceneNumber === props.selectedSceneNumber
      );
      const shot = scene?.shots[0];
      const take = shot?.retakes[shot.activeRetakeIndex];
      if (!scene || !shot || !take)
        throw new Error("생성할 샷 계획을 선택해 주세요.");
      const fingerprint = scenarioShotInputFingerprint(
        props.graph,
        scene,
        shot,
        take
      );
      const result = await executeLiveT2vShotRender({
        t2vBaseUrl: config.t2vBaseUrl,
        bearerToken: tokens.t2vToken,
        prompt: take.videoPrompt,
        seed: take.seed,
        durationSec: take.durationSec,
        signal: controller.signal,
      });
      if (!result.ok) {
        if (valid(controller)) throw new Error(result.reasonKo);
        return;
      }
      if (!valid(controller)) {
        URL.revokeObjectURL(result.videoObjectUrl);
        return;
      }
      mediaUrls.current.add(result.videoObjectUrl);
      setVideos((items) => [
        ...items,
        {
          id: crypto.randomUUID(),
          title: `씬 ${scene?.sceneNumber ?? ""} · 테이크 ${
            take.versionIndex + 1
          }`,
          url: result.videoObjectUrl,
          bytes: result.byteLength,
          contentType: result.contentType,
        },
      ]);
      const graph = current.current.graph;
      const fresh = graph.scenes.find((item) => item.id === scene.id);
      const freshShot = fresh?.shots.find((item) => item.id === shot.id);
      const freshTake = freshShot?.retakes.find(
        (item) => item.versionIndex === take.versionIndex
      );
      if (
        graph.projectId === props.graph.projectId &&
        fresh &&
        freshShot &&
        freshTake &&
        scenarioShotInputFingerprint(graph, fresh, freshShot, freshTake) ===
          fingerprint
      ) {
        const next = {
          ...appliedVideos.current,
          [`${shot.id}:r${take.versionIndex}`]: {
            url: result.videoObjectUrl,
            sceneFingerprint: fingerprint,
          },
        };
        appliedVideos.current = next;
        current.current.onVideos?.(graph.projectId, next);
        current.current.onApplied?.("director");
        setMessage(
          "첫 화면까지 재생 확인한 영상을 해당 디렉터 샷에 연결했어요. 영상은 이 탭에서 미리보고 다운로드할 수 있어요."
        );
      } else
        setMessage(
          "요청 후 씬이 바뀌어 현재 디렉터 샷에는 적용하지 않았어요. 아래에서 생성 영상을 다운로드할 수 있어요."
        );
    });
  };

  return (
    <section className="space-y-3" aria-label="개인 추론 서버 실행">
      <fieldset disabled={busy !== null} className="min-w-0 space-y-3">
        <ScenarioRuntimeBindingBar
          config={config}
          probes={probes}
          busyAction={busy}
          selectedSceneNumber={props.selectedSceneNumber}
          onChangeConfig={changeConfig}
          onProbeRole={(role) => {
            void run("연결 확인", (controller) => probe(role, controller));
          }}
          onProbeAll={() => {
            void run("연결 확인", async (controller) => {
              for (const role of ["comfyui", "llm", "t2v"] as const)
                await probe(role, controller);
            });
          }}
          onRunLiveLlmBeats={runLlm}
          onRunLiveComfyCut={runComfy}
          onRunLiveT2vShot={runVideo}
        />
        <details className="rounded-xl border border-line p-3">
          <summary className="min-h-11 cursor-pointer text-xs font-semibold">
            직접 연결 인증 토큰 (현재 탭에서만 사용)
          </summary>
          <div className="grid gap-3 md:grid-cols-3">
            {(
              [
                ["comfyToken", "ComfyUI"],
                ["llmToken", "LLM"],
                ["t2vToken", "T2V"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="grid gap-1 text-xs">
                {label} 토큰
                <input
                  type="password"
                  autoComplete="off"
                  value={tokens[key]}
                  onChange={(event) =>
                    setTokens((value) => ({
                      ...value,
                      [key]: event.target.value,
                    }))
                  }
                  className="min-h-11 min-w-0 rounded-lg border border-line bg-card px-3 text-fg"
                />
              </label>
            ))}
          </div>
        </details>
      </fieldset>
      {busy ? (
        <button type="button" className={BUTTON} onClick={cancel}>
          {busy} · 요청 취소
        </button>
      ) : null}
      {receipt ? (
        <div className="rounded-xl bg-panel p-3 text-xs">
          <p>
            {receipt.promptId
              ? `작업 ${receipt.promptId}를 보관했어요. ComfyUI 버튼으로 같은 작업을 다시 조회할 수 있어요.`
              : "제출 결과가 확정되지 않았어요. 중복 생성을 막기 위해 재제출을 보류했어요."}
          </p>
          {!busy ? (
            <button
              type="button"
              className={BUTTON}
              onClick={() => remember(null)}
            >
              서버 대기열을 확인했고 이 영수증 닫기
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-xl bg-bad/15 p-3 text-xs text-bad">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="rounded-xl bg-panel p-3 text-xs text-fg-2">
          {message}
        </p>
      ) : null}
      {textResult ? (
        <label className="grid gap-1 text-xs">
          생성된 본문 보관
          <textarea
            readOnly
            value={textResult}
            rows={5}
            className="w-full rounded-xl border border-line bg-card p-3 text-fg"
          />
        </label>
      ) : null}
      {Object.entries(images).length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(images).map(([cutId, url]) => (
            <figure key={cutId} className="min-w-0 rounded-xl bg-panel p-3">
              <img
                src={url}
                alt={`${cutId} 실제 생성 콘티`}
                className="max-h-60 w-full rounded-lg object-contain"
              />
              <figcaption>
                <a
                  href={url}
                  download={`${cutId}-conti.${
                    url.startsWith("data:image/jpeg;")
                      ? "jpg"
                      : url.startsWith("data:image/webp;")
                      ? "webp"
                      : "png"
                  }`}
                  className="inline-flex min-h-11 items-center text-xs font-semibold text-accent"
                >
                  이미지 다운로드
                </a>
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => {
                    setImages((value) =>
                      Object.fromEntries(
                        Object.entries(value).filter(([id]) => id !== cutId)
                      )
                    );
                    appliedImages.current = Object.fromEntries(
                      Object.entries(appliedImages.current).filter(
                        ([id]) => id !== cutId
                      )
                    );
                    props.onImages(
                      props.graph.projectId,
                      appliedImages.current
                    );
                  }}
                >
                  다운로드한 결과 닫기
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : null}
      {videos.map((video) => (
        <div key={video.id} className="rounded-xl bg-panel p-3">
          <p className="mb-2 text-xs font-semibold">{video.title}</p>
          <video
            src={video.url}
            muted
            controls
            playsInline
            preload="metadata"
            aria-label={`${video.title} 생성 영상`}
            className="max-h-80 w-full rounded-lg"
          />
          <a
            href={video.url}
            download={`director-shot-${video.id}.${
              video.contentType === "video/webm" ? "webm" : "mp4"
            }`}
            className="inline-flex min-h-11 items-center text-xs font-semibold text-accent"
          >
            영상 다운로드
          </a>
          <button
            type="button"
            className={BUTTON}
            onClick={() => {
              appliedVideos.current = Object.fromEntries(
                Object.entries(appliedVideos.current).filter(
                  ([, item]) => item.url !== video.url
                )
              );
              props.onVideos?.(props.graph.projectId, appliedVideos.current);
              URL.revokeObjectURL(video.url);
              mediaUrls.current.delete(video.url);
              setVideos((items) =>
                items.filter((item) => item.id !== video.id)
              );
            }}
          >
            다운로드한 영상 닫기
          </button>
        </div>
      ))}
    </section>
  );
}
