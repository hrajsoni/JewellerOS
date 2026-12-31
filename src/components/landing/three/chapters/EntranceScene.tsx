"use client";

import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";
import { getSignagePlaqueTexture } from "../textures";

const SLAT_COUNT = 8;

export function EntranceScene() {
  const shutterGroupRef = useRef<THREE.Group>(null!);
  const dustRef = useRef<THREE.Points>(null!);
  const pedestalJewelRef = useRef<THREE.Group>(null!);
  const plaqueMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const diamondMatRef = useRef<THREE.MeshPhysicalMaterial>(null!);
  const { intensity: shutterHl, explodedOffset } = useObjectHighlight("shutter");

  const plaqueTex = useMemo(
    () => (typeof document !== "undefined" ? getSignagePlaqueTexture() : null),
    []
  );

  const dustGeometry = useMemo(() => {
    const count = 95;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = Math.sin(i * 12.7) * 2.2;
      positions[i * 3 + 1] = 0.35 + ((i * 0.14) % 2.4);
      positions[i * 3 + 2] = 2.5 - ((i * 0.41) % 6.0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useFrame((state, delta) => {
    const arrive = scrollState.arrive.entrance ?? 0.8;
    const leave = scrollState.leave.entrance ?? 0;
    const openProgress = clamp01(arrive * 0.85 + leave * 0.6);
    const explodeLift = explodedOffset.current * 0.28;

    if (shutterGroupRef.current) {
      shutterGroupRef.current.position.y = 0.45 + openProgress * 2.05 + explodeLift;
    }

    if (pedestalJewelRef.current) {
      pedestalJewelRef.current.rotation.y += delta * 0.38;
      pedestalJewelRef.current.position.y =
        1.16 + explodedOffset.current * 0.22 + Math.sin(state.clock.elapsedTime * 1.4) * 0.025;
    }

    if (plaqueMatRef.current) {
      plaqueMatRef.current.emissiveIntensity = 0.55 + shutterHl.current * 0.9;
    }

    if (diamondMatRef.current) {
      diamondMatRef.current.emissiveIntensity = 0.22 + shutterHl.current * 0.7;
    }

    if (dustRef.current) {
      dustRef.current.rotation.y = state.clock.elapsedTime * 0.028;
    }
  });

  return (
    <group position={[0, 0, 0]}>
      {/* Showroom Exterior Arch & Champagne Brass Threshold Frame */}
      <mesh position={[-1.85, 1.45, 2.15]}>
        <boxGeometry args={[0.2, 2.9, 0.26]} />
        <meshStandardMaterial color="#18191E" roughness={0.32} metalness={0.75} envMapIntensity={1.4} />
      </mesh>
      <mesh position={[1.85, 1.45, 2.15]}>
        <boxGeometry args={[0.2, 2.9, 0.26]} />
        <meshStandardMaterial color="#18191E" roughness={0.32} metalness={0.75} envMapIntensity={1.4} />
      </mesh>
      <mesh position={[0, 2.95, 2.15]}>
        <boxGeometry args={[3.95, 0.24, 0.28]} />
        <meshStandardMaterial color="#C8A45C" roughness={0.22} metalness={0.92} envMapIntensity={1.6} />
      </mesh>

      {/* JewelBill Exterior Signboard Lintel with crisp CanvasTexture */}
      <mesh position={[0.45, 2.42, 0.15]}>
        <boxGeometry args={[1.65, 0.36, 0.05]} />
        <meshStandardMaterial
          ref={plaqueMatRef}
          map={plaqueTex}
          emissive="#C8A45C"
          emissiveMap={plaqueTex}
          emissiveIntensity={0.55}
          roughness={0.25}
          metalness={0.5}
        />
      </mesh>

      {/* Hero Right-Side Welcome Glass Vitrine Plinth displaying Diamond Crown & 22K Haar */}
      <group position={[1.05, 0, -1.1]}>
        {/* Pedestal Marble Pillar */}
        <mesh position={[0, 0.45, 0]}>
          <boxGeometry args={[0.72, 0.9, 0.72]} />
          <meshStandardMaterial color="#14161D" roughness={0.3} metalness={0.4} envMapIntensity={1.3} />
        </mesh>
        {/* Brass Molding */}
        <mesh position={[0, 0.915, 0]}>
          <boxGeometry args={[0.76, 0.04, 0.76]} />
          <meshStandardMaterial color="#D4AF37" roughness={0.18} metalness={0.95} envMapIntensity={1.8} />
        </mesh>
        {/* Emerald Velvet Display Cushion */}
        <mesh position={[0, 0.955, 0]}>
          <cylinderGeometry args={[0.25, 0.28, 0.045, 24]} />
          <meshStandardMaterial color="#0F3D2E" roughness={0.85} />
        </mesh>
        {/* Glass Display Case Dome Frame */}
        <mesh position={[0, 1.24, 0]}>
          <boxGeometry args={[0.62, 0.62, 0.62]} />
          <meshPhysicalMaterial
            color="#F4E9D8"
            transparent
            opacity={0.14}
            roughness={0.05}
            metalness={0.12}
            envMapIntensity={1.8}
          />
        </mesh>

        {/* Sculpted Gold Necklace Ring + Faceted Solitaire Centerpiece */}
        <group ref={pedestalJewelRef} position={[0, 1.16, 0]}>
          {/* Stacked 22K Gold Choker Collars */}
          <mesh rotation={[Math.PI / 2 - 0.35, 0, 0]}>
            <torusGeometry args={[0.19, 0.024, 14, 36]} />
            <meshStandardMaterial
              color="#E7C46F"
              emissive="#C8A45C"
              emissiveIntensity={0.18}
              roughness={0.14}
              metalness={0.96}
              envMapIntensity={2.0}
            />
          </mesh>
          <mesh position={[0, -0.04, 0.02]} rotation={[Math.PI / 2 - 0.35, 0, 0]}>
            <torusGeometry args={[0.14, 0.016, 12, 32]} />
            <meshStandardMaterial
              color="#F0D48C"
              roughness={0.12}
              metalness={0.96}
              envMapIntensity={2.0}
            />
          </mesh>
          {/* Floating Diamond Solitaire Prism */}
          <mesh position={[0, 0.14, 0]}>
            <octahedronGeometry args={[0.075, 0]} />
            <meshPhysicalMaterial
              ref={diamondMatRef}
              color="#FFFFFF"
              emissive="#F4E9D8"
              emissiveIntensity={0.22}
              roughness={0.04}
              metalness={0.15}
              clearcoat={1}
              envMapIntensity={2.2}
            />
          </mesh>
        </group>

        {/* Focused Showcase Spotlight Pool */}
        <pointLight position={[0, 2.05, 0.25]} intensity={3.8} distance={3.5} color="#FFF2D6" />
      </group>

      {/* Ribbed Rolling Showroom Shutter */}
      <group ref={shutterGroupRef} position={[0, 1.2, 2.05]}>
        {Array.from({ length: SLAT_COUNT }).map((_, i) => (
          <mesh key={i} position={[0, i * 0.24 - 0.6, 0]}>
            <boxGeometry args={[3.45, 0.21, 0.05]} />
            <meshStandardMaterial color="#191B22" roughness={0.35} metalness={0.75} envMapIntensity={1.2} />
          </mesh>
        ))}
        <mesh position={[0, -0.74, 0.01]}>
          <boxGeometry args={[3.48, 0.06, 0.07]} />
          <meshStandardMaterial color="#C8A45C" roughness={0.2} metalness={0.92} envMapIntensity={1.6} />
        </mesh>
      </group>

      {/* Warm Light Spill Carpet at Doorway */}
      <mesh position={[0, 0.012, 1.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.9, 2.4]} />
        <meshBasicMaterial color="#C8A45C" transparent opacity={0.16} />
      </mesh>

      {/* Warm Golden-Hour Dust Motes */}
      <points ref={dustRef} geometry={dustGeometry}>
        <pointsMaterial color="#F4E9D8" size={0.024} transparent opacity={0.58} sizeAttenuation />
      </points>
    </group>
  );
}
