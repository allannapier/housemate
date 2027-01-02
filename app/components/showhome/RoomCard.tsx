"use client";

import { useEffect, useState } from "react";
import {
  chosenShot,
  cleanedOf,
  ROOM_NAMES,
  STYLES,
  variantOf,
  type Picture,
  type Room,
} from "@/lib/shoot";
import { pictureUrl } from "@/lib/useShoot";
import Icon from "../Icon";
import BeforeAfter from "./BeforeAfter";

function useUrl(picture?: Picture): string | undefined {
  const id = picture?.id;
  const [loaded, setLoaded] = useState<{ id: string; url?: string }>();
  useEffect(() => {
    if (!picture) return;
    let live = true;
    pictureUrl(picture)
      .then((url) => live && setLoaded({ id: picture.id, url }))
      .catch(() => {});
    return () => {
      live = false;
    };
    // A picture never changes under its id.
  }, [id]);
  return picture?.url ?? (loaded && loaded.id === id ? loaded.url : undefined);
}

function Thumb({ picture, label, on, onClick }: { picture: Picture; label: string; on: boolean; onClick: () => void }) {
  const url = useUrl(picture);
  return (
    <button className={`shot ${on ? "on" : ""}`} aria-label={label} aria-pressed={on} onClick={onClick}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img className="cover" src={url} alt="" />}
    </button>
  );
}

interface Props {
  room: Room;
  first: boolean;
  last: boolean;
  /** This room's chosen picture is being made. */
  cleaning: boolean;
  error?: string;
  onChange: (change: (room: Room) => Room) => void;
  onClean: () => void;
  onRetake: (file: File) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}

export default function RoomCard({ room, first, last, cleaning, error, ...on }: Props) {
  const shot = chosenShot(room);
  const cleaned = cleanedOf(room);
  const before = useUrl(shot);
  const after = useUrl(cleaned);
  const name = room.name || "Room";

  return (
    <section className="room" aria-label={name}>
      <div className="roomhead">
        <input
          className="roomname"
          aria-label="Room name"
          list="room-names"
          maxLength={60}
          value={room.name}
          onChange={(e) => on.onChange((r) => ({ ...r, name: e.target.value }))}
        />
        <datalist id="room-names">
          {ROOM_NAMES.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <button className="iconbtn muted" aria-label={`Move ${name} up`} disabled={first} onClick={() => on.onMove(-1)}>
          <Icon name="up" size={20} />
        </button>
        <button className="iconbtn muted" aria-label={`Move ${name} down`} disabled={last} onClick={() => on.onMove(1)}>
          <Icon name="down" size={20} />
        </button>
        <button className="iconbtn muted" aria-label={`Remove ${name}`} onClick={on.onRemove}>
          <Icon name="close" size={20} />
        </button>
      </div>

      <div className="stage">
        {before && after ? (
          <BeforeAfter before={before} after={after} name={name} mark={cleaned?.url ? "Example" : "AI-staged"} />
        ) : (
          <div className="compare">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {before && <img src={before} alt={`${name} before`} />}
            <span className="badge left">{shot.url ? "Example" : "Not cleaned"}</span>
          </div>
        )}
        {cleaning && (
          <div className="reading" role="status">
            <span className="spinner" />
            Gemini is cleaning this room…
          </div>
        )}
      </div>

      <div className="roomtools">
        <div className="seg" role="group" aria-label="How much to change">
          {(["tidy", "staged"] as const).map((mode) => (
            <button key={mode} aria-pressed={room.mode === mode} onClick={() => on.onChange((r) => ({ ...r, mode }))}>
              {mode === "tidy" ? "Tidy" : "Staged"}
            </button>
          ))}
        </div>
        <button className={`chip ${cleaned ? "" : "primary"}`} disabled={cleaning} onClick={on.onClean}>
          <Icon name="spark" size={18} />
          {cleaned ? "Regenerate" : "Clean"}
        </button>
      </div>
      {room.mode === "staged" && (
        <div className="wrapchips" role="group" aria-label="Style">
          {STYLES.map((s) => (
            <button
              key={s.id}
              className={`chip ${room.style === s.id ? "on" : ""}`}
              aria-pressed={variantOf(room) === `staged:${s.id}`}
              onClick={() => on.onChange((r) => ({ ...r, style: s.id }))}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="shots">
        {room.shots.length > 1 &&
          room.shots.map((s, i) => (
            <Thumb
              key={s.id}
              picture={s}
              label={`Use shot ${i + 1}`}
              on={s.id === shot.id}
              onClick={() => on.onChange((r) => ({ ...r, chosen: s.id }))}
            />
          ))}
        {!shot.url && (
          <label className="textbtn filebtn">
            Retake
            <input
              type="file"
              accept="image/*"
              capture="environment"
              aria-label={`Retake ${name}`}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) on.onRetake(file);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>
    </section>
  );
}
