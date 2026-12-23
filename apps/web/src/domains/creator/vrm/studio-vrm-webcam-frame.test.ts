/** 웹캠 앞의 사람이 바닥을 딛고 선 것으로 볼 수 있는지, 얼굴 없이도 자세를 고정할 만큼 보이는지 가르는 기준을 확인한다. */
import { describe, expect, it } from "vitest";

import { showsBodyInWebcamView, standsInWebcamView } from "./studio-vrm-webcam-frame";

const [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP] = [11, 12, 23, 24] as const;
const [LEFT_KNEE, RIGHT_KNEE, LEFT_ANKLE, RIGHT_ANKLE] = [25, 26, 27, 28] as const;
type Point = { x: number; y: number; visibility?: number };

/** 머리부터 발끝까지 화면에 들어온 사람. `changes`에 적은 관절만 다르게 보인다. */
function person(changes: Record<number, Partial<Point>> = {}): Point[] {
  return Array.from({ length: 33 }, (_, index) => ({ x: 0.5, y: 0.2 + index * 0.02, visibility: 0.99, ...changes[index] }));
}
/** 허리 아래가 잘린 화면. 인식기는 보이지 않는 다리를 화면 밖에 짐작해 둔다. */
const AT_DESK = person({ [LEFT_KNEE]: { y: 1.3, visibility: 0.55 }, [RIGHT_KNEE]: { y: 1.3, visibility: 0.55 },
  [LEFT_ANKLE]: { y: 1.6, visibility: 0.2 }, [RIGHT_ANKLE]: { y: 1.6, visibility: 0.2 } });

describe("웹캠 앞의 사람을 바닥에 세울지", () => {
  it("두 무릎과 두 발목이 화면 안에 또렷이 보이면 세운다", () => {
    expect(standsInWebcamView(person(), false)).toBe(true);
    // 보이는 정도를 알려 주지 않는 인식기는 자리만 본다.
    expect(standsInWebcamView(person().map(({ x, y }) => ({ x, y })), false)).toBe(true);
  });

  it("책상 앞에 앉아 다리가 화면 밖이면 세우지 않는다", () => {
    expect(standsInWebcamView(AT_DESK, false)).toBe(false);
    expect(standsInWebcamView(AT_DESK, true)).toBe(false);
  });

  it.each([
    ["발목이 화면 아래로 나감", { y: 1.02 }], ["발목이 화면 옆으로 나감", { x: -0.05 }], ["발목이 흐릿하게 보임", { visibility: 0.45 }],
  ])("%s: 한쪽만 그러면 하던 대로 두고, 양쪽이 그러면 내려놓지 않는다", (_name, lost) => {
    for (const joint of [LEFT_ANKLE, RIGHT_ANKLE]) {
      expect(standsInWebcamView(person({ [joint]: lost }), false)).toBe(false);
      expect(standsInWebcamView(person({ [joint]: lost }), true)).toBe(true);
    }
    expect(standsInWebcamView(person({ [LEFT_ANKLE]: lost, [RIGHT_ANKLE]: lost }), true)).toBe(false);
  });

  it("발목이 보여도 무릎이 가려진 다리는 세지 않는다", () => {
    const hidden = { visibility: 0.1 };
    expect(standsInWebcamView(person({ [LEFT_KNEE]: hidden }), false)).toBe(false);
    expect(standsInWebcamView(person({ [LEFT_KNEE]: hidden, [RIGHT_KNEE]: hidden }), true)).toBe(false);
  });

  it("사람을 못 찾은 프레임에서는 세우지 않는다", () => {
    expect(standsInWebcamView(undefined, true)).toBe(false);
    expect(standsInWebcamView([], true)).toBe(false);
  });
});

describe("얼굴 없이도 자세를 고정할 만큼 몸이 보이는지", () => {
  it("두 어깨와 두 골반이 화면 안에 또렷하면 다리가 잘려도 보이는 것으로 친다", () => {
    expect(showsBodyInWebcamView(person())).toBe(true);
    expect(showsBodyInWebcamView(AT_DESK)).toBe(true);
  });

  it.each([LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP])("%i번 관절이 화면 밖이거나 흐릿하면 짐작한 몸으로 보고 세지 않는다", (joint) => {
    for (const lost of [{ y: 1.05 }, { x: -0.05 }, { visibility: 0.45 }]) expect(showsBodyInWebcamView(person({ [joint]: lost }))).toBe(false);
  });

  it("사람을 못 찾은 프레임에는 몸이 없다", () => {
    expect(showsBodyInWebcamView(undefined)).toBe(false);
    expect(showsBodyInWebcamView([])).toBe(false);
  });
});
