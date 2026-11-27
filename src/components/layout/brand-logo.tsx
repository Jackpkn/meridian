"use client";

import React from "react";

export function BrandLogo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className="h-7 w-7 shrink-0"
        aria-hidden="true"
      >
        <rect
          width="64"
          height="64"
          rx="14"
          className="fill-accent"
        />
        <circle
          cx="32"
          cy="32"
          r="19"
          className="stroke-accent-fg"
          strokeWidth="3.1"
        />
        <ellipse
          cx="32"
          cy="32"
          rx="8.5"
          ry="19"
          className="stroke-accent-fg"
          strokeWidth="2.4"
        />
        <line
          x1="13"
          y1="32"
          x2="51"
          y2="32"
          className="stroke-accent-fg"
          strokeWidth="2.4"
        />
        <circle cx="32" cy="32" r="4.2" fill="#D4A853" />
      </svg>
      <span className="flex flex-col leading-none">
        <span className="font-serif text-[19px] font-semibold tracking-tight text-ink">
          Meridian
        </span>
        <span className="mt-0.5 font-mono text-[8.5px] font-medium uppercase tracking-[0.2em] text-gold">
          Wealth Intelligence
        </span>
      </span>
    </span>
  );
}
