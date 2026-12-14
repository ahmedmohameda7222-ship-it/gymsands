"use client";

import { useLinkStatus } from "next/link";

/** Pending belongs to the router; aria-current remains tied to the committed URL. */
export function NavigationPendingHint() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span aria-hidden="true" data-navigation-pending className="pointer-events-none absolute inset-0 rounded-[inherit] border border-primary/40 bg-primary/10" />;
}
