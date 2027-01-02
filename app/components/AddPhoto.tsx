"use client";

import { useState } from "react";
import Icon from "./Icon";

interface Props {
  photoUrl: string;
  rooms: string[];
  room: string;
  note: string;
  reading: false | "first" | "closer";
  error: string | null;
  /** Where the photo will be kept. */
  kept: string;
  onRoom: (room: string) => void;
  onNote: (note: string) => void;
  onCancel: () => void;
  onRetake: () => void;
  onRead: () => void;
}

export default function AddPhoto(p: Props) {
  const [newRoom, setNewRoom] = useState<string | null>(null);
  const rooms = p.room && !p.rooms.includes(p.room) ? [...p.rooms, p.room] : p.rooms;

  function addRoom() {
    const name = newRoom?.trim();
    if (name) p.onRoom(rooms.find((r) => r.toLowerCase() === name.toLowerCase()) ?? name);
    setNewRoom(null);
  }

  return (
    <div className="screen">
      <header className="bar tight">
        <button className="iconbtn" aria-label="Cancel" onClick={p.onCancel}>
          <Icon name="close" />
        </button>
        <h2>New photo</h2>
        <button className="textbtn" onClick={p.onRetake}>Retake</button>
      </header>
      <main style={{ gap: 24 }}>
        <div className="photo hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="cover" src={p.photoUrl} alt="Your photo" />
          {p.reading && (
            <div className="reading" role="status">
              <span className="spinner" />
              {p.reading === "first" ? "Gemini is reading your photo…" : "Gemini is taking a closer look at the small print…"}
            </div>
          )}
        </div>
        <div>
          <span className="l">Which room?</span>
          <div className="wrapchips">
            {rooms.map((r) => (
              <button
                key={r}
                className={`chip ${p.room === r ? "on" : ""}`}
                aria-pressed={p.room === r}
                onClick={() => p.onRoom(p.room === r ? "" : r)}
              >
                {p.room === r && <Icon name="check" size={18} />}
                {r}
              </button>
            ))}
            {newRoom === null ? (
              <button className="chip" onClick={() => setNewRoom("")}>
                <Icon name="plus" size={18} />
                New room
              </button>
            ) : (
              <input
                className="chip newroom"
                aria-label="New room name"
                placeholder="Room name"
                autoFocus
                value={newRoom}
                maxLength={40}
                onChange={(e) => setNewRoom(e.target.value)}
                onBlur={addRoom}
                onKeyDown={(e) => e.key === "Enter" && addRoom()}
              />
            )}
          </div>
        </div>
        <div>
          <label className="l" htmlFor="note">
            Anything to add? <span className="muted optional">Optional</span>
          </label>
          <textarea
            className="in"
            id="note"
            placeholder="e.g. Desk, second drawer"
            value={p.note}
            onChange={(e) => p.onNote(e.target.value)}
          />
        </div>
        <p className="muted small">Gemini reads the photo. It’s {p.kept}.</p>
        {p.error && <p className="error" role="alert">{p.error}</p>}
      </main>
      <footer className="dock">
        <button className="btn" onClick={p.onRead} disabled={!!p.reading}>
          {p.reading ? "Reading the photo…" : <>Read this photo<Icon name="arrow" /></>}
        </button>
      </footer>
    </div>
  );
}
