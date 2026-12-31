"use client";

import React, { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";

const PANEL_OFFSETS: Array<{ x: number; y: number; z: number; ry: number; color: string }> = [
  { x: -0.78, y: 1.28, z: 0.12, ry: 0.26, color: "#C8A45C" },
  { x: 0.0, y: 1.38, z: -0.05, ry: 0.0, color: "#197A56" },
  { x: 0.78, y: 1.28, z: 0.12, ry: -0.26, color: "#F4E9D8" },
];

export function OwnerDeskScene() {
  const panelsGroupRef = useRef<THREE.Group>(null!);
  const centerMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const { intensity: cardsHl, explodedOffset } = useObjectHighlight("dashboardCards");

  useFrame((state) => {
    const arrive = scrollState.arrive.owner ?? 0;
    const reveal = clamp01((arrive - 0.3) / 0.7);

    if (panelsGroupRef.current) {
      panelsGroupRef.current.position.y = -0.15 + reveal * 0.15 + explodedOffset.current * 0.28;
      panelsGroupRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.45) * 0.04;
      panelsGroupRef.current.scale.setScalar(0.85 + 0.15 * reveal);
    }

    if (centerMatRef.current) {
      centerMatRef.current.emissiveIntensity = 0.25 + cardsHl.current * 0.85;
    }
  });

  return (
    <group position={[0, 0, -29.0]}>
      {/* Grand Executive Owner's Desk */}
      <mesh position={[0, 0.44, 0]}>
        <boxGeometry args={[2.5, 0.84, 1.05]} />
        <meshStandardMaterial color="#12141A" roughness={0.38} metalness={0.45} />
      </mesh>
      <mesh position={[0, 0.88, 0]}>
        <boxGeometry args={[2.58, 0.045, 1.12]} />
        <meshStandardMaterial color="#C8A45C" roughness={0.26} metalness={0.86} />
      </mesh>

      {/* Luminous Floating Showroom Intelligence Panels */}
      <group ref={panelsGroupRef}>
        {PANEL_OFFSETS.map((panel, idx) => (
          <group key={idx} position={[panel.x, panel.y, panel.z]} rotation={[0, panel.ry, 0]}>
            <mesh>
              <boxGeometry args={[0.66, 0.44, 0.03]} />
              <meshStandardMaterial
                ref={idx === 1 ? centerMatRef : undefined}
                color="#141821"
                emissive={panel.color}
                emissiveIntensity={0.25}
                roughness={0.22}
                metalness={0.65}
              />
            </mesh>
            {/* Glowing Header Metric Accent Strip */}
            <mesh position={[0, 0.15, 0.02]}>
              <boxGeometry args={[0.52, 0.04, 0.008]} />
              <meshStandardMaterial
                color={panel.color}
                emissive={panel.color}
                emissiveIntensity={0.7}
              />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
