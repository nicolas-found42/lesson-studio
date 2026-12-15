import { headers } from "next/headers";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { isValidRenderToken } from "@/lib/render-token";
import RenderSlide from "./RenderSlide";

async function Guarded() {
  if (!isValidRenderToken((await headers()).get("x-render-token"))) notFound();
  return <RenderSlide />;
}

export default function RenderSlidePage() {
  return <Suspense fallback={null}><Guarded /></Suspense>;
}
