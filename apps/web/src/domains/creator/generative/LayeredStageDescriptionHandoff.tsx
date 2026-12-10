import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";
import { creativeJobScope } from "./creative-tools/creative-job-manager";
import { createCreativeJobStore, type CreativeJobSummary } from "./creative-tools/creative-job-store";

export interface LayeredStageDescriptionSource {
  readonly ownerId: string;
  readonly projectId: string;
  readonly documentIdentity: string;
  readonly isCurrent: () => boolean;
}

interface Props {
  readonly source: LayeredStageDescriptionSource;
  readonly disabled: boolean;
  readonly onUseDescription: (description: string) => string | undefined;
}

const savedJobs = createCreativeJobStore();
const readKey = () => loadStudioFalApiKey().trim();
const serverKey = () => "";
const BUTTON = "inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";

export default function LayeredStageDescriptionHandoff(props: Props) {
  const bt = useBilingual("LayeredStageDescriptionHandoff");
  const apiKey = useSyncExternalStore(subscribeStudioLoraConnection, readKey, serverKey);
  const keyScope = studioLoraAccountScope(apiKey, props.source.ownerId);
  if (!keyScope) return <p className="text-xs text-fg-2">{bt("설명을 저장할 때 사용한 Fal 연결이 필요해요.", "Connect the Fal key used to save the description.")}</p>;
  return <SavedDescriptions key={JSON.stringify([props.source.projectId, props.source.documentIdentity, keyScope])} {...props} apiKey={apiKey} />;
}

function SavedDescriptions({ source, disabled, onUseDescription, apiKey }: Props & { readonly apiKey: string }) {
  const bt = useBilingual("LayeredStageDescriptionHandoff");
  const { ownerId, projectId, isCurrent } = source;
  const [jobs, setJobs] = useState<readonly CreativeJobSummary[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [jobId, setJobId] = useState("");
  const [descriptions, setDescriptions] = useState<readonly string[] | null>(null);
  const [error, setError] = useState<string>();
  const lifetime = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const checkSource = useRef(isCurrent);
  useLayoutEffect(() => { checkSource.current = isCurrent; }, [isCurrent]);

  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const current = Object.assign(() => !controller.signal.aborted && readKey() === apiKey && checkSource.current(), { signal: controller.signal });
    async function loadJobs() {
      if (!current()) return;
      try {
        const results = await savedJobs.list(creativeJobScope(ownerId, projectId, apiKey), current);
        if (current()) setJobs(results.filter(job => job.operation === "visual-prompt" && job.state === "completed" && job.artifactCount > 0));
      } catch {
        if (current()) setListFailed(true);
      }
    }
    void loadJobs();
    return () => { controller.abort(); reading.current?.abort(); };
  }, [ownerId, projectId, apiKey]);

  async function openResult(id: string) {
    reading.current?.abort();
    setJobId(id);
    setDescriptions(null);
    setError(undefined);
    if (!jobs?.some(job => job.id === id)) return;
    const controller = new AbortController();
    reading.current = controller;
    const current = Object.assign(() => !controller.signal.aborted && readKey() === apiKey && checkSource.current(), { signal: controller.signal });
    if (!current()) return;
    try {
      const artifacts = await savedJobs.getArtifacts(creativeJobScope(ownerId, projectId, apiKey), id, current);
      if (!current()) return;
      const texts = await Promise.all(artifacts.filter(artifact => artifact.kind === "text").map(artifact => artifact.blob.text()));
      if (current()) setDescriptions([...new Set(texts.map(text => text.trim()).filter(Boolean))]);
    } catch {
      if (current()) setError(bt("저장한 설명을 읽지 못했어요. 선택을 바꾼 뒤 다시 열어 주세요.", "Could not read the saved result. Change the selection to try again."));
    }
  }

  return <div className="grid min-w-0 gap-2 rounded-xl border border-line p-2">
    {jobs?.length ? <label className="grid min-w-0 gap-1 text-xs text-fg-2">
      {bt("이 작품의 이미지 설명", "Image descriptions for this project")}
      <select value={jobId} disabled={disabled} onChange={event => void openResult(event.target.value)}
        className="min-h-11 min-w-0 rounded-xl border border-line bg-card px-2 text-fg">
        <option value="">{bt("저장한 결과 선택", "Choose a saved result")}</option>
        {jobs.map(job => <option key={job.id} value={job.id}>{new Date(job.createdAt).toLocaleString()}</option>)}
      </select>
    </label> : null}
    {(!jobs && !listFailed || jobId && !descriptions && !error)
      ? <p role="status" className="text-xs text-fg-2">{bt("저장한 설명을 읽는 중…", "Reading saved descriptions…")}</p> : null}
    {listFailed ? <p role="alert" className="text-xs text-fg">{bt("저장한 설명 목록을 읽지 못했어요. 닫았다가 다시 열어 주세요.", "Could not read saved descriptions. Close and reopen this list to retry.")}</p> : null}
    {jobs?.length === 0 ? <p className="text-xs text-fg-2">{bt("이 작품에 저장한 이미지 설명이 없어요.", "There are no saved image descriptions for this project.")}</p> : null}
    {descriptions?.length === 0 ? <p className="text-xs text-fg-2">{bt("이 결과에 사용할 설명이 없어요.", "This result has no description to use.")}</p> : null}
    {descriptions?.map(description => <div key={description} className="grid gap-2">
      <p className="whitespace-pre-wrap break-words text-xs text-fg">{description}</p>
      <button type="button" className={BUTTON} disabled={disabled} onClick={() => {
        if (disabled || lifetime.current?.signal.aborted || !checkSource.current() || readKey() !== apiKey) return;
        setError(onUseDescription(description));
      }}>{bt("지시문에 설명 추가", "Add description to instructions")}</button>
    </div>)}
    {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
  </div>;
}
