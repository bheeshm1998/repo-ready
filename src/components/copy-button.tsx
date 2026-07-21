"use client";

import { useState } from "react";

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1_500);
  }

  return <button className="copy-button" type="button" onClick={() => void copy()}>{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}</button>;
}
