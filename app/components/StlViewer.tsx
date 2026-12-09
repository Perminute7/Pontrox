"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, Edges } from "@react-three/drei";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { Box3, DoubleSide, Vector3, type Group, type PerspectiveCamera } from "three";
import type { ViewName } from "@/lib/views";

// CAD is Z-up. The scene group below is rotated so that CAD Z becomes scene Y.
const DIRS: Record<ViewName, { dir: [number, number, number]; up: [number, number, number] }> = {
  Iso: { dir: [1, 0.8, 1], up: [0, 1, 0] },
  Front: { dir: [0, 0, 1], up: [0, 1, 0] },
  Back: { dir: [0, 0, -1], up: [0, 1, 0] },
  Right: { dir: [1, 0, 0], up: [0, 1, 0] },
  Left: { dir: [-1, 0, 0], up: [0, 1, 0] },
  Top: { dir: [0, 1, 0], up: [0, 0, -1] },
  Bottom: { dir: [0, -1, 0], up: [0, 0, 1] },
};

function CameraRig({
  target,
  view,
  nonce,
  ready,
}: {
  target: RefObject<Group | null>;
  view: ViewName;
  nonce: number;
  ready: boolean;
}) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update: () => void } | null;

  useEffect(() => {
    if (!ready) return;
    const id = requestAnimationFrame(() => {
      const g = target.current;
      if (!g) return;
      const box = new Box3().setFromObject(g);
      if (box.isEmpty()) return;
      const center = box.getCenter(new Vector3());
      const radius = Math.max(box.getSize(new Vector3()).length() / 2, 1);
      const dist = (radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.05;
      const { dir, up } = DIRS[view];
      camera.up.set(up[0], up[1], up[2]);
      camera.position.copy(center).addScaledVector(new Vector3(dir[0], dir[1], dir[2]).normalize(), dist);
      camera.near = Math.max(dist / 1000, 0.01);
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      camera.lookAt(center);
      if (controls) {
        controls.target.copy(center);
        controls.update();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [view, nonce, ready, camera, controls, target]);

  return null;
}

function Model({ data, edges }: { data: ArrayBuffer; edges: boolean }) {
  const geometry = useMemo(() => {
    const g = new STLLoader().parse(data);
    g.computeVertexNormals();
    return g;
  }, [data]);
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial color="#44b59c" roughness={0.55} metalness={0.05} />
      {edges && <Edges threshold={25} color="#14544a" />}
    </mesh>
  );
}

export default function StlViewer({
  data,
  bed,
  edges,
  view,
  nonce,
}: {
  data: ArrayBuffer[] | null;
  bed: { w: number; d: number } | null;
  edges: boolean;
  view: ViewName;
  nonce: number;
}) {
  const list = data ?? [];
  const modelRef = useRef<Group>(null);
  return (
    <Canvas camera={{ position: [120, 100, 120], fov: 45, near: 0.1, far: 5000 }} gl={{ preserveDrawingBuffer: true }}>
      <ambientLight intensity={0.75} />
      <directionalLight position={[60, 120, 60]} intensity={1.4} />
      <directionalLight position={[-60, -40, -60]} intensity={0.45} />
      <group rotation={[-Math.PI / 2, 0, 0]}>
        {bed && list.length > 0 && (
          <mesh position={[bed.w / 2, bed.d / 2, -0.3]}>
            <planeGeometry args={[bed.w, bed.d]} />
            <meshStandardMaterial color="#dfe6df" side={DoubleSide} />
            <Edges color="#6b7f7a" />
          </mesh>
        )}
        <group ref={modelRef}>
          {list.map((d, i) => (
            <Model key={i} data={d} edges={edges} />
          ))}
        </group>
      </group>
      <CameraRig target={modelRef} view={view} nonce={nonce} ready={list.length > 0} />
      <OrbitControls makeDefault />
    </Canvas>
  );
}