import { useMemo, useState, type ReactNode } from "react";

// R3F는 값이 같은 새 userData도 수정으로 처리한다. 뷰마다 자기 객체를 보관해 다른 시점과 섞지 않는다.
export function StudioBg3dStageOrigin({ marker, position, children }: {
  readonly marker: string;
  readonly position: [number, number, number];
  readonly children: ReactNode;
}) {
  const userData = useMemo(() => ({ [marker]: true }), [marker]);
  return <group position={position} userData={userData}>{children}</group>;
}

const ignoreRay = () => undefined;

export function StudioBg3dStagePlane({ color }: { readonly color: string }) {
  const [userData] = useState(() => ({ studioBg3dGroundSurfaceId: "stage-plane" }));
  return (
    <mesh receiveShadow rotation-x={-Math.PI / 2} position={[0, -0.003, 0]} raycast={ignoreRay} userData={userData}>
      <planeGeometry args={[66, 66]} />
      <meshStandardMaterial roughness={1} color={color} />
    </mesh>
  );
}
