import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { IncomingGeneratedVideo } from "./GeneratedClipEditor";
import type { IncomingBoardImage } from "./creative-workspace/creative-board-handoff";
import { MotionProductionPanel } from "./MotionProductionPanel";
import { MotionWorkflowPanel } from "./MotionWorkflowPanel";
import type { MotionWorkflowRequest } from "./motion-workflow-editor";
import { MotionProductionRuntimeProvider } from "./motion-production-runtime";

interface Props {
  readonly ownerId: string;
  readonly projectId: string;
  readonly image: string | null;
  readonly onGenerated: (value: IncomingGeneratedVideo) => void;
  readonly onBoard?: (value: IncomingBoardImage) => void;
  readonly boardPending?: boolean;
  readonly preparation?: MotionWorkflowRequest & { readonly ownerId: string; readonly projectId: string };
}
type WorkspaceTab = "production" | "workflow";

/** 흐름의 준비 요청과 계정 키는 작품·계정 경계를 넘어 이어지지 않는다. */
export function MotionProductionWorkspace(props: Props) {
  return <MotionProductionRuntimeProvider ownerId={props.ownerId} projectId={props.projectId}><MotionProductionWorkspaceSession key={JSON.stringify([props.ownerId, props.projectId])} {...props} /></MotionProductionRuntimeProvider>;
}
function MotionProductionWorkspaceSession({ ownerId, projectId, image, onGenerated, onBoard, boardPending, preparation }: Props) {
  const t = useBilingual("studio.motion.workspace"); const id = useId();
  const [tab, setTab] = useState<WorkspaceTab>("production");
  const [request, setRequest] = useState<MotionWorkflowRequest>();
  const workbench = useRef<HTMLDivElement>(null);
  const tabButtons = useRef<Record<WorkspaceTab, HTMLButtonElement | null>>({ production: null, workflow: null });
  const focusPrepared = useRef(false);
  const consumedPreparations = useRef(new Set<string>());
  useEffect(() => {
    if (!preparation || preparation.ownerId !== ownerId || preparation.projectId !== projectId
      || consumedPreparations.current.has(preparation.id)) return;
    // 같은 외부 요청은 사용자의 수정이나 이후 흐름 준비를 덮어쓰지 않는다.
    consumedPreparations.current.add(preparation.id);
    focusPrepared.current = true;
    setRequest({ id: preparation.id, operation: preparation.operation, prompt: preparation.prompt });
    setTab("production");
  }, [ownerId, projectId, preparation]);
  useEffect(() => {
    if (!focusPrepared.current || tab !== "production") return;
    focusPrepared.current = false; workbench.current?.focus();
  }, [tab, request]);
  const navigate = (event: KeyboardEvent<HTMLButtonElement>, current: WorkspaceTab) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "production" : event.key === "End" ? "workflow" : current === "production" ? "workflow" : "production";
    setTab(next); tabButtons.current[next]?.focus();
  };
  return <div className="min-w-0 space-y-4 [word-break:keep-all]">
    <div role="tablist" aria-label={t("영상 제작 공간", "Motion production workspace")} className="grid min-w-0 grid-cols-2 gap-2">
      {(["production", "workflow"] as const).map((value) => <button key={value} type="button" role="tab" id={id + "-tab-" + value} aria-controls={id + "-panel-" + value} aria-selected={tab === value} tabIndex={tab === value ? 0 : -1} ref={(element) => { tabButtons.current[value] = element; }} onClick={() => setTab(value)} onKeyDown={(event) => navigate(event, value)} className={"min-h-11 min-w-11 rounded-xl border px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent " + (tab === value ? "border-accent bg-accent/10" : "border-line bg-card")}>
        {value === "production" ? t("바로 제작", "Create now") : t("제작 흐름", "Workflow")}
      </button>)}
    </div>
    <div ref={workbench} role="tabpanel" id={id + "-panel-production"} aria-labelledby={id + "-tab-production"} hidden={tab !== "production"} tabIndex={-1} className="min-w-0 rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
      <MotionProductionPanel ownerId={ownerId} projectId={projectId} image={image} onGenerated={onGenerated} onBoard={onBoard} boardPending={boardPending} workflowRequest={request} />
    </div>
    <div role="tabpanel" id={id + "-panel-workflow"} aria-labelledby={id + "-tab-workflow"} hidden={tab !== "workflow"} className="min-w-0">
      <MotionWorkflowPanel ownerId={ownerId} projectId={projectId} onGenerated={onGenerated} onPrepare={(next) => {
        focusPrepared.current = true; setRequest(next); setTab("production");
      }} />
    </div>
  </div>;
}
