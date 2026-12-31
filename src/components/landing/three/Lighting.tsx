"use client";

import React from "react";

/**
 * Continuous Showroom Interior Atmosphere:
 * Quiet-luxury Indian showroom at golden hour (#0B0B0C charcoal void,
 * #C8A45C antique gold pools, #0F3D2E emerald velvet bounce, #7A1F2B ruby accent),
 * paired with inlaid terrazzo floor strips running continuously down -Z.
 */
export function Lighting() {
  return (
    <>
      <color attach="background" args={["#0B0B0C"]} />
      <fog attach="fog" args={["#0B0B0C", 5, 22]} />

      <ambientLight intensity={0.42} color="#F4E9D8" />

      {/* Warm golden-hour directional showroom key */}
      <directionalLight position={[4, 7, 6]} intensity={1.35} color="#F4E9D8" />

      {/* Continuous zone key pools placed cleanly along -Z chapters */}
      <pointLight position={[0.4, 2.8, 1.5]} intensity={3.8} distance={9} color="#C8A45C" />
      <pointLight position={[0.8, 2.4, -4.2]} intensity={4.2} distance={8} color="#F4E9D8" />
      <pointLight position={[-0.8, 2.6, -9.0]} intensity={3.6} distance={8} color="#197A56" />
      <pointLight position={[0.9, 2.2, -13.8]} intensity={3.8} distance={8} color="#C8A45C" />
      <pointLight position={[-0.6, 2.4, -18.8]} intensity={3.4} distance={8} color="#197A56" />
      <pointLight position={[0.7, 2.3, -23.8]} intensity={3.6} distance={8} color="#C8A45C" />
      <pointLight position={[0, 2.8, -28.8]} intensity={4.5} distance={10} color="#F4E9D8" />

      {/* Continuous Showroom Terrazzo Floor + Brass Inlay Aisle Guides */}
      <group position={[0, 0, -13]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
          <planeGeometry args={[18, 48]} />
          <meshStandardMaterial color="#0D0E12" roughness={0.52} metalness={0.22} />
        </mesh>

        {/* Left & Right Fine Gold Brass Floor Inlays */}
        <mesh position={[-2.1, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.035, 44]} />
          <meshStandardMaterial color="#C8A45C" roughness={0.25} metalness={0.85} />
        </mesh>
        <mesh position={[2.1, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.035, 44]} />
          <meshStandardMaterial color="#C8A45C" roughness={0.25} metalness={0.85} />
        </mesh>

        {/* Emerald Velvet Runner Strip */}
        <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.45, 42]} />
          <meshStandardMaterial color="#0F3D2E" roughness={0.92} metalness={0.04} />
        </mesh>
      </group>
    </>
  );
}
