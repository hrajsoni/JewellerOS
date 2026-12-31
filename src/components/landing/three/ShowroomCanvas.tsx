"use client";

import React, { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import * as THREE from "three";
import { useSceneStore } from "./useSceneStore";
import { trackLandingEvent } from "../analytics";

const LazyCanvas = dynamic(
  () => import("@react-three/fiber").then((mod) => mod.Canvas),
  { ssr: false }
);

const LazySceneManager = dynamic(
  () => import("./SceneManager").then((mod) => mod.SceneManager),
  { ssr: false }
);

export default function ShowroomCanvas() {
  const tier = useSceneStore((s) => s.tier);
  const dpr = useSceneStore((s) => s.dpr);
  const [contextLost, setContextLost] = useState(false);

  if (tier !== "desktop" || contextLost) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
      <LazyCanvas
        dpr={[1, Math.min(2, dpr)]}
        gl={{
          antialias: true,
          powerPreference: "high-performance",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
        }}
        camera={{ fov: 40, near: 0.1, far: 65, position: [-0.25, 1.45, 1.35] }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener(
            "webglcontextlost",
            (e) => {
              e.preventDefault();
              setContextLost(true);
            },
            false
          );
          useSceneStore.getState().setCanvasReady(true);
          trackLandingEvent("hero_3d_ready", { tier: "desktop" }, "hero_ready_desktop");
        }}
      >
        <Suspense fallback={null}>
          <LazySceneManager />
        </Suspense>
      </LazyCanvas>
    </div>
  );
}
