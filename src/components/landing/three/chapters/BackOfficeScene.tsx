"use client";

import React, { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";

export function BackOfficeScene() {
  const drawerRef = useRef<THREE.Mesh>(null!);
  const debitBeamRef = useRef<THREE.Mesh>(null!);
  const creditBeamRef = useRef<THREE.Mesh>(null!);
  const slipRef = useRef<THREE.Mesh>(null!);

  const drawerMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const beamMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const slipMatRef = useRef<THREE.MeshStandardMaterial>(null!);

  const { intensity: drawerHl, explodedOffset: drawerExp } = useObjectHighlight("cashDrawer");
  const { intensity: linesHl, explodedOffset: linesExp } = useObjectHighlight("journalLines");
  const { intensity: slipHl, explodedOffset: slipExp } = useObjectHighlight("kharchaSlip");

  useFrame(() => {
    const arrive = scrollState.arrive.backoffice ?? 0;
    const reveal = clamp01((arrive - 0.35) / 0.65);

    if (drawerRef.current) {
      // Cash drawer slides closed cleanly as reconciliation settles
      drawerRef.current.position.z = 0.22 + (1 - reveal) * 0.42;
      drawerRef.current.position.y = 0.72 - drawerExp.current * 0.14;
    }

    if (debitBeamRef.current && creditBeamRef.current) {
      // Left Debit and Right Credit journal bars level smoothly into exact balance
      const tilt = (1 - reveal) * 0.18;
      debitBeamRef.current.position.y = 1.15 - tilt + linesExp.current * 0.26;
      creditBeamRef.current.position.y = 1.15 + tilt + linesExp.current * 0.26;
    }

    if (slipRef.current) {
      slipRef.current.position.y = 0.91 + slipExp.current * 0.24;
    }

    if (drawerMatRef.current) drawerMatRef.current.emissiveIntensity = 0.12 + drawerHl.current * 0.8;
    if (beamMatRef.current) beamMatRef.current.emissiveIntensity = 0.35 + linesHl.current * 0.9;
    if (slipMatRef.current) slipMatRef.current.emissiveIntensity = 0.15 + slipHl.current * 0.85;
  });

  return (
    <group position={[0.4, 0, -24.0]}>
      {/* Back-Office Executive Desk */}
      <mesh position={[0, 0.44, 0]}>
        <boxGeometry args={[1.95, 0.84, 0.92]} />
        <meshStandardMaterial color="#181920" roughness={0.45} metalness={0.35} />
      </mesh>
      <mesh position={[0, 0.87, 0]}>
        <boxGeometry args={[2.02, 0.04, 0.96]} />
        <meshStandardMaterial color="#272934" roughness={0.35} metalness={0.5} />
      </mesh>

      {/* Sliding Brass-Trim Cash Drawer */}
      <mesh ref={drawerRef} position={[-0.45, 0.72, 0.22]}>
        <boxGeometry args={[0.72, 0.16, 0.46]} />
        <meshStandardMaterial
          ref={drawerMatRef}
          color="#C8A45C"
          emissive="#C8A45C"
          emissiveIntensity={0.12}
          roughness={0.28}
          metalness={0.86}
        />
      </mesh>

      {/* Balanced Double-Entry Debit / Credit Floating Bars */}
      <mesh ref={debitBeamRef} position={[-0.18, 1.15, 0]}>
        <boxGeometry args={[0.42, 0.07, 0.14]} />
        <meshStandardMaterial
          ref={beamMatRef}
          color="#4ADE80"
          emissive="#197A56"
          emissiveIntensity={0.35}
          roughness={0.25}
        />
      </mesh>
      <mesh ref={creditBeamRef} position={[0.32, 1.15, 0]}>
        <boxGeometry args={[0.42, 0.07, 0.14]} />
        <meshStandardMaterial
          color="#C8A45C"
          emissive="#C8A45C"
          emissiveIntensity={0.35}
          roughness={0.25}
          metalness={0.8}
        />
      </mesh>

      {/* Kharcha / Advance Voucher Card */}
      <mesh ref={slipRef} position={[0.56, 0.91, 0.14]} rotation={[0, -0.22, 0]}>
        <boxGeometry args={[0.36, 0.03, 0.28]} />
        <meshStandardMaterial
          ref={slipMatRef}
          color="#F4E9D8"
          emissive="#C8A45C"
          emissiveIntensity={0.15}
          roughness={0.5}
        />
      </mesh>
    </group>
  );
}
