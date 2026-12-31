"use client";

import React, { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";

export function GirviScene() {
  const doorPivotRef = useRef<THREE.Group>(null!);
  const packetRef = useRef<THREE.Group>(null!);
  const counterBarRef = useRef<THREE.Mesh>(null!);

  const doorMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const packetMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const counterMatRef = useRef<THREE.MeshStandardMaterial>(null!);

  const { intensity: doorHl } = useObjectHighlight("lockerDoor");
  const { intensity: pktHl, explodedOffset: pktExp } = useObjectHighlight("pledgePacket");
  const { intensity: ctrHl, explodedOffset: ctrExp } = useObjectHighlight("interestCounter");

  useFrame((state) => {
    const arrive = scrollState.arrive.girvi ?? 0;
    const leave = scrollState.leave.girvi ?? 0;
    const reveal = clamp01((arrive - 0.35) / 0.65);
    const exit = clamp01(leave / 0.45);

    if (doorPivotRef.current) {
      doorPivotRef.current.rotation.y = -reveal * 1.1 + exit * 0.15;
    }

    if (packetRef.current) {
      packetRef.current.position.z = -0.15 + reveal * 0.58;
      packetRef.current.position.y = 1.12 + pktExp.current * 0.28;
    }

    if (counterBarRef.current) {
      const pulse = 0.72 + Math.sin(state.clock.elapsedTime * 2.5) * 0.12 + reveal * 0.28;
      counterBarRef.current.scale.y = Math.max(0.25, pulse);
      counterBarRef.current.position.y = 1.48 + ctrExp.current * 0.22;
    }

    if (doorMatRef.current) doorMatRef.current.emissiveIntensity = 0.1 + doorHl.current * 0.75;
    if (packetMatRef.current) packetMatRef.current.emissiveIntensity = 0.25 + pktHl.current * 0.9;
    if (counterMatRef.current) counterMatRef.current.emissiveIntensity = 0.45 + ctrHl.current * 0.9;
  });

  return (
    <group position={[-0.4, 0, -19.0]}>
      {/* Girvi Safe Deposit Locker Cabinet */}
      <mesh position={[0, 1.1, -0.35]}>
        <boxGeometry args={[1.65, 2.2, 0.7]} />
        <meshStandardMaterial color="#12161E" roughness={0.42} metalness={0.7} />
      </mesh>

      {/* Modular Emerald & Brass Locker Grid Cells */}
      {[-0.45, 0.45].map((x) =>
        [0.65, 1.55].map((y) => (
          <mesh key={`${x}-${y}`} position={[x, y, 0.01]}>
            <boxGeometry args={[0.64, 0.46, 0.04]} />
            <meshStandardMaterial color="#1B212C" roughness={0.35} metalness={0.78} />
          </mesh>
        ))
      )}

      {/* Active Center Locker Door Pivoting Open */}
      <group ref={doorPivotRef} position={[-0.32, 1.1, 0.02]}>
        <mesh position={[0.32, 0, 0]}>
          <boxGeometry args={[0.64, 0.46, 0.045]} />
          <meshStandardMaterial
            ref={doorMatRef}
            color="#0F3D2E"
            emissive="#197A56"
            emissiveIntensity={0.1}
            roughness={0.35}
            metalness={0.75}
          />
        </mesh>
      </group>

      {/* Sliding Velvet & Gold Seal Pledge Packet */}
      <group ref={packetRef} position={[0, 1.12, -0.15]}>
        <mesh>
          <boxGeometry args={[0.42, 0.14, 0.34]} />
          <meshStandardMaterial
            ref={packetMatRef}
            color="#C8A45C"
            emissive="#C8A45C"
            emissiveIntensity={0.25}
            roughness={0.3}
            metalness={0.85}
          />
        </mesh>
        {/* Ruby Wax Seal Stamp */}
        <mesh position={[0, 0.075, 0.06]}>
          <cylinderGeometry args={[0.045, 0.045, 0.015, 16]} />
          <meshStandardMaterial color="#7A1F2B" roughness={0.4} metalness={0.25} />
        </mesh>
      </group>

      {/* Vertical Interest Accrual Pulse Bar */}
      <mesh ref={counterBarRef} position={[0.62, 1.48, 0.25]}>
        <boxGeometry args={[0.08, 0.42, 0.08]} />
        <meshStandardMaterial
          ref={counterMatRef}
          color="#4ADE80"
          emissive="#197A56"
          emissiveIntensity={0.45}
          roughness={0.2}
        />
      </mesh>
    </group>
  );
}
