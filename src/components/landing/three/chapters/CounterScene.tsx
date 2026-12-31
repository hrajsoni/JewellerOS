"use client";

import React, { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clamp01, scrollState } from "../scrollState";
import { useObjectHighlight } from "../useObjectHighlight";
import { getInvoiceCardTexture, getThermalTagTexture } from "../textures";

const BANGLE_COUNT = 10;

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

  const invoiceTex = useMemo(
    () => (typeof document !== "undefined" ? getInvoiceCardTexture() : null),
    []
  );
  const tagTex = useMemo(
    () => (typeof document !== "undefined" ? getThermalTagTexture() : null),
    []
  );

  // Populate 10 instanced 22K gold bangles on the velvet display tray
  useLayoutEffect(() => {
    const mesh = banglesRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < BANGLE_COUNT; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      dummy.position.set((col - 2) * 0.12, 0.045, (row - 0.5) * 0.16);
      dummy.rotation.set(Math.PI / 2 - 0.25, 0, (col - 2) * 0.08);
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
      invoiceCardRef.current.position.y = 1.0 + cardExp.current * 0.34;
      invoiceCardRef.current.rotation.y = -0.25 * (1 - reveal);
      invoiceCardRef.current.scale.setScalar(0.92 + 0.08 * reveal);
    }

    if (tagGroupRef.current) {
      tagGroupRef.current.rotation.y += delta * 0.58;
      tagGroupRef.current.position.y =
        1.22 + tagExp.current * 0.42 + Math.sin(state.clock.elapsedTime * 2.0) * 0.025;
    }

    if (trayGroupRef.current) {
      trayGroupRef.current.position.y = 0.945 + trayExp.current * 0.2;
    }

    if (invoiceMatRef.current) {
      invoiceMatRef.current.emissiveIntensity = 0.2 + cardHl.current * 0.85;
    }
    if (tagMatRef.current) {
      tagMatRef.current.emissiveIntensity = 0.28 + tagHl.current * 0.95;
    }
    if (trayMatRef.current) {
      trayMatRef.current.emissiveIntensity = 0.1 + trayHl.current * 0.7;
    }
  });

  return (
    <group position={[0.45, 0, -4.5]}>
      {/* Main Charcoal & Glass Showcase Counter */}
      <mesh position={[0, 0.44, 0]}>
        <boxGeometry args={[2.15, 0.88, 0.96]} />
        <meshStandardMaterial color="#14161D" roughness={0.35} metalness={0.5} envMapIntensity={1.2} />
      </mesh>
      {/* Reflective Champagne Gold Edge Trim */}
      <mesh position={[0, 0.89, 0]}>
        <boxGeometry args={[2.2, 0.045, 1.0]} />
        <meshStandardMaterial
          color="#E2BC63"
          roughness={0.18}
          metalness={0.94}
          envMapIntensity={1.8}
        />
      </mesh>
      {/* Tempered Showcase Glass Top */}
      <mesh position={[0, 0.93, 0]}>
        <boxGeometry args={[2.1, 0.025, 0.92]} />
        <meshPhysicalMaterial
          color="#F4E9D8"
          transparent
          opacity={0.22}
          roughness={0.05}
          metalness={0.15}
          envMapIntensity={1.9}
        />
      </mesh>

      {/* Emerald Velvet Bangle Tray (10 Reflective Gold Bangles + Mini Necklace Bust) */}
      <group ref={trayGroupRef} position={[-0.38, 0.945, 0.04]}>
        <mesh>
          <boxGeometry args={[0.78, 0.038, 0.48]} />
          <meshStandardMaterial
            ref={trayMatRef}
            color="#0F3D2E"
            emissive="#197A56"
            emissiveIntensity={0.1}
            roughness={0.85}
          />
        </mesh>
        <instancedMesh ref={banglesRef} args={[undefined, undefined, BANGLE_COUNT]}>
          <torusGeometry args={[0.048, 0.011, 12, 28]} />
          <meshStandardMaterial
            color="#E8C268"
            roughness={0.14}
            metalness={0.96}
            envMapIntensity={2.0}
          />
        </instancedMesh>
      </group>

      {/* Upright Velvet Necklace Bust on Left Corner of Counter */}
      <group position={[-0.86, 1.12, -0.18]}>
        <mesh>
          <cylinderGeometry args={[0.075, 0.11, 0.34, 18]} />
          <meshStandardMaterial color="#0F3D2E" roughness={0.88} />
        </mesh>
        <mesh position={[0, 0.06, 0.04]} rotation={[Math.PI / 2 - 0.3, 0, 0]}>
          <torusGeometry args={[0.088, 0.015, 10, 24]} />
          <meshStandardMaterial
            color="#ECCB7B"
            roughness={0.14}
            metalness={0.96}
            envMapIntensity={2.0}
          />
        </mesh>
      </group>

      {/* Sliding Printed Ivory Tax Invoice Card (CanvasTexture) */}
      <mesh ref={invoiceCardRef} position={[0.42, 1.0, -0.05]} rotation={[-0.38, -0.1, 0]}>
        <boxGeometry args={[0.58, 0.025, 0.44]} />
        <meshStandardMaterial
          ref={invoiceMatRef}
          map={invoiceTex}
          emissive="#C8A45C"
          emissiveMap={invoiceTex}
          emissiveIntensity={0.2}
          roughness={0.4}
        />
      </mesh>

      {/* Rotating Thermal Code-128 HUID Tag (CanvasTexture on both faces) */}
      <group ref={tagGroupRef} position={[0.58, 1.22, 0.24]}>
        <mesh>
          <boxGeometry args={[0.3, 0.16, 0.02]} />
          <meshStandardMaterial
            ref={tagMatRef}
            map={tagTex}
            emissive="#F4E9D8"
            emissiveMap={tagTex}
            emissiveIntensity={0.28}
            roughness={0.35}
            metalness={0.2}
          />
        </mesh>
      </group>
    </group>
  );
}
