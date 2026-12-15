"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { shrinkImage } from "@/lib/image-shrink";
import { postImage } from "@/lib/post-image";

type Picture = { src: string; width: number; height: number };

export function usePictureUpload(
  lessonId: string, disabled: boolean, remaining: number, onPicture: (picture: Picture) => void,
  notify: (message: string | null) => void, onBusy?: (busy: boolean) => void,
) {
  const lock = useRef(false);
  const [uploading, setUploading] = useState(false);

  async function upload(files: File[]) {
    if (disabled || lock.current || !files.length) return;
    lock.current = true;
    setUploading(true);
    onBusy?.(true);
    notify(null);
    const issues: string[] = [];
    try {
      let slots = remaining;
      for (const file of files) {
        if (slots <= 0) {
          issues.push("No more pictures fit. Remove one before adding another.");
          break;
        }
        const small = await shrinkImage(file);
        if (!small) { issues.push("Use a PNG, JPG or WebP picture."); continue; }
        const body = new FormData();
        body.append("file", small.blob, small.name);
        body.append("lessonId", lessonId);
        const { ok, out } = await postImage(body);
        if (!ok || !out?.src) {
          issues.push(out?.error ?? "Couldn't add the picture. Try again.");
          continue;
        }
        slots--;
        onPicture({ src: out.src, width: small.width, height: small.height });
      }
    } finally {
      if (issues.length) notify([...new Set(issues)].join(" "));
      lock.current = false;
      setUploading(false);
      onBusy?.(false);
    }
  }

  const paste = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target;
    if (disabled || uploading || (target instanceof HTMLElement &&
      (target.isContentEditable || target.matches("input, textarea, select")))) return;
    const pictures = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith("image/"));
    if (!pictures.length) return;
    event.preventDefault();
    void upload(pictures);
  });
  useEffect(() => {
    const listener = (event: ClipboardEvent) => paste(event);
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  }, []);
  return { upload, uploading };
}
