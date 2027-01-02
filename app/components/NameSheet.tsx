"use client";

import { useState } from "react";
import type { Project } from "@/lib/projects";
import Sheet from "./Sheet";

const KINDS = [
  { name: "Living room", what: "a living room", ideas: ["Change the paint", "New sofa", "New floor", "Add a rug", "Tidy it up"] },
  { name: "Kitchen", what: "a kitchen", ideas: ["Paint the cupboards", "New worktops", "New floor", "Add shelves", "Tidy it up"] },
  { name: "Bedroom", what: "a bedroom", ideas: ["Change the paint", "New headboard", "Add wardrobes", "New curtains", "Tidy it up"] },
  { name: "Front of house", what: "the front of a house", ideas: ["Paint the door", "Render the walls", "New windows", "Add a porch", "Add plants"] },
  { name: "Back garden", what: "a garden", ideas: ["Add a patio", "New fence", "Add raised beds", "Add a pergola", "Tidy it up"] },
  { name: "My car", what: "a car", ideas: ["Change the paint", "New wheels", "Add a roof box", "Tint the windows", "Lower it"] },
];

interface Props {
  project: Project;
  onSave: (patch: Partial<Project>) => void;
  onDelete: () => void;
  onClose: () => void;
}

/** Say what a project is of, or delete it. */
export default function NameSheet({ project, onSave, onDelete, onClose }: Props) {
  const [name, setName] = useState(project.name);
  return (
    <Sheet title="What is this?" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const typed = name.trim();
          if (!typed) return;
          const kind = KINDS.find((k) => k.name === typed);
          if (typed !== project.name) {
            onSave({ name: typed, what: kind?.what ?? typed.toLowerCase(), ideas: kind?.ideas ?? project.ideas });
          } else onClose();
        }}
      >
        <div className="ideas">
          {KINDS.map((k) => (
            <button type="button" key={k.name} className={`chip ${name === k.name ? "on" : ""}`} aria-pressed={name === k.name} onClick={() => setName(k.name)}>
              {k.name}
            </button>
          ))}
        </div>
        <div className="in">
          <input aria-label="Project name" maxLength={40} placeholder="Or type a name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="btn" disabled={!name.trim()}>Save</button>
        <button type="button" className="textbtn danger" onClick={onDelete}>Delete project</button>
      </form>
    </Sheet>
  );
}
