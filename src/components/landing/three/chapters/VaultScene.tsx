"use client";

import React, { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";

export function VaultScene() {
  const doorPivotRef = useRef<THREE.Group>(null!);
  const laserBeamRef = useRef<THREE.Mesh>(null!);
  const pinsGroupRef = useRef<THREE.Group>(null!);

  const doorMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const beamMatRef = useRef<THREE.MeshBasicMaterial>(null!);
  const pinMatRef = useRef<THREE.MeshStandardMaterial>(null!);

  const { intensity: doorHl, explodedOffset: doorExp } = useObjectHighlight("vaultDoor");
  const { intensity: beamHl } = useObjectHighlight("scannerBeam");
  const { intensity: pinsHl, explodedOffset: pinsExp } = useObjectHighlight("locationPins");

  useFrame((state) => {
    const arrive = scrollState.arrive.vault ?? 0;
    const leave = scrollState.leave.vault ?? 0;
    const reveal = clamp01((arrive - 0.35) / 0.65);
    const exit = clamp01(leave / 0.45);

    if (doorPivotRef.current) {
      doorPivotRef.current.rotation.y = -0.1 - reveal * 1.15 + exit * 0.2;
      doorPivotRef.current.position.x = -0.65 - doorExp.current * 0.25;
    }

    if (laserBeamRef.current) {
      laserBeamRef.current.position.y = 0.8 + Math.sin(state.clock.elapsedTime * 2.2) * 0.45;
    }

    if (pinsGroupRef.current) {
      pinsGroupRef.current.position.y = 0.05 + pinsExp.current * 0.32;
      pinsGroupRef.current.scale.setScalar(0.85 + 0.15 * reveal);
    }

    if (doorMatRef.current) {
      doorMatRef.current.emissiveIntensity = 0.06 + doorHl.current * 0.7;
    }
    if (beamMatRef.current) {
      beamMatRef.current.opacity = 0.38 + beamHl.current * 0.55;
    }
    if (pinMatRef.current) {
      pinMatRef.current.emissiveIntensity = 0.55 + pinsHl.current * 0.9;
    }
  });

  return (
    <group position={[-0.45, 0, -9.2]}>
      {/* Strongroom Vault Steel Arch */}
      <mesh position={[-0.78, 1.25, 0]}>
        <boxGeometry args={[0.24, 2.5, 0.4]} />
        <meshStandardMaterial color="#1A1D26" roughness={0.35} metalness={0.75} />
      </mesh>
      <mesh position={[0.78, 1.25, 0]}>
        <boxGeometry args={[0.24, 2.5, 0.4]} />
        <meshStandardMaterial color="#1A1D26" roughness={0.35} metalness={0.75} />
      </mesh>
      <mesh position={[0, 2.42, 0]}>
        <boxGeometry args={[1.8, 0.22, 0.42]} />
        <meshStandardMaterial color="#1A1D26" roughness={0.35} metalness={0.75} />
      </mesh>

      {/* Vault Interior Inventory Shelving */}
      {[0.65, 1.15, 1.65].map((y, idx) => (
        <group key={y} position={[0, y, -0.35]}>
          <mesh>
            <boxGeometry args={[1.22, 0.04, 0.42]} />
            <meshStandardMaterial color="#0F3D2E" roughness={0.8} metalness={0.15} />
          </mesh>
          <mesh position={[(idx - 1) * 0.28, 0.09, 0]}>
            <boxGeometry args={[0.24, 0.14, 0.22]} />
            <meshStandardMaterial color="#C8A45C" roughness={0.3} metalness={0.85} />
          </mesh>
        </group>
      ))}

      {/* Hinged Heavy Vault Door */}
      <group ref={doorPivotRef} position={[-0.65, 1.22, 0.18]}>
        <mesh position={[0.64, 0, 0]}>
          <boxGeometry args={[1.28, 2.18, 0.12]} />
          <meshStandardMaterial
            ref={doorMatRef}
            color="#20242F"
            emissive="#0F3D2E"
            emissiveIntensity={0.06}
            roughness={0.32}
            metalness={0.84}
          />
        </mesh>
        {/* Brass Spoke Wheel */}
        <mesh position={[0.92, 0.05, 0.09]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.22, 0.025, 10, 24]} />
          <meshStandardMaterial color="#C8A45C" roughness={0.22} metalness={0.92} />
        </mesh>
      </group>

      {/* Sweeping Barcode Scanner Laser Beam */}
      <mesh ref={laserBeamRef} position={[0, 1.1, 0.1]}>
        <boxGeometry args={[1.18, 0.018, 0.04]} />
        <meshBasicMaterial ref={beamMatRef} color="#4ADE80" transparent opacity={0.45} />
      </mesh>

      {/* Floating Custody Location Pins (Vault / Counter / Karigar) */}
      <group ref={pinsGroupRef} position={[0.2, 0.1, 0.55]}>
        {[-0.45, 0.0, 0.45].map((x, idx) => (
          <mesh key={x} position={[x, 1.05 + idx * 0.16, 0]}>
            <octahedronGeometry args={[0.075, 0]} />
            <meshStandardMaterial
              ref={idx === 1 ? pinMatRef : undefined}
              color={idx === 1 ? "#C8A45C" : "#4ADE80"}
              emissive={idx === 1 ? "#C8A45C" : "#197A56"}
              emissiveIntensity={0.55}
              roughness={0.25}
              metalness={0.75}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}
