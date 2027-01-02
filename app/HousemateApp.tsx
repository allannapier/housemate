"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { openAudio, type Audio } from "@/lib/audio";
import type { Ask } from "@/lib/live";
import { filePhoto } from "@/lib/photos";
import { titleOf } from "@/lib/projects";
import { useProjects } from "@/lib/useProjects";
import Home from "./components/Home";
import Logo from "./components/Logo";
import ProjectScreen, { type SheetName } from "./components/ProjectScreen";

// Loaded only when someone taps "Talk it through".
const Talk = dynamic(() => import("./components/Talk"), { ssr: false });

type View =
  | { name: "home" | "talk" }
  | { name: "project"; id: string; sheet?: SheetName; find?: string };

interface Props {
  /** The signed-in account. Not set in a demo, or when sign-in isn't set up. */
  email?: string;
  /** Set in a demo. */
  demoId?: string;
}

export default function App({ email, demoId }: Props) {
  const { projects, busy, looking, errors, found, create, remodel, undo, remove, update, openExample } = useProjects(email, demoId);
  const [view, setView] = useState<View>({ name: "home" });
  const depth = useRef(0);
  /** Why a photo couldn't be added. */
  const [problem, setProblem] = useState("");

  // Talk it through
  const audio = useRef<Audio>(undefined);
  /** The project the last change or photo went to. `kept` is a photo waiting for its change. */
  const talk = useRef({ id: "", kept: false, queue: Promise.resolve() });
  const [talkId, setTalkId] = useState("");
  const [talkError, setTalkError] = useState("");

  useEffect(() => {
    // Keep the phone's back button working between screens and sheets.
    const onPop = (e: PopStateEvent) => {
      depth.current = e.state?.depth ?? 0;
      setView(e.state?.view ?? { name: "home" });
      setProblem("");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // A reload stays on the project it was on. A conversation can't be picked up again.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const state = window.history.state;
    if (!state?.view) return;
    depth.current = state.depth;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (state.view.name === "project") setView(state.view);
    else if (state.depth > 0) window.history.go(-state.depth);
  }, []);

  // Braces matter: newer browsers return a promise from scrollTo, which React would treat as a cleanup.
  const screenKey = view.name === "project" ? view.id : view.name;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screenKey]);

  function go(next: View) {
    depth.current += 1;
    window.history.pushState({ view: next, depth: depth.current }, "");
    setView(next);
    setProblem("");
  }
  /** Swap this screen for another, so that Back skips it. */
  function replace(next: View) {
    window.history.replaceState({ view: next, depth: depth.current }, "");
    setView(next);
  }
  const back = () => window.history.back();
  const goHome = () => {
    if (depth.current > 0) window.history.go(-depth.current);
    else setView({ name: "home" });
  };

  async function addPhoto(file: File) {
    setProblem("");
    const url = await filePhoto(file).catch(() => null);
    if (!url) return setProblem("Couldn’t open that photo.");
    try {
      go({ name: "project", id: await create(url) });
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  function startTalk() {
    audio.current = openAudio();
    talk.current = { id: "", kept: false, queue: Promise.resolve() };
    setTalkId("");
    setTalkError("");
    go({ name: "talk" });
  }

  /** One thing at a time, so that two quick requests don't make two projects. */
  function inTurn(run: () => Promise<void>) {
    const current = talk.current;
    current.queue = current.queue.then(run).catch((err: Error) => setTalkError(err.message));
  }

  function ask({ request, subject, same }: Ask, still: string) {
    const current = talk.current;
    inTurn(async () => {
      setTalkError("");
      let id = current.id;
      if (!current.kept && (!same || !id)) id = await create(still, subject);
      current.id = id;
      current.kept = false;
      setTalkId(id);
      // Not waited for: the next thing they say may be about something else.
      remodel(id, { request, items: [] });
    });
  }

  function keepPhoto(still: string) {
    const current = talk.current;
    inTurn(async () => {
      setTalkError("");
      current.id = await create(still);
      current.kept = true;
      setTalkId(current.id);
    });
  }

  async function done() {
    const current = talk.current;
    await current.queue;
    if (current.id) replace({ name: "project", id: current.id });
    else back();
  }

  if (!projects) {
    return (
      <div className="screen">
        <header className="bar">
          <Logo />
        </header>
      </div>
    );
  }

  if (view.name === "talk") {
    const project = projects.find((p) => p.id === talkId);
    return (
      <Talk
        audio={audio.current}
        project={project}
        busy={!!busy[talkId]}
        error={talkError || errors[talkId]}
        onAsk={ask}
        onPhoto={keepPhoto}
        onOpen={done}
        onDone={done}
        onBack={back}
      />
    );
  }

  const project = view.name === "project" ? projects.find((p) => p.id === view.id) : undefined;
  if (view.name === "project" && project) {
    const { id } = project;
    return (
      <ProjectScreen
        key={id}
        project={project}
        busy={!!busy[id]}
        looking={looking.includes(id)}
        error={errors[id]}
        found={found}
        sheet={view.sheet}
        find={view.find}
        onBack={goHome}
        onSheet={(sheet, find) => go({ name: "project", id, sheet, find })}
        onCloseSheet={back}
        onRemodel={(change, retry) => remodel(id, change, retry)}
        onUndo={() => undo(id)}
        onShow={(shown) => update(id, (p) => ({ ...p, shown }))}
        onRename={(patch) => update(id, (p) => ({ ...p, ...patch }))}
        onDelete={() => {
          if (!window.confirm(`Delete ${titleOf(project)}? Its versions go too.`)) return;
          remove(id);
          goHome();
        }}
      />
    );
  }

  const account = !!(email || demoId) && (
    <form method="post" action="/auth/signout">
      <button className="textbtn">{demoId ? "Leave demo" : "Sign out"}</button>
    </form>
  );
  return (
    <Home
      projects={projects}
      account={account}
      problem={problem}
      onPhoto={addPhoto}
      onTalk={startTalk}
      onOpen={(id) => go({ name: "project", id })}
      onExample={() => go({ name: "project", id: openExample() })}
    />
  );
}
