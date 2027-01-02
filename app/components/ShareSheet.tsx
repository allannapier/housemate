"use client";

import { useEffect, useState } from "react";
import { canShare, DESIGN_MARK, download, fileName, loadPicture, renderDesign, renderSideBySide } from "@/lib/exportImage";
import { shownPicture, titleOf, type Project } from "@/lib/projects";
import { recordReel } from "@/lib/video";
import Icon from "./Icon";
import Sheet from "./Sheet";
import { useUrl } from "./useUrl";

const FORMATS = [
  { id: "picture", icon: "image", label: "Before and after picture", note: "One image, side by side" },
  { id: "video", icon: "video", label: "Before and after video", note: "Short vertical wipe" },
  { id: "new", icon: "spark", label: "Just the new look", note: "The design on its own" },
] as const;
type Format = (typeof FORMATS)[number]["id"];

export default function ShareSheet({ project, onClose }: { project: Project; onClose: () => void }) {
  const before = useUrl(project.photo);
  const after = useUrl(shownPicture(project));
  const name = titleOf(project);
  const [format, setFormat] = useState<Format>("picture");
  /** Made before the tap, as a phone only opens its share sheet straight from one. */
  const [made, setMade] = useState<{ format: Format; files: File[] }>();
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!before || !after) return;
    let live = true;
    let cancel = () => {};
    setMade(undefined);
    setError("");
    setProgress(0);
    (async () => {
      let file: File;
      if (format === "video") {
        const [a, b] = await Promise.all([loadPicture(before), loadPicture(after)]);
        if (!live) return;
        const slides = [{ name, before: a, after: b, mark: DESIGN_MARK }];
        // The recorder adds the ending its type needs.
        const recording = recordReel(slides, fileName(name, "before-and-after").replace(/\.jpg$/, ""), setProgress);
        cancel = recording.cancel;
        file = await recording.done;
      } else {
        const bytes = format === "picture" ? await renderSideBySide(before, after) : await renderDesign(after);
        const what = format === "picture" ? "before-and-after" : "design-idea";
        file = new File([bytes], fileName(name, what), { type: "image/jpeg" });
      }
      if (live) setMade({ format, files: [file] });
    })().catch((err: Error) => live && setError(err.message || "Couldn’t make that to share."));
    return () => {
      live = false;
      cancel();
    };
  }, [format, before, after, name]);

  const files = made?.format === format ? made.files : undefined;
  const shareable = !files || canShare(files);

  return (
    <Sheet title="Share this design" onClose={onClose}>
      <div className="sbs">
        {[before, after].map((url, i) => (
          <div className="art" key={i}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {url && <img src={url} alt="" />}
            <span className="badge left">{i ? DESIGN_MARK : "Before"}</span>
          </div>
        ))}
      </div>
      {FORMATS.map((f) => (
        <label key={f.id} className={`opt ${format === f.id ? "sel" : ""}`}>
          <input type="radio" name="format" checked={format === f.id} onChange={() => setFormat(f.id)} />
          <span className="oi">
            <Icon name={f.icon} />
          </span>
          <span className="ot">
            <b>{f.label}</b>
            <span className="muted small">{f.note}</span>
          </span>
        </label>
      ))}
      {error ? (
        <p className="error" role="alert">{error}</p>
      ) : (
        <p className="muted small" role="status">
          {!files && format === "video" ? `Making your video… ${progress}%. Keep this screen open.` : `Every export is marked “${DESIGN_MARK}”.`}
        </p>
      )}
      {shareable && (
        <button className="btn" disabled={!files} onClick={() => files && navigator.share({ files }).catch(() => {})}>
          <Icon name="share" size={20} />
          Share
        </button>
      )}
      <button className={`btn ${shareable ? "sec" : ""}`} disabled={!files} onClick={() => files && download(files)}>
        Save to phone
      </button>
    </Sheet>
  );
}
