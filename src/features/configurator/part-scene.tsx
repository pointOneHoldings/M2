"use client";

import { Edges, OrbitControls } from "@react-three/drei";
import { Canvas, useLoader } from "@react-three/fiber";
import { Suspense, useMemo } from "react";
import { Box3, Mesh, Vector3, type BufferGeometry } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type SceneProps = {
  url: string;
  color: string;
  /** Stretches a drawing, which has no thickness of its own, to the chosen sheet. */
  thicknessScale: number;
};

/** The part in 3D: drag to turn it, scroll to zoom. Loaded only in the browser. */
export default function PartScene(props: SceneProps) {
  return (
    <Canvas
      frameloop="demand"
      camera={{ position: [0.85, 0.95, 1.05], fov: 40, near: 0.01, far: 20 }}
      aria-label="3D view of your part. Drag to turn it."
      role="img"
    >
      <ambientLight intensity={1.1} />
      <directionalLight position={[3, 5, 2]} intensity={2.2} />
      <directionalLight position={[-4, 1, -3]} intensity={0.9} />
      <Suspense fallback={null}>
        <Part {...props} />
      </Suspense>
      <OrbitControls makeDefault enablePan={false} minDistance={0.4} maxDistance={4} />
    </Canvas>
  );
}

function Part({ url, color, thicknessScale }: SceneProps) {
  const { scene } = useLoader(GLTFLoader, url);
  const { geometries, center, longest } = useMemo(() => {
    scene.updateMatrixWorld(true);
    const geometries: BufferGeometry[] = [];
    scene.traverse((object) => {
      if (object instanceof Mesh)
        geometries.push(object.geometry.clone().applyMatrix4(object.matrixWorld));
    });
    const box = new Box3().setFromObject(scene);
    const size = box.getSize(new Vector3());
    return {
      geometries,
      center: box.getCenter(new Vector3()),
      longest: Math.max(size.x, size.y, size.z) || 1,
    };
  }, [scene]);

  // The file has Z up and three.js has Y up. Scaled so the longest side is 1.
  return (
    <group rotation-x={-Math.PI / 2} scale={1 / longest}>
      <group scale-z={thicknessScale} position={[-center.x, -center.y, -center.z * thicknessScale]}>
        {geometries.map((geometry, index) => (
          <mesh key={index} geometry={geometry}>
            <meshStandardMaterial color={color} metalness={0.25} roughness={0.5} side={2} />
            <Edges threshold={20} color="#2b3238" />
          </mesh>
        ))}
      </group>
    </group>
  );
}
