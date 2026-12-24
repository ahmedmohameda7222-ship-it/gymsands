"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Inline, layout-stable feedback only while the link's route is pending. */
export function RouteLinkLabel({ children, className }: { children: ReactNode; className?: string }) {
  const { pending } = useLinkStatus();
  return <span aria-busy={pending || undefined} className={cn(className, pending && "motion-safe:animate-pulse underline decoration-dotted underline-offset-4")}>{children}</span>;
}
