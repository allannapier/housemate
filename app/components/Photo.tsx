"use client";

import { useEffect, useRef, useState } from "react";
import { loadPhoto } from "@/lib/photos";
import type { Box, HouseRecord } from "@/lib/types";
import Icon from "./Icon";

/** The URL for a record's picture: bundled artwork, or the photo saved on this device. */
export function usePhotoUrl(record?: Pick<HouseRecord, "photoId" | "photoUrl">): string | undefined {
  const id = record?.photoId;
  const [loaded, setLoaded] = useState<{ id: string; url?: string }>();

  useEffect(() => {
    if (!id) return;
    let live = true;
    loadPhoto(id)
      .then((url) => live && setLoaded({ id, url }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);

  return record?.photoUrl ?? (id && loaded?.id === id ? loaded.url : undefined);
}

export function RecordImage({ record }: { record: HouseRecord }) {
  const url = usePhotoUrl(record);
  if (!url) {
    return (
      <span className="noimg">
        <Icon name="camera" size={28} />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="cover" src={url} alt={record.name} />;
}

/** The photo with the found item ringed, cropped so the ring stays in view. */
export function FoundPhoto({ record, box, label }: { record: HouseRecord; box?: Box; label: string }) {
  const url = usePhotoUrl(record);
  const frame = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ url: string; w: number; h: number }>();
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  let image: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover" };
  let ring: React.CSSProperties | undefined;
  if (natural && natural.url === url && size.w) {
    const scale = Math.max(size.w / natural.w, size.h / natural.h);
    const w = natural.w * scale;
    const h = natural.h * scale;
    const offset = (frameSize: number, imageSize: number, centre: number) =>
      Math.min(0, Math.max(frameSize - imageSize, frameSize / 2 - centre * imageSize));
    const left = offset(size.w, w, box ? box.x + box.w / 2 : 0.5);
    const top = offset(size.h, h, box ? box.y + box.h / 2 : 0.5);
    image = { position: "absolute", left, top, width: w, height: h, maxWidth: "none" };
    if (box) {
      ring = { left: left + box.x * w, top: top + box.y * h, width: box.w * w, height: box.h * h };
    }
  }

  return (
    <div className="photo found" ref={frame}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={`${record.name} showing ${label}`}
          style={image}
          onLoad={(e) => setNatural({ url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        />
      ) : (
        <span className="noimg">
          <Icon name="camera" size={40} />
        </span>
      )}
      {ring && (
        <>
          <span className="ring" style={ring} />
          <span
            className="tag"
            style={{
              left: Math.max(8, Math.min((ring.left as number) + 16, size.w - 180)),
              top: Math.min((ring.top as number) + (ring.height as number) + 8, size.h - 40),
            }}
          >
            <i />
            {label}
          </span>
        </>
      )}
    </div>
  );
}
