"use client";

import { useState } from "react";

/** The same view before and after, with a handle to drag between them. */
export default function BeforeAfter({
  before,
  after,
  name,
  mark,
}: {
  before: string;
  after: string;
  name: string;
  /** What the after picture is, e.g. "AI-staged". */
  mark: string;
}) {
  const [at, setAt] = useState(50);
  return (
    <div className="compare">
      {/* eslint-disable @next/next/no-img-element */}
      <img src={before} alt={`${name} before`} />
      <img src={after} alt={`${name} after`} style={{ clipPath: `inset(0 0 0 ${at}%)` }} />
      {/* eslint-enable @next/next/no-img-element */}
      <span className="split" style={{ left: `${at}%` }} aria-hidden />
      <span className="badge left">Before</span>
      <span className="badge right">{mark}</span>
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
