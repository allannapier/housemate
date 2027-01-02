"use client";

import { EXAMPLE_ID } from "@/lib/example";
import { countLabel, shownPicture, titleOf, type Project } from "@/lib/projects";
import Icon from "./Icon";
import Logo from "./Logo";
import Thumb from "./Thumb";

interface Props {
  projects: Project[];
  /** Sign out, or leave the demo. */
  account: React.ReactNode;
  /** Why a photo couldn't be added. */
  problem: string;
  onPhoto: (file: File) => void;
  onTalk: () => void;
  onOpen: (id: string) => void;
  onExample: () => void;
}

/** A button that opens the camera, or the phone's photos. */
function PhotoButton(p: { label: string; icon: "camera" | "image"; camera?: boolean; className: string; onPhoto: (file: File) => void }) {
  return (
    <label className={`${p.className} filebtn`}>
      <Icon name={p.icon} size={p.camera ? 20 : 18} />
      {p.label}
      <input
        type="file"
        accept="image/*"
        capture={p.camera ? "environment" : undefined}
        aria-label={p.label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) p.onPhoto(file);
          e.target.value = "";
        }}
      />
    </label>
  );
}

export default function Home(p: Props) {
  return (
    <div className="screen home">
      <header className="bar">
        <Logo />
        <div className="actions">{p.account}</div>
      </header>
      <main>
        <div>
          <h1>See it changed before you change it</h1>
          <p className="muted">A room, the front of a house, your car. Start with a photo.</p>
        </div>
        {p.problem && <p className="error" role="alert">{p.problem}</p>}
        <h2>Your projects</h2>
        <ul className="grid" aria-label="Your projects">
          {p.projects
            .filter((project) => project.id !== EXAMPLE_ID)
            .map((project) => (
              <li key={project.id}>
                <button className="card" onClick={() => p.onOpen(project.id)}>
                  <Thumb className="art" picture={shownPicture(project)} />
                  <span className="t">
                    <b>{titleOf(project)}</b>
                    <span className="muted small">{countLabel(project)}</span>
                  </span>
                </button>
              </li>
            ))}
          <li>
            <button className="card" onClick={p.onExample}>
              <Thumb className="art" picture={{ id: "ex-card", url: "/example/card.svg" }} />
              <span className="t">
                <b>Try an example</b>
                <span className="muted small">No photo needed</span>
              </span>
            </button>
          </li>
        </ul>
      </main>
      <footer className="dock">
        <PhotoButton label="Take a photo" icon="camera" camera className="btn" onPhoto={p.onPhoto} />
        <div className="two">
          <PhotoButton label="Upload" icon="image" className="btn sec" onPhoto={p.onPhoto} />
          <button className="btn sec" onClick={p.onTalk}>
            <Icon name="mic" size={20} />
            Talk it through
          </button>
        </div>
      </footer>
    </div>
  );
}
