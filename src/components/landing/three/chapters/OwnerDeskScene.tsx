"use client";

import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";
import { getDashboardPanelTexture } from "../textures";

const PANEL_SPECS = [
  { x: -0.78, y: 1.72, z: 0.14, ry: 0.26, accent: "#C8A45C", title: "Vault & Stock", metric: "14.8 kg", sub: "Fine gold across 3 locations" },
  { x: 0.0, y: 1.82, z: -0.05, ry: 0.0, accent: "#4ADE80", title: "Today Revenue", metric: "₹18.4 L", sub: "Cash · UPI · Old Gold settled" },
  { x: 0.78, y: 1.72, z: 0.14, ry: -0.26, accent: "#F4E9D8", title: "Karigar & Girvi", metric: "24 Jobs", sub: "18 active pledges · Balanced" },
];

export function OwnerDeskScene() {
  const panelsGroupRef = useRef<THREE.Group>(null!);
  const centerMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const { intensity: cardsHl, explodedOffset } = useObjectHighlight("dashboardCards");

  const panelTextures = useMemo(
    () =>
      typeof document !== "undefined"
        ? PANEL_SPECS.map((p) => getDashboardPanelTexture(p.title, p.metric, p.sub, p.accent))
        : [null, null, null],
    []
  );

  useFrame((state) => {
    const arrive = scrollState.arrive.owner ?? 0;
    const reveal = clamp01((arrive - 0.3) / 0.7);

    if (panelsGroupRef.current) {
      panelsGroupRef.current.position.y = -0.14 + reveal * 0.14 + explodedOffset.current * 0.28;
      panelsGroupRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.45) * 0.035;
      panelsGroupRef.current.scale.setScalar(0.86 + 0.14 * reveal);
    }

    if (centerMatRef.current) {
      centerMatRef.current.emissiveIntensity = 0.42 + cardsHl.current * 0.85;
    }
  });

  return (
    <group position={[0, 0, -29.0]}>
      {/* Grand Executive Owner's Desk */}
      <mesh position={[0, 0.44, 0]}>
        <boxGeometry args={[2.55, 0.84, 1.08]} />
        <meshStandardMaterial color="#12141A" roughness={0.34} metalness={0.5} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[0, 0.88, 0]}>
        <boxGeometry args={[2.62, 0.048, 1.14]} />
        <meshStandardMaterial color="#DFBA67" roughness={0.18} metalness={0.94} envMapIntensity={1.8} />
      </mesh>

      {/* Luminous Multi-Screen Showroom Dashboard Panels with CanvasTexture */}
      <group ref={panelsGroupRef}>
        {PANEL_SPECS.map((panel, idx) => (
          <group key={panel.title} position={[panel.x, panel.y, panel.z]} rotation={[0, panel.ry, 0]}>
            <mesh>
              <boxGeometry args={[0.68, 0.46, 0.03]} />
              <meshStandardMaterial
                ref={idx === 1 ? centerMatRef : undefined}
                map={panelTextures[idx]}
                emissive="#FFFFFF"
                emissiveMap={panelTextures[idx]}
                emissiveIntensity={0.42}
                roughness={0.22}
                metalness={0.25}
              />
            </mesh>
            {/* Thin Champagne Frame Accent */}
            <mesh position={[0, 0, -0.018]}>
              <boxGeometry args={[0.71, 0.49, 0.015]} />
              <meshStandardMaterial color="#C8A45C" roughness={0.22} metalness={0.9} envMapIntensity={1.6} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
