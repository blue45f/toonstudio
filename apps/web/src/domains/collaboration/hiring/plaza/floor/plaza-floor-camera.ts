/**
 * 세로형 따라가기 카메라(세로만). 가로형·한눈 보기는 카메라가 움직이지 않는다.
 * 데드존 = 무대 높이 가운데 40%. 벗어나면 지수 수렴(1 − e^(−10·dt)), 세계 위·아래 끝에서 멈춘다.
 */

export const CAMERA_DEADZONE = 0.4;
export const CAMERA_RATE = 10;
const SETTLE_EPS = 0.25;

export interface CameraFrame {
  /** 무대 높이(세계 단위). */
  readonly viewH: number;
  readonly worldH: number;
}

export function clampCamera(camY: number, frame: CameraFrame): number {
  if (frame.viewH >= frame.worldH) return (frame.worldH - frame.viewH) / 2;
  return Math.min(frame.worldH - frame.viewH, Math.max(0, camY));
}

/** 나를 데드존 안에 두는 카메라 위치(아직 수렴 전 목표). */
export function cameraGoal(camY: number, meY: number, frame: CameraFrame): number {
  const top = camY + frame.viewH * ((1 - CAMERA_DEADZONE) / 2);
  const bottom = camY + frame.viewH * ((1 + CAMERA_DEADZONE) / 2);
  let goal = camY;
  if (meY < top) goal = camY - (top - meY);
  else if (meY > bottom) goal = camY + (meY - bottom);
  return clampCamera(goal, frame);
}

/** 처음 열 때: 나를 가운데에 둔다. */
export function centeredCamera(meY: number, frame: CameraFrame): number {
  return clampCamera(meY - frame.viewH / 2, frame);
}

export function stepCamera(camY: number, meY: number, dtSec: number, frame: CameraFrame, reducedMotion: boolean): number {
  const goal = cameraGoal(camY, meY, frame);
  if (reducedMotion) return goal;
  const next = camY + (goal - camY) * (1 - Math.exp(-dtSec * CAMERA_RATE));
  return Math.abs(goal - next) < SETTLE_EPS ? goal : next;
}

export function cameraSettled(camY: number, meY: number, frame: CameraFrame): boolean {
  return cameraGoal(camY, meY, frame) === camY;
}
