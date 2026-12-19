"use client";

import { useEffect } from "react";
import EditorMenusAndPopovers from "./overlays/EditorMenusAndPopovers";
import EditorCoreModals from "./overlays/EditorCoreModals";
import EditorPdfModals from "./overlays/EditorPdfModals";

export default function EditorOverlays({ onReady }) {
  useEffect(() => {
    onReady?.();
  }, [onReady]);

  return (
    <>
      <EditorMenusAndPopovers />
      <EditorCoreModals />
      <EditorPdfModals />
    </>
  );
}
