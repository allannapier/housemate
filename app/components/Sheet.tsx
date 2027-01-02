"use client";

import { useEffect, useRef } from "react";
import Icon from "./Icon";

interface Props {
  title: string;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}

/** A panel up from the bottom of a phone, or in the middle of a bigger screen. */
export default function Sheet({ title, onClose, className = "", children }: Props) {
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // Not over a field that has asked for the focus itself.
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      before?.focus();
    };
  }, []);

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <section className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <div className="grab" />
        <div className="sheethead">
          <h2>{title}</h2>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </>
  );
}
