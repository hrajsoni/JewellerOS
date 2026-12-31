"use client";

import React from "react";

const CORRIDOR_BAYS_Z = [0.5, -3.5, -7.5, -11.5, -15.5, -19.5, -23.5, -27.5];

/**
 * Architectural Indian Showroom Gallery Enclosure:
 * Fluted charcoal walls, warm backlit wall jewellery vitrine alcoves with golden necklace busts,
 * brushed-brass columns, and warm overhead recessed cove lighting ribs receding along -Z.
 */
export function ShowroomArchitecture() {
  return (
    <group>
      {/* Left & Right Showroom Timber/Stone Perimeter Walls */}
      <mesh position={[-3.3, 1.8, -13]}>
        <boxGeometry args={[0.14, 3.8, 42]} />
        <meshStandardMaterial color="#121318" roughness={0.62} metalness={0.18} />
      </mesh>
      <mesh position={[3.3, 1.8, -13]}>
        <boxGeometry args={[0.14, 3.8, 42]} />
        <meshStandardMaterial color="#121318" roughness={0.62} metalness={0.18} />
      </mesh>

      {/* Ceiling & Architectural Cove Beams */}
      <mesh position={[0, 3.55, -13]}>
        <boxGeometry args={[7.0, 0.14, 42]} />
        <meshStandardMaterial color="#0E0F14" roughness={0.7} />
      </mesh>

      {CORRIDOR_BAYS_Z.map((z, idx) => (
        <group key={z} position={[0, 0, z]}>
          {/* Overhead Recessed Warm Golden Cove Light Bar */}
          <mesh position={[0, 3.44, 0]}>
            <boxGeometry args={[3.8, 0.04, 0.14]} />
            <meshStandardMaterial
              color="#FFF0D4"
              emissive="#E5BA64"
              emissiveIntensity={1.6}
              roughness={0.2}
            />
          </mesh>

          {/* Left & Right Champagne Brass Columns */}
          <mesh position={[-2.95, 1.72, 0]}>
            <boxGeometry args={[0.14, 3.45, 0.16]} />
            <meshStandardMaterial
              color="#C8A45C"
              roughness={0.22}
              metalness={0.92}
              envMapIntensity={1.4}
            />
          </mesh>
          <mesh position={[2.95, 1.72, 0]}>
            <boxGeometry args={[0.14, 3.45, 0.16]} />
            <meshStandardMaterial
              color="#C8A45C"
              roughness={0.22}
              metalness={0.92}
              envMapIntensity={1.4}
            />
          </mesh>

          {/* Recessed Illuminated Wall Display Vitrines (alternating bays) */}
          {idx % 2 === 0 && (
            <>
              <group position={[-3.05, 1.55, -1.8]}>
                {/* Alcove Backlight Frame */}
                <mesh>
                  <boxGeometry args={[0.18, 1.35, 1.25]} />
                  <meshStandardMaterial
                    color="#1E1A14"
                    emissive="#C8A45C"
                    emissiveIntensity={0.28}
                    roughness={0.5}
                  />
                </mesh>
                {/* Emerald Velvet Display Bust + Gold Choker inside Vitrine */}
                <mesh position={[0.12, -0.25, 0]}>
                  <cylinderGeometry args={[0.12, 0.18, 0.36, 16]} />
                  <meshStandardMaterial color="#0F3D2E" roughness={0.85} />
                </mesh>
                <mesh position={[0.13, -0.05, 0]} rotation={[Math.PI / 2 - 0.3, 0, Math.PI / 2]}>
                  <torusGeometry args={[0.13, 0.022, 10, 24]} />
                  <meshStandardMaterial
                    color="#E5C16C"
                    emissive="#C8A45C"
                    emissiveIntensity={0.25}
                    roughness={0.14}
                    metalness={0.95}
                    envMapIntensity={1.8}
                  />
                </mesh>
              </group>

              <group position={[3.05, 1.55, -1.8]}>
                <mesh>
                  <boxGeometry args={[0.18, 1.35, 1.25]} />
                  <meshStandardMaterial
                    color="#1E1A14"
                    emissive="#C8A45C"
                    emissiveIntensity={0.28}
                    roughness={0.5}
                  />
                </mesh>
                <mesh position={[-0.12, -0.25, 0]}>
                  <cylinderGeometry args={[0.12, 0.18, 0.36, 16]} />
                  <meshStandardMaterial color="#0F3D2E" roughness={0.85} />
                </mesh>
                <mesh position={[-0.13, -0.05, 0]} rotation={[Math.PI / 2 - 0.3, 0, -Math.PI / 2]}>
                  <torusGeometry args={[0.13, 0.022, 10, 24]} />
                  <meshStandardMaterial
                    color="#E5C16C"
                    emissive="#C8A45C"
                    emissiveIntensity={0.25}
                    roughness={0.14}
                    metalness={0.95}
                    envMapIntensity={1.8}
                  />
                </mesh>
              </group>
            </>
          )}
        </group>
      ))}
    </group>
  );
}
