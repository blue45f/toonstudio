/** 보조 기기의 단추를 누르는 동안만 켠 스포이드인가. 이때는 색을 한 번 가져와도 꺼지지 않고, 단추를 떼야 꺼진다. */
let held = false;

export const isStudioEyedropperHeld = (): boolean => held;

export function setStudioEyedropperHeld(next: boolean): void {
  held = next;
}
