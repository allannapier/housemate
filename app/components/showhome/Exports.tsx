"use client";

import { useEffect, useState } from "react";
import { canShare, download, fileName, renderPhoto } from "@/lib/exportImage";
import type { RoomPictures } from "./usePictures";
import Icon from "../Icon";

export function CopyButton({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState("");
  return (
    <button
      className="textbtn"
      aria-label={`Copy ${what}`}
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setDone("Copied"),
          () => setDone("Select and copy")
        )
      }
    >
      {done || "Copy"}
    </button>
  );
}

/**
 * The photos of a pack, ready to save. They are made before the tap, as a phone only
 * opens its share sheet straight from one.
 */
export function Photos({
  pictures,
  mark,
  shape,
}: {
  pictures: RoomPictures[];
  /** Draw "AI-staged" in the corner. It is written into the file either way. */
  mark: boolean;
  shape?: number;
}) {
  const [made, setMade] = useState<{ files: File[]; urls: string[] }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    setMade(undefined);
    setFailed(false);
    (async () => {
      const files: File[] = [];
      for (const [i, p] of pictures.entries()) {
        const src = p.after ?? p.before;
        if (!src) continue;
        const bytes = await renderPhoto(src, {
          // An example always says so; it isn't anyone's home.
          mark: mark || p.mark === "Example" ? p.mark : "",
          aiStaged: p.mark === "AI-staged",
          shape,
        });
        files.push(new File([bytes], fileName(i + 1, p.name, p.mark), { type: "image/jpeg" }));
        urls.push(URL.createObjectURL(files[files.length - 1]));
      }
      if (live) setMade({ files, urls });
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [pictures, mark, shape]);

  if (failed) return <p className="error" role="alert">Couldn’t prepare the photos.</p>;
  if (!made) return <p className="muted small" role="status">Preparing photos…</p>;
  return (
    <>
      <ul className="exports" aria-label="Photos">
        {made.urls.map((url, i) => (
          <li key={url}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={made.files[i].name} />
          </li>
        ))}
      </ul>
      <div className="pair">
        <button className="btn sec" onClick={() => download(made.files)}>
          <Icon name="down" />
          Download photos
        </button>
        {canShare(made.files) && (
          <button className="btn" onClick={() => navigator.share({ files: made.files }).catch(() => {})}>
            Share photos
          </button>
        )}
      </div>
    </>
  );
}
