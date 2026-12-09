import { useEffect, useId, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CameraChoices, CameraRange } from "./direction-camera-controls";
import { cameraBoxString, cameraClamp, cameraMovementBox, type CameraMovement, type CameraSceneKind } from "./direction-camera-model";
import { CameraFrame, CameraScene } from "./direction-camera-scene";

export function CameraMovementLab({ active }: { active: boolean }) {
  const t = useBilingual("learn.direction.cameraMovement");
  const [movement, setMovement] = useState<CameraMovement>("pan");
  const [scene, setScene] = useState<CameraSceneKind>("station");
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const progressRef = useRef(0);
  const id = useId();
  const box = cameraMovementBox(movement, progress);
  const movementNames: Record<CameraMovement, string> = {
    pan: t("팬 · 좌우로 보기", "Pan · look sideways"),
    tilt: t("틸트 · 위아래로 보기", "Tilt · look up and down"),
    "zoom-in": t("줌 인 · 가까이", "Zoom in · closer"),
    "zoom-out": t("줌 아웃 · 멀리", "Zoom out · farther"),
  };
  const seek = (value: number) => {
    const next = cameraClamp(value, 0, 100);
    progressRef.current = next;
    setProgress(next);
    setPlaying(false);
  };

  useEffect(() => {
    if (!active) setPlaying(false);
  }, [active]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setReducedMotion(media.matches); setPlaying(false); };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const stop = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener("visibilitychange", stop);
    return () => document.removeEventListener("visibilitychange", stop);
  }, []);
  useEffect(() => {
    if (!playing || !active || reducedMotion) return;
    let previous: number | null = null;
    let frame = 0;
    const advance = (now: number) => {
      const delta = previous === null ? 0 : Math.min(100, Math.max(0, now - previous));
      previous = now;
      const next = cameraClamp(progressRef.current + delta / 50, 0, 100);
      progressRef.current = next;
      setProgress(next);
      if (next === 100) setPlaying(false);
      else frame = window.requestAnimationFrame(advance);
    };
    frame = window.requestAnimationFrame(advance);
    return () => window.cancelAnimationFrame(frame);
  }, [active, playing, reducedMotion]);

  return <section className="direction-camera-movement" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>{t("카메라를 움직이면 정보의 순서가 바뀌어요", "Camera movement changes the order of information")}</h3>
    <CameraChoices label={t("카메라 움직임", "Camera movement")} value={movement} onChange={(value) => { setMovement(value); seek(0); }} choices={([
      "pan", "tilt", "zoom-in", "zoom-out",
    ] as const).map((value) => ({ value, label: movementNames[value] }))} />
    <CameraChoices label={t("연습 장면", "Practice scene")} value={scene} onChange={setScene} choices={[
      { value: "station", label: t("기차역", "Station") },
      { value: "garden", label: t("정원", "Garden") },
      { value: "room", label: t("작업실", "Workroom") },
    ]} />
    <div className="direction-camera-movement-views">
      <figure>
        <CameraFrame title={t("움직이는 카메라의 화면", "Moving camera frame")} description={`${movementNames[movement]}, ${Math.round(progress)}%`} viewBox={cameraBoxString(box)} scene={scene} />
        <figcaption>{movementNames[movement]} · {Math.round(progress)}%</figcaption>
      </figure>
      <figure>
        <svg className="direction-camera-frame" role="img" aria-labelledby={`${id}-overview`} viewBox="0 0 640 400">
          <title id={`${id}-overview`}>{t("전체 장면에서 현재 화면의 위치", "Current frame within the full scene")}</title>
          <CameraScene scene={scene} />
          <rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill="none" stroke="var(--color-accent)" strokeWidth="7" strokeDasharray="14 8" />
        </svg>
        <figcaption>{t("점선 안이 현재 보이는 범위예요", "The dashed box is the visible area")}</figcaption>
      </figure>
    </div>
    <CameraRange label={t("카메라 재생 위치", "Camera playback position")} value={progress} onChange={seek} />
    <div className="direction-camera-actions">
      <button type="button" disabled={reducedMotion || !active} onClick={() => {
        if (progressRef.current >= 100) { progressRef.current = 0; setProgress(0); }
        setPlaying((value) => !value);
      }}>{playing ? t("일시정지", "Pause") : t("움직임 재생", "Play movement")}</button>
      <button type="button" onClick={() => seek(0)}>{t("처음으로", "Reset")}</button>
      <button type="button" onClick={() => seek(50)}>{t("중간 보기", "Show midpoint")}</button>
      <button type="button" onClick={() => seek(100)}>{t("마지막 보기", "Show ending")}</button>
    </div>
    <p className="direction-camera-note">{reducedMotion
      ? t("동작 줄이기 설정에 따라 자동 움직임을 껐어요. 슬라이더와 단계 버튼으로 같은 변화를 확인하세요.", "Motion is disabled by your reduced-motion preference. Use the slider or stage buttons to inspect the same changes.")
      : t("재생을 누를 때만 움직여요. 팬·틸트는 시선의 방향, 줌은 화면에 담는 범위를 바꾸는 학습용 모형이에요.", "Animation starts only when you press play. This learning model changes the viewing direction for pan and tilt, and the framed area for zoom.")}</p>
  </section>;
}
