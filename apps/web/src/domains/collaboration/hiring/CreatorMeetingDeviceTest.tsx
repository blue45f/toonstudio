import { useCallback, useEffect, useRef, useState } from "react";

import { collabButton, collabInput } from "../collaboration-ui";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "../collaboration-account-status-i18n";

const pageIsHidden = () => document.visibilityState === "hidden";

type DeviceStatusKind = "off" | "waiting" | "timeout" | "checking" | "failed";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export interface DeviceTestProps {
  /** 이미 바깥 토글이 있을 때(예: 광장 대화 탭) 중첩 `<details>` 없이 바로 조작을 연다. */
  readonly inline?: boolean;
}

export function DeviceTest({ inline = false }: DeviceTestProps = {}) {
  const t = useT();
  const bt = useBilingual("CreatorMeetingDeviceTest");
  const generation = useRef(0);
  const pending = useRef<object | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const mounted = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [statusKind, setStatusKind] = useState<DeviceStatusKind>("off");
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"both" | "audio" | "video">("both");

  const stop = useCallback((nextStatus: DeviceStatusKind = "off") => {
    generation.current++;
    clearTimeout(timer.current); timer.current = undefined;
    stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null;
    if (video.current) video.current.srcObject = null;
    if (mounted.current) {
      setActiveStream(null);
      setStatusKind(nextStatus);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const hidden = () => { if (pageIsHidden()) stop(); };
    const pagehide = () => stop();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", pagehide);
    return () => {
      mounted.current = false; stop();
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", pagehide);
    };
  }, [stop]);

  useEffect(() => {
    if (video.current) {
      video.current.srcObject = mode === "audio" ? null : activeStream;
    }
  }, [activeStream, mode]);

  async function test() {
    if (pending.current || pageIsHidden()) return;
    stop();
    const token = {}; pending.current = token;
    const current = generation.current;
    setBusy(true); setStatusKind("waiting");
    timer.current = setTimeout(() => stop("timeout"), 30000);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("unavailable");
      const captured = await navigator.mediaDevices.getUserMedia({ audio: mode !== "video", video: mode !== "audio" });
      if (!mounted.current || current !== generation.current || pageIsHidden()) {
        captured.getTracks().forEach((track) => track.stop()); return;
      }
      clearTimeout(timer.current);
      stream.current = captured;
      setActiveStream(captured);
      if (video.current) video.current.srcObject = mode === "audio" ? null : captured;
      setStatusKind("checking");
      timer.current = setTimeout(() => stop(), 30000);
    } catch {
      if (mounted.current && current === generation.current) {
        clearTimeout(timer.current); timer.current = undefined;
        setStatusKind("failed");
      }
    } finally {
      if (pending.current === token) { pending.current = null; if (mounted.current) setBusy(false); }
    }
  }

  const statusText =
    statusKind === "waiting"
      ? bt("브라우저의 장치 권한 응답을 기다리고 있어요.", "Waiting for browser device permission.")
      : statusKind === "timeout"
        ? bt("장치 권한 응답이 없어 테스트를 중지했어요. 브라우저 권한 창에서 허용 또는 차단을 선택해 주세요.", "Stopped the test because permission took too long. Allow or block in the browser prompt.")
        : statusKind === "checking"
          ? t("collaboration.meetingDevice.checkingLocal", bt("이 기기에서만 확인 중 · 30초 뒤 자동 종료", "Checking on this device only · stops automatically in 30s"))
          : statusKind === "failed"
            ? t("collaboration.meetingDevice.openFailed", bt("장치를 열지 못했어요. 브라우저 권한과 장치 연결을 확인해 주세요.", "Couldn't open the device. Check browser permission and connection."))
            : bt("꺼짐", "Off");

  const showVideo = mode !== "audio" && (activeStream !== null || (busy && statusKind === "checking"));
  const selectClass = `${collabInput} min-h-11 [word-break:keep-all] ${FOCUS_RING}`.trim();
  const buttonClass = `${collabButton} min-h-11 [word-break:keep-all] ${FOCUS_RING}`.trim();

  const body = (
    <>
      <p className="my-2 text-xs [word-break:keep-all]">{bt("버튼을 누를 때만 선택한 장치를 열어요. 전송·녹음하거나 테스트 소리를 재생하지 않아요. 창을 접거나 다른 탭으로 이동하면 장치를 꺼요.", "Opens the selected device only when you press start. Nothing is sent, recorded, or played back. Closing or switching tabs turns it off.")}</p>
      <label className="my-3 flex flex-wrap items-center gap-2 text-sm [word-break:keep-all]">{bt("테스트할 장치", "Device to test")}
        <select className={selectClass} disabled={busy} value={mode} onChange={(event) => { stop(); setMode(event.target.value as typeof mode); }}>
          <option value="both">{bt("마이크·카메라", "Mic & camera")}</option><option value="audio">{bt("마이크만", "Mic only")}</option><option value="video">{bt("카메라만", "Camera only")}</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={busy} onClick={() => { void test(); }}>{bt("장치 테스트 시작", "Start device test")}</button>
        <button type="button" className={buttonClass} onClick={() => stop()}>{bt("장치 끄기", "Turn off device")}</button>
      </div>
      {busy && <p className="my-2 text-xs [word-break:keep-all]">{bt("권한 창은 브라우저에서 닫아 주세요. 이전 권한 요청이 끝나기 전에는 중복 요청하지 않아요.", "Close any permission prompt in your browser. Duplicate requests wait for the current one.")}</p>}
      <p role="status" className="my-2 text-sm [word-break:keep-all]">{statusText}</p>
      {showVideo ? (
        <video ref={video} muted autoPlay playsInline className="max-h-48 w-full rounded-lg bg-scrim" aria-label={bt("내 기기 카메라 미리보기", "On-device camera preview")} />
      ) : null}
    </>
  );

  if (inline) {
    return <div data-testid="device-test-inline" className="[word-break:keep-all]">{body}</div>;
  }

  return (
    <details onToggle={(event) => { if (!event.currentTarget.open) stop(); }} className="[word-break:keep-all]">
      <summary className={`flex min-h-11 cursor-pointer items-center rounded-lg py-2 text-sm font-medium [word-break:keep-all] ${FOCUS_RING}`}>
        {bt("내 마이크·카메라 장치 확인", "Check local mic and camera")}
      </summary>
      {body}
    </details>
  );
}
