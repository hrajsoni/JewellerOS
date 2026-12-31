import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ObjectId } from "../chapters/chapters.config";
import { useSceneStore } from "./useSceneStore";

/**
 * Returns a mutable ref holding 0..1 smoothed highlight intensity for the given ObjectId,
 * plus an optional emissive material pulse helper inside useFrame without React re-renders.
 */
export function useObjectHighlight(objectId: ObjectId) {
  const intensity = useRef(0);
  const explodedOffset = useRef(0);

  useFrame((_, delta) => {
    const { highlight, exploded } = useSceneStore.getState();
    const target = highlight === objectId ? 1 : 0;
    const targetExplode = exploded ? 1 : 0;
    const k = 1 - Math.exp(-10 * Math.min(delta, 0.05));
    intensity.current = THREE.MathUtils.lerp(intensity.current, target, k);
    explodedOffset.current = THREE.MathUtils.lerp(explodedOffset.current, targetExplode, k);
  });

  return { intensity, explodedOffset };
}
