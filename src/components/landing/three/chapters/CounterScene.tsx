"use client";

import React, { useLayoutEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";

const BANGLE_COUNT = 8;

export function CounterScene() {
  const invoiceCardRef = useRef<THREE.Mesh>(null!);
  const tagGroupRef = useRef<THREE.Group>(null!);
  const trayGroupRef = useRef<THREE.Group>(null!);
  const banglesRef = useRef<THREE.InstancedMesh>(null!);

  const invoiceMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const tagMatRef = useRef<THREE.MeshStandardMaterial>(null!);
  const trayMatRef = useRef<THREE.MeshStandardMaterial>(null!);

  const { intensity: cardHl, explodedOffset: cardExp } = useObjectHighlight("invoiceCard");
  const { intensity: tagHl, explodedOffset: tagExp } = useObjectHighlight("thermalTag");
  const { intensity: trayHl, explodedOffset: trayExp } = useObjectHighlight("counterTray");

  // Populate instanced gold bangles neatly angled on the velvet counter tray
  useLayoutEffect(() => {
    const mesh = banglesRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < BANGLE_COUNT; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      dummy.position.set((col - 1.5) * 0.14, 0.04, (row - 0.5) * 0.16);
      dummy.rotation.set(Math.PI / 2 - 0.25, 0, (col - 1.5) * 0.1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame((state, delta) => {
    const arrive = scrollState.arrive.counter ?? 0;
    const leave = scrollState.leave.counter ?? 0;
    const reveal = clamp01((arrive - 0.35) / 0.65);
    const exit = clamp01(leave / 0.45);

    if (invoiceCardRef.current) {
      invoiceCardRef.current.position.z = -0.15 + 0.45 * (1 - reveal) + 0.2 * exit;
      invoiceCardRef.current.position.y = 0.99 + cardExp.current * 0.32;
      invoiceCardRef.current.rotation.y = -0.25 * (1 - reveal);
      invoiceCardRef.current.scale.setScalar(0.92 + 0.08 * reveal);
    }

    if (tagGroupRef.current) {
      tagGroupRef.current.rotation.y += delta * 0.65;
      tagGroupRef.current.position.y = 1.18 + tagExp.current * 0.44 + Math.sin(state.clock.elapsedTime * 2.0) * 0.025;
    }

    if (trayGroupRef.current) {
      trayGroupRef.current.position.y = 0.94 + trayExp.current * 0.18;
    }

    if (invoiceMatRef.current) {
      invoiceMatRef.current.emissiveIntensity = 0.12 + cardHl.current * 0.85;
    }
    if (tagMatRef.current) {
      tagMatRef.current.emissiveIntensity = 0.25 + tagHl.current * 0.95;
    }
    if (trayMatRef.current) {
      trayMatRef.current.emissiveIntensity = 0.08 + trayHl.current * 0.7;
    }
  });

  return (
    <group position={[0.45, 0, -4.5]}>
      {/* Main Charcoal & Glass Jewellery Showcase Counter */}
      <mesh position={[0, 0.44, 0]}>
        <boxGeometry args={[2.1, 0.88, 0.95]} />
        <meshStandardMaterial color="#14161D" roughness={0.4} metalness={0.45} />
      </mesh>
      {/* Antique Brass Edge Trim */}
      <mesh position={[0, 0.89, 0]}>
        <boxGeometry args={[2.14, 0.04, 0.98]} />
        <meshStandardMaterial color="#C8A45C" roughness={0.28} metalness={0.86} />
      </mesh>
      {/* Tempered Glass Showcase Top */}
      <mesh position={[0, 0.925, 0]}>
        <boxGeometry args={[2.06, 0.025, 0.9]} />
        <meshPhysicalMaterial
          color="#F4E9D8"
          transparent
          opacity={0.26}
          roughness={0.08}
          metalness={0.1}
        />
      </mesh>

      {/* Emerald Velvet Bangle Tray (Instanced Gold Bangles) */}
      <group ref={trayGroupRef} position={[-0.38, 0.94, 0.04]}>
        <mesh>
          <boxGeometry args={[0.72, 0.035, 0.46]} />
          <meshStandardMaterial
            ref={trayMatRef}
            color="#0F3D2E"
            emissive="#197A56"
            emissiveIntensity={0.08}
            roughness={0.9}
          />
        </mesh>
        <instancedMesh ref={banglesRef} args={[undefined, undefined, BANGLE_COUNT]}>
          <torusGeometry args={[0.048, 0.011, 10, 24]} />
          <meshStandardMaterial color="#E5C16C" roughness={0.2} metalness={0.92} />
        </instancedMesh>
      </group>

      {/* Sliding Ivory Tax Invoice Card */}
      <mesh ref={invoiceCardRef} position={[0.42, 0.99, -0.05]} rotation={[-0.35, -0.1, 0]}>
        <boxGeometry args={[0.56, 0.025, 0.42]} />
        <meshStandardMaterial
          ref={invoiceMatRef}
          color="#F4E9D8"
          emissive="#C8A45C"
          emissiveIntensity={0.12}
          roughness={0.45}
        />
      </mesh>

      {/* Rotating Thermal Code-128 HUID Tag */}
      <group ref={tagGroupRef} position={[0.58, 1.18, 0.22]}>
        <mesh>
          <boxGeometry args={[0.24, 0.14, 0.02]} />
          <meshStandardMaterial
            ref={tagMatRef}
            color="#C8A45C"
            emissive="#C8A45C"
            emissiveIntensity={0.25}
            roughness={0.25}
            metalness={0.82}
          />
        </mesh>
        {/* Dark Barcode Stripe Representation */}
        <mesh position={[0, -0.01, 0.013]}>
          <boxGeometry args={[0.17, 0.045, 0.004]} />
          <meshStandardMaterial color="#0B0B0C" roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
}
