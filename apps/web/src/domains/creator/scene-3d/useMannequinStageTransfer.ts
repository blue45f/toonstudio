import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { toast } from "@/shared/lib/toast-store";
import type { Studio3dQuickPoseHandle } from "./poser/studio-mannequin-poser-contracts";
import {
  mannequinStageDestination, offerMannequinStage, posedStageFigures, releaseMannequinStage,
} from "./studio-mannequin-stage-handoff";

export function useMannequinStageTransfer(
  handle: RefObject<Studio3dQuickPoseHandle | null>, href: string | null, owner: string | null,
  ready: boolean, text: (ko: string, en: string) => string,
) {
  const navigate = useNavigate();
  const pending = useRef<symbol | null>(null);
  // 다른 원고를 거쳐 돌아와도 취소한 전송의 진행 표시를 이어받지 않는다.
  const selection = useMemo(() => ({ owner, href }), [owner, href]);
  const [work, setWork] = useState<typeof selection | null>(null);
  const working = work === selection;
  useLayoutEffect(() => () => { pending.current = null; }, [selection]);
  async function open() {
    if (pending.current) return;
    const destination = href && mannequinStageDestination(href);
    if (!destination) {
      toast(text("넣을 곳에서 원고를 먼저 선택해 주세요.", "Select a manuscript under Where it goes first."), { tone: "error" });
      return;
    }
    const operation = Symbol();
    pending.current = operation;
    const current = () => pending.current === operation && getAuthUserId() === owner;
    try {
      const source = ready && current() ? handle.current?.readStageFigures?.() : undefined;
      if (source === undefined) {
        toast(text("포즈와 계정 정보를 준비하고 있어요. 잠시 후 다시 시도해 주세요.", "Wait for the pose and account to load, then try again."), { tone: "error" });
        return;
      }
      if (!source) {
        toast(text("데생 인형의 포즈만 함께 옮길 수 있어요. 외부 모델은 3D 장면에서 직접 불러오세요.",
          "Only drawing figures transfer with their poses. Import other models in the 3D scene."), { tone: "error" });
        return;
      }
      const stillSelected = () => {
        if (!current() || !handle.current) return false;
        if (source.isCurrent()) return true;
        toast(text("포즈가 바뀌었어요. 현재 인형을 확인하고 다시 옮겨 주세요.",
          "The pose changed. Check the current figure and try again."), { tone: "error" });
        return false;
      };
      setWork(selection);
      const { buildMannequinStageModel } = await import("./studio-mannequin-stage-model");
      if (!stillSelected()) return;
      const bodies = await Promise.all(source.bodies.map(({ meshes, figure }) => buildMannequinStageModel(meshes, source.palette, figure)));
      if (!stillSelected()) return;
      const handoff = {
        ...posedStageFigures(bodies, source.view), id: crypto.randomUUID(), owner, target: destination.target,
      };
      offerMannequinStage(handoff);
      try {
        await navigate(destination.href, { state: { poseStageId: handoff.id } });
      } catch (error) {
        releaseMannequinStage(handoff);
        throw error;
      }
    } catch {
      if (current()) toast(text("포즈를 옮기지 못했어요. 인형이 보이면 다시 시도해 주세요.",
        "Could not transfer the pose. Try again when the figure is visible."), { tone: "error" });
    } finally {
      if (pending.current === operation) {
        pending.current = null;
        setWork(null);
      }
    }
  }
  return { working, open };
}
