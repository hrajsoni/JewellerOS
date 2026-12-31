"use client";

import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";

const SLAT_COUNT = 8;

export function EntranceScene() {
  const shutterGroupRef = useRef<THREE.Group>(null!);
  const dustRef = useRef<THREE.Points>(null!);
  const plaqueMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const { intensity: shutterHl, explodedOffset } = useObjectHighlight("shutter");

  const dustGeometry = useMemo(() => {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.sin(i * 12.7) * 0.5) * 3.8;
      positions[i * 3 + 1] = 0.4 + ((i * 0.13) % 2.4);
      positions[i * 3 + 2] = 3.2 - ((i * 0.37) % 5.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useFrame((state) => {
    const arrive = scrollState.arrive.entrance ?? 0.5;
    const leave = scrollState.leave.entrance ?? 0;
    // Open shutter smoothly as user leaves loader and enters doorway
    const openProgress = clamp01(arrive * 1.1 + leave * 0.4);
    const explodeLift = explodedOffset.current * 0.25;

    if (shutterGroupRef.current) {
      shutterGroupRef.current.position.y = 0.35 + openProgress * 2.15 + explodeLift;
    }

    if (plaqueMatRef.current) {
      plaqueMatRef.current.emissiveIntensity = 0.35 + shutterHl.current * 0.9;
    }

    if (dustRef.current) {
      dustRef.current.rotation.y = state.clock.elapsedTime * 0.03;
      dustRef.current.position.y = Math.sin(state.clock.elapsedTime * 0.5) * 0.06;
    }
  });

  return (
    <group position={[0, 0, 0]}>
      {/* Showroom Exterior Arch & Brushed Brass Threshold */}
      <mesh position={[-1.75, 1.4, 2.4]}>
        <boxGeometry args={[0.18, 2.8, 0.22]} />
        <meshStandardMaterial color="#18191E" roughness={0.35} metalness={0.7} />
      </mesh>
      <mesh position={[1.75, 1.4, 2.4]}>
        <boxGeometry args={[0.18, 2.8, 0.22]} />
        <meshStandardMaterial color="#18191E" roughness={0.35} metalness={0.7} />
      </mesh>
      <mesh position={[0, 2.85, 2.4]}>
        <boxGeometry args={[3.7, 0.22, 0.25]} />
        <meshStandardMaterial color="#C8A45C" roughness={0.28} metalness={0.85} />
      </mesh>

      {/* JewelBill Exterior Monogram Lintel Plaque */}
      <mesh position={[0, 2.52, 2.52]}>
        <boxGeometry args={[1.45, 0.22, 0.04]} />
        <meshStandardMaterial
          ref={plaqueMatRef}
          color="#C8A45C"
          emissive="#C8A45C"
          emissiveIntensity={0.35}
          roughness={0.25}
          metalness={0.88}
        />
      </mesh>

      {/* Ribbed Rolling Showroom Shutter */}
      <group ref={shutterGroupRef} position={[0, 1.2, 2.32]}>
        {Array.from({ length: SLAT_COUNT }).map((_, i) => (
          <mesh key={i} position={[0, i * 0.24 - 0.6, 0]}>
            <boxGeometry args={[3.3, 0.21, 0.05]} />
            <meshStandardMaterial color="#171920" roughness={0.42} metalness={0.68} />
          </mesh>
        ))}
        {/* Gold Bottom Shutter Seal Strip */}
        <mesh position={[0, -0.74, 0.01]}>
          <boxGeometry args={[3.32, 0.06, 0.07]} />
          <meshStandardMaterial color="#C8A45C" roughness={0.25} metalness={0.88} />
        </mesh>
      </group>

      {/* Warm Light Spill Carpet at Doorway */}
      <mesh position={[0, 0.012, 1.7]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.9, 2.2]} />
        <meshBasicMaterial color="#C8A45C" transparent opacity={0.14} />
      </mesh>

      {/* Warm Golden-Hour Dust Motes */}
      <points ref={dustRef} geometry={dustGeometry}>
        <pointsMaterial color="#F4E9D8" size={0.025} transparent opacity={0.55} sizeAttenuation />
      </points>
    </group>
  );
}
