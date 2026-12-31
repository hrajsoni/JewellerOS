"use client";

import React, { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Generates a realistic Golden-Hour Studio PMREM Environment Map once on mount
 * so highly metallic gold ornaments, brass door arches, and glass showcase tops
 * reflect crisp warm highlights instead of pitch black voids.
 */
function StudioEnvironment() {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color("#141210");

    // Overhead warm champagne ceiling softboxes
    const stripGeo = new THREE.PlaneGeometry(16, 4);
    const warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.0, 1.35) });
    const coolIvoryMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.85, 1.75) });
    const emeraldRimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.28, 0.9, 0.6) });

    const topPanel1 = new THREE.Mesh(stripGeo, warmMat);
    topPanel1.position.set(0, 8, 0);
    topPanel1.rotation.x = Math.PI / 2;
    envScene.add(topPanel1);

    const sideLeft = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), coolIvoryMat);
    sideLeft.position.set(-9, 2, 0);
    sideLeft.rotation.y = Math.PI / 2;
    envScene.add(sideLeft);

    const sideRight = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), warmMat);
    sideRight.position.set(9, 2, 0);
    sideRight.rotation.y = -Math.PI / 2;
    envScene.add(sideRight);

    const backAccent = new THREE.Mesh(new THREE.PlaneGeometry(12, 4), emeraldRimMat);
    backAccent.position.set(0, 1, -10);
    envScene.add(backAccent);

    const target = pmrem.fromScene(envScene, 0.04);
    const prevEnv = scene.environment;
    scene.environment = target.texture;

    return () => {
      scene.environment = prevEnv;
      target.dispose();
      pmrem.dispose();
      stripGeo.dispose();
      warmMat.dispose();
      coolIvoryMat.dispose();
      emeraldRimMat.dispose();
    };
  }, [gl, scene]);

  return null;
}

/**
 * Continuous Showroom Interior Atmosphere:
 * Quiet-luxury Indian showroom at golden hour (#0B0B0C obsidian stone,
 * #C8A45C antique gold studio key pools, #0F3D2E emerald velvet runner),
 * tuned fog distance so Entrance & Counter gleam crisply on frame 1.
 */
export function Lighting() {
  return (
    <>
      <color attach="background" args={["#0B0B0C"]} />
      <fog attach="fog" args={["#0B0B0C", 10, 32]} />

      <StudioEnvironment />

      <ambientLight intensity={0.62} color="#F4E9D8" />
      <hemisphereLight args={["#F4E9D8", "#15120D", 0.55]} />

      {/* Warm golden-hour key light */}
      <directionalLight position={[4.5, 8, 6]} intensity={1.85} color="#FFF0D4" />
      <directionalLight position={[-4, 5, 2]} intensity={0.75} color="#E6C275" />

      {/* Focused chapter illumination along the walkthrough aisle */}
      <pointLight position={[0, 2.7, 1.8]} intensity={5.5} distance={10} color="#FFE4AD" />
      <pointLight position={[0.7, 2.5, -4.3]} intensity={6.5} distance={10} color="#FFF3DC" />
      <pointLight position={[-0.7, 2.6, -9.2]} intensity={5.2} distance={10} color="#34D399" />
      <pointLight position={[0.7, 2.3, -14.0]} intensity={5.6} distance={10} color="#F3C969" />
      <pointLight position={[-0.6, 2.4, -19.0]} intensity={4.8} distance={10} color="#34D399" />
      <pointLight position={[0.6, 2.4, -24.0]} intensity={5.2} distance={10} color="#F4E9D8" />
      <pointLight position={[0, 2.8, -28.8]} intensity={6.0} distance={12} color="#F4E9D8" />

      {/* Continuous Polished Obsidian Terrazzo Floor + Brass Inlays */}
      <group position={[0, 0, -13]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
          <planeGeometry args={[18, 48]} />
          <meshStandardMaterial
            color="#101116"
            roughness={0.22}
            metalness={0.45}
            envMapIntensity={1.25}
          />
        </mesh>

        {/* Crisp Gold Brass Aisle Borders */}
        <mesh position={[-2.05, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.045, 44]} />
          <meshStandardMaterial
            color="#D4AF37"
            emissive="#C8A45C"
            emissiveIntensity={0.2}
            roughness={0.18}
            metalness={0.94}
          />
        </mesh>
        <mesh position={[2.05, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.045, 44]} />
          <meshStandardMaterial
            color="#D4AF37"
            emissive="#C8A45C"
            emissiveIntensity={0.2}
            roughness={0.18}
            metalness={0.94}
          />
        </mesh>

        {/* Royal Emerald Velvet Carpet Runner */}
        <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.5, 42]} />
          <meshStandardMaterial color="#0F3D2E" roughness={0.85} metalness={0.08} />
        </mesh>
      </group>
    </>
  );
}
