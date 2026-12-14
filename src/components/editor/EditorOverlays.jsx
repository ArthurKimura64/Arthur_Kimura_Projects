"use client";

import EditorMenusAndPopovers from "./overlays/EditorMenusAndPopovers";
import EditorCoreModals from "./overlays/EditorCoreModals";
import EditorPdfModals from "./overlays/EditorPdfModals";

export default function EditorOverlays() {
  return (
    <>
      <EditorMenusAndPopovers />
      <EditorCoreModals />
      <EditorPdfModals />
    </>
  );
}
