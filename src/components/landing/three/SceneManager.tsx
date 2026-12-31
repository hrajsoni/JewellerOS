"use client";

import React from "react";
import { Lighting } from "./Lighting";
import { ShowroomArchitecture } from "./ShowroomArchitecture";
import { CameraRig } from "./CameraRig";
import { EntranceScene } from "./chapters/EntranceScene";
import { CounterScene } from "./chapters/CounterScene";
import { VaultScene } from "./chapters/VaultScene";
import { KarigarScene } from "./chapters/KarigarScene";
import { GirviScene } from "./chapters/GirviScene";
import { BackOfficeScene } from "./chapters/BackOfficeScene";
import { OwnerDeskScene } from "./chapters/OwnerDeskScene";

export function SceneManager() {
  return (
    <>
      <Lighting />
      <ShowroomArchitecture />
      <CameraRig />
      <EntranceScene />
      <CounterScene />
      <VaultScene />
      <KarigarScene />
      <GirviScene />
      <BackOfficeScene />
      <OwnerDeskScene />
    </>
  );
}
