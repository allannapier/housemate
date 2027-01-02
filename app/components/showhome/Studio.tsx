"use client";

import { chosenShot, cleanedOf, exampleShoot, variantOf, type Room, type Shoot } from "@/lib/shoot";
import GeminiNote from "../GeminiNote";
import Icon from "../Icon";
import Logo from "../Logo";
import BeforeAfter from "./BeforeAfter";
import RoomCard from "./RoomCard";

export const PROMISE = "We tidy the mess. We don’t hide the house.";

interface Props {
  shoot: Shoot;
  /** Sign out, or leave the demo. */
  account: React.ReactNode;
  busy: string[];
  errors: Record<string, string>;
  /** Why photos couldn't be added. */
  problem: string | null;
  onFilm: () => void;
  onAddPhotos: (files: File[]) => void;
  onExample: () => void;
  onLeaveExample: () => void;
  onRecords: () => void;
  onChange: (id: string, change: (room: Room) => Room) => void;
  onClean: (room: Room) => void;
  onCleanAll: () => void;
  onRetake: (id: string, file: File) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onRemove: (room: Room) => void;
  onDesign: (room: Room) => void;
  onListing: () => void;
  onSocial: () => void;
}

function AddPhotos({ className, onAdd }: { className: string; onAdd: (files: File[]) => void }) {
  return (
    <label className={`${className} filebtn`}>
      <Icon name="camera" />
      Add room photos
      <input
        type="file"
        accept="image/*"
        multiple
        aria-label="Add room photos"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          if (files.length) onAdd(files);
          e.target.value = "";
        }}
      />
    </label>
  );
}

export default function Studio(p: Props) {
  const { rooms, example } = p.shoot;
  const uncleaned = rooms.filter((r) => !cleanedOf(r));
  const cleaning = (room: Room) => p.busy.includes(`${chosenShot(room).id}:${variantOf(room)}`);

  if (!rooms.length) {
    const sample = chosenShot(exampleShoot().rooms[0]);
    return (
      <div className="screen">
        <header className="bar">
          <Logo />
          <div className="actions">{p.account}</div>
        </header>
        <main className="welcome">
          <BeforeAfter before={sample.url!} after={sample.cleaned.tidy!.url!} name="Example kitchen" mark="Example" />
          <div className="centred">
            <h1>Film it as it is.<br />Show it at its best.</h1>
            <p className="muted">Walk round your home. Get clean photos, or try a new sofa or an extension.</p>
            <p className="promise">{PROMISE}</p>
            <GeminiNote>Filming and cleaning by Gemini</GeminiNote>
          </div>
          {p.problem && <p className="error" role="alert">{p.problem}</p>}
        </main>
        <footer className="dock plain">
          <button className="btn" onClick={p.onFilm}>
            <Icon name="video" />
            Film my home
          </button>
          <AddPhotos className="btn sec" onAdd={p.onAddPhotos} />
          <p className="muted small centred">Filming sends your camera and voice to Google. Cleaning sends the photo.</p>
          <div className="links">
            <button className="textbtn" onClick={p.onExample}>See an example</button>
            <button className="textbtn" onClick={p.onRecords}>Home records</button>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="screen studio">
      <header className="bar">
        <Logo />
        <div className="actions">
          <button className="textbtn" onClick={p.onRecords}>Records</button>
          {/* One way out at a time: there isn't room on a phone for both. */}
          {example ? <button className="textbtn" onClick={p.onLeaveExample}>Leave example</button> : p.account}
        </div>
      </header>
      <main>
        <div>
          <h1>{example ? "Example home" : "Your rooms"}</h1>
          <p className="muted small">
            {example ? "A made-up home, drawn. Regenerate asks Gemini for real." : PROMISE}
          </p>
        </div>
        {p.problem && <p className="error" role="alert">{p.problem}</p>}
        {uncleaned.length > 1 && (
          <button className="btn" disabled={uncleaned.some(cleaning)} onClick={p.onCleanAll}>
            <Icon name="spark" />
            Clean all {uncleaned.length} rooms
          </button>
        )}
        {rooms.map((room, i) => (
          <RoomCard
            key={room.id}
            room={room}
            first={i === 0}
            last={i === rooms.length - 1}
            cleaning={cleaning(room)}
            error={p.errors[room.id]}
            onChange={(change) => p.onChange(room.id, change)}
            onClean={() => p.onClean(room)}
            onRetake={(file) => p.onRetake(room.id, file)}
            onMove={(by) => p.onMove(room.id, by)}
            onRemove={() => p.onRemove(room)}
            onDesign={() => p.onDesign(room)}
          />
        ))}
        <div className="addmore">
          <AddPhotos className="btn sec" onAdd={p.onAddPhotos} />
          <button className="btn sec" onClick={p.onFilm}>
            <Icon name="video" />
            Film my home
          </button>
        </div>
        <p className="muted small">Room photos are kept on this phone. Cleaning or remodelling sends the photo to Google.</p>
      </main>
      <footer className="dock row2">
        <button className="btn" onClick={p.onListing}>Listing pack</button>
        <button className="btn" onClick={p.onSocial}>Social pack</button>
      </footer>
    </div>
  );
}
