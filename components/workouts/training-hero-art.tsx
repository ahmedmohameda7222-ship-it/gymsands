"use client";

import { useId } from "react";

// Original decorative artwork from the approved Plaivra preview. It carries no data.
export function TrainingHeroArt() {
  const gradient = useId();
  return (
    <svg data-ios-training-art className="hidden" viewBox="0 0 160 160" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--ios-training-art-light)" />
          <stop offset=".48" stopColor="var(--ios-training-art-middle)" />
          <stop offset="1" stopColor="var(--ios-training-art-dark)" />
        </linearGradient>
      </defs>
      <circle cx="90" cy="77" r="62" stroke="currentColor" opacity=".1" />
      <circle cx="90" cy="77" r="45" stroke="currentColor" opacity=".13" />
      <g transform="rotate(-35 80 80)">
        <rect x="26" y="72" width="110" height="17" rx="8" fill={`url(#${gradient})`} />
        <rect x="30" y="43" width="25" height="75" rx="12" fill="var(--ios-training-art-dark)" />
        <rect x="23" y="43" width="23" height="75" rx="11" fill={`url(#${gradient})`} />
        <rect x="15" y="55" width="14" height="51" rx="7" fill={`url(#${gradient})`} />
        <rect x="107" y="43" width="25" height="75" rx="12" fill="var(--ios-training-art-dark)" />
        <rect x="100" y="43" width="23" height="75" rx="11" fill={`url(#${gradient})`} />
        <rect x="128" y="55" width="14" height="51" rx="7" fill={`url(#${gradient})`} />
        <path d="M64 76h28" stroke="white" strokeOpacity=".65" strokeLinecap="round" />
      </g>
    </svg>
  );
}
