"use client";

import { useState } from "react";
import { DESIGN_MARK } from "@/lib/exportImage";
import Icon from "./Icon";

/** The same view before and after, with a handle to drag between them. */
export default function Compare({ before, after, name }: { before: string; after: string; name: string }) {
  const [at, setAt] = useState(38);
  return (
    <div className="compare">
      {/* eslint-disable @next/next/no-img-element */}
      <img src={before} alt={`${name} before`} />
      <img src={after} alt={`${name} after`} style={{ clipPath: `inset(0 0 0 ${at}%)` }} />
      {/* eslint-enable @next/next/no-img-element */}
      <span className="split" style={{ left: `${at}%` }} aria-hidden>
        <i>
          <Icon name="split" size={22} />
        </i>
      </span>
      <span className="badge left">Before</span>
      <span className="badge right">{DESIGN_MARK}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={at}
        aria-label={`Compare ${name} before and after`}
        onChange={(e) => setAt(Number(e.target.value))}
      />
    </div>
  );
}
