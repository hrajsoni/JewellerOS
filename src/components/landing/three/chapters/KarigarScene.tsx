"use client";

import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";

export function KarigarScene() {
  const beamGroupRef = useRef<THREE.Group>(null!);
  const dustRef = useRef<THREE.Points>(null!);
  const ledgerCardRef = useRef<THREE.Mesh>(null!);

  const scaleMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const ledgerMatRef = useRef<THREE.MeshStandardMaterial>(null!);

  const { intensity: scaleHl, explodedOffset: scaleExp } = useObjectHighlight("scale");
  const { intensity: dustHl } = useObjectHighlight("goldDust");
  const { intensity: ledgerHl, explodedOffset: ledgerExp } = useObjectHighlight("ledgerCard");

  const goldDustGeo = useMemo(() => {
    const count = 75;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.sin(i * 4.3) * 0.5) * 0.9;
      arr[i * 3 + 1] = 0.95 + ((i * 0.04) % 0.65);
      arr[i * 3 + 2] = (Math.cos(i * 3.1) * 0.5) * 0.55;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    return g;
  }, []);

  useFrame((state) => {
    const arrive = scrollState.arrive.karigar ?? 0;
    const reveal = clamp01((arrive - 0.35) / 0.65);

    if (beamGroupRef.current) {
      // Scale settles gracefully from tilted state into zeroed fine-metal balance
      const oscillation = Math.sin(state.clock.elapsedTime * 1.6) * (0.14 - 0.11 * reveal);
      beamGroupRef.current.rotation.z = oscillation;
      beamGroupRef.current.position.y = 0.51 + scaleExp.current * 0.25;
    }

    if (dustRef.current) {
      dustRef.current.rotation.y = state.clock.elapsedTime * (0.15 + dustHl.current * 0.45);
    }

    if (ledgerCardRef.current) {
      ledgerCardRef.current.position.y = 0.89 + ledgerExp.current * 0.28;
      ledgerCardRef.current.scale.setScalar(0.88 + 0.12 * reveal);
    }

    if (scaleMatRef.current) {
      scaleMatRef.current.emissiveIntensity = 0.15 + scaleHl.current * 0.85;
    }
    if (ledgerMatRef.current) {
      ledgerMatRef.current.emissiveIntensity = 0.2 + ledgerHl.current * 0.9;
    }
  });

  return (
    <group position={[0.35, 0, -14.0]}>
      {/* Karigar Hardwood Artisan Workbench */}
      <mesh position={[0, 0.42, 0]}>
        <boxGeometry args={[1.9, 0.84, 0.88]} />
        <meshStandardMaterial color="#231914" roughness={0.68} metalness={0.12} />
      </mesh>
      <mesh position={[0, 0.85, 0]}>
        <boxGeometry args={[1.96, 0.04, 0.92]} />
        <meshStandardMaterial color="#35251D" roughness={0.55} />
      </mesh>

      {/* Precision Brass Tula Balance Scale */}
      <group position={[-0.28, 0.87, 0]}>
        {/* Pillar */}
        <mesh position={[0, 0.26, 0]}>
          <cylinderGeometry args={[0.024, 0.04, 0.52, 16]} />
          <meshStandardMaterial color="#E2BC63" roughness={0.18} metalness={0.94} envMapIntensity={1.8} />
        </mesh>
        {/* Cross Beam + Left/Right Weighing Pans */}
        <group ref={beamGroupRef} position={[0, 0.51, 0]}>
          <mesh>
            <boxGeometry args={[0.72, 0.025, 0.025]} />
            <meshStandardMaterial
              ref={scaleMatRef}
              color="#ECCB7B"
              emissive="#C8A45C"
              emissiveIntensity={0.22}
              roughness={0.14}
              metalness={0.96}
              envMapIntensity={2.0}
            />
          </mesh>
          <mesh position={[-0.32, -0.18, 0]}>
            <cylinderGeometry args={[0.12, 0.09, 0.025, 20]} />
            <meshStandardMaterial color="#E5C16C" roughness={0.16} metalness={0.95} envMapIntensity={2.0} />
          </mesh>
          <mesh position={[0.32, -0.18, 0]}>
            <cylinderGeometry args={[0.12, 0.09, 0.025, 20]} />
            <meshStandardMaterial color="#E5C16C" roughness={0.16} metalness={0.95} envMapIntensity={2.0} />
          </mesh>
        </group>
      </group>

      {/* Stacked 999.9 Fine-Gold Artisan Bullion Biscuits */}
      <group position={[0.18, 0.895, 0.16]}>
        <mesh position={[0, 0, 0]} rotation={[0, 0.15, 0]}>
          <boxGeometry args={[0.22, 0.045, 0.11]} />
          <meshStandardMaterial color="#E8C268" roughness={0.14} metalness={0.96} envMapIntensity={2.0} />
        </mesh>
        <mesh position={[0.04, 0.045, -0.02]} rotation={[0, -0.2, 0]}>
          <boxGeometry args={[0.2, 0.042, 0.1]} />
          <meshStandardMaterial color="#F2D483" roughness={0.12} metalness={0.96} envMapIntensity={2.1} />
        </mesh>
      </group>

      {/* Fine Gold Ghatai Dust Particles */}
      <points ref={dustRef} geometry={goldDustGeo}>
        <pointsMaterial color="#E9C46A" size={0.026} transparent opacity={0.78} sizeAttenuation />
      </points>

      {/* Luminous Fine-Metal Ledger Card */}
      <mesh ref={ledgerCardRef} position={[0.52, 0.89, 0.08]} rotation={[-0.18, -0.18, 0]}>
        <boxGeometry args={[0.48, 0.025, 0.34]} />
        <meshStandardMaterial
          ref={ledgerMatRef}
          color="#F4E9D8"
          emissive="#C8A45C"
          emissiveIntensity={0.2}
          roughness={0.42}
        />
      </mesh>
    </group>
  );
}
