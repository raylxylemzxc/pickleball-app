"use client";

import { useEffect, useRef, useState } from "react";

export function usePhotoCarousel(imageCount: number) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (activeIndex !== null && !dialog.open) dialog.showModal();
    if (activeIndex === null && dialog.open) dialog.close();
  }, [activeIndex]);

  useEffect(() => {
    if (activeIndex === null || imageCount < 1) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowRight") setActiveIndex(index => index === null ? null : (index + 1) % imageCount);
      if (event.key === "ArrowLeft") setActiveIndex(index => index === null ? null : (index - 1 + imageCount) % imageCount);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeIndex, imageCount]);

  function close() { setActiveIndex(null); }
  function move(direction: -1 | 1) {
    setActiveIndex(index => index === null ? null : (index + direction + imageCount) % imageCount);
  }

  return { activeIndex, dialogRef, open: setActiveIndex, close, move };
}
