"use client";

import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  LOADER_CAMERA,
  PROOF_CAMERA,
  SHOWROOM_CHAPTERS,
  type CameraKey,
} from "../chapters/chapters.config";
import { clamp01, scrollState } from "./scrollState";

const CAMERA_KEYS: CameraKey[] = [
  ...SHOWROOM_CHAPTERS.map((c) => c.camera),
  PROOF_CAMERA,
];

const targetPos = new THREE.Vector3();
const targetLook = new THREE.Vector3();
const vecA = new THREE.Vector3();
const vecB = new THREE.Vector3();
const INITIAL_CAM = SHOWROOM_CHAPTERS[0]?.camera ?? LOADER_CAMERA;
const curPos = new THREE.Vector3(...INITIAL_CAM.position);
const curLook = new THREE.Vector3(...INITIAL_CAM.target);

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function CameraRig() {
  const { camera, pointer } = useThree();

  useFrame((_, delta) => {
    const t = scrollState.t;
    const centers = scrollState.centers;

    let idx = 0;
    while (idx < centers.length - 1 && t > centers[idx + 1]) {
      idx++;
    }

    const startCenter = centers[idx] ?? 0;
    const endCenter = centers[idx + 1] ?? 1;
    const span = Math.max(1e-4, endCenter - startCenter);
    const local = easeInOutCubic(clamp01((t - startCenter) / span));

    const kA = CAMERA_KEYS[Math.min(idx, CAMERA_KEYS.length - 1)];
    const kB = CAMERA_KEYS[Math.min(idx + 1, CAMERA_KEYS.length - 1)];

    vecA.set(...kA.position);
    vecB.set(...kB.position);
    targetPos.copy(vecA).lerp(vecB, local);

    // Subtle showroom micro-parallax from pointer on desktop (weighted, never dizzy)
    targetPos.x += pointer.x * 0.08;
    targetPos.y += pointer.y * 0.04;

    vecA.set(...kA.target);
    vecB.set(...kB.target);
    targetLook.copy(vecA).lerp(vecB, local);

    const safeDt = Math.min(delta, 0.14);
    const jumpDist = curPos.distanceTo(targetPos);
    const speed = jumpDist > 3.5 ? 14 : 9;
    const k = 1 - Math.exp(-speed * safeDt);
    curPos.lerp(targetPos, k);
    curLook.lerp(targetLook, k);

    camera.position.copy(curPos);
    camera.lookAt(curLook);

    const desiredFov = THREE.MathUtils.lerp(kA.fov ?? 40, kB.fov ?? 40, local);
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - desiredFov) > 0.02) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, desiredFov, k);
      camera.updateProjectionMatrix();
    }
  });

  return null;
}
