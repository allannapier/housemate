"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { exampleHome } from "@/lib/exampleHome";
import { addRecords, DEFAULT_ROOMS, emptyHome, markDone, roomFrom, today, tourRecords, upgradeV1 } from "@/lib/home";
import { mergeCloseup, needsCloseup } from "@/lib/analysis";
import type { Capture } from "@/lib/live"; // types only: the tour's code loads on tap
import { choosePhotoStore, closerLook, deletePhoto, readPhoto, savePhoto, type Photo } from "@/lib/photos";
import { uid, type AnalyseResult, type AskResult, type CloseupResult, type Home, type HouseRecord } from "@/lib/types";
import AddPhoto from "./components/AddPhoto";
import CheckSave, { type Draft } from "./components/CheckSave";
import Device from "./components/Device";
import FirstVisit from "./components/FirstVisit";
import HomeScreen, { type Asked } from "./components/HomeScreen";
import Reminders from "./components/Reminders";
import { usePhotoUrl } from "./components/Photo";

// Loaded only when someone taps "Tour my home".
const Tour = dynamic(() => import("./components/Tour"), { ssr: false });

const STORAGE_KEY = "housemate-home-v2";
const OLD_STORAGE_KEY = "housemate-profile-v1";
/** A demo's home stays in this tab, apart from the real one. Also cleared by the sign-in page. */
const DEMO_STORAGE_KEY = "housemate-demo";

type View =
  | { name: "home" | "add" | "check" | "reminders" }
  /** `live` marks the entry added by Start, which is removed when the tour ends. */
  | { name: "tour"; live?: boolean }
  | { name: "device"; id: string };

function storedHome(demoId?: string): Home {
  try {
    if (demoId) {
      const demo = JSON.parse(sessionStorage.getItem(DEMO_STORAGE_KEY) ?? "null");
      return demo?.id === demoId ? (demo.home as Home) : emptyHome();
    }
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved) as Home;
    const old = localStorage.getItem(OLD_STORAGE_KEY);
    if (old) return upgradeV1(JSON.parse(old));
  } catch {
    /* unreadable: start fresh */
  }
  return emptyHome();
}

async function post<T>(url: string, body: unknown, fallback: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) throw new Error(data?.error ?? fallback);
  return data as T;
}

interface Props {
  /** False only under `next dev` with sign-in not set up. */
  signedIn: boolean;
  /** Set in a demo. */
  demoId?: string;
}

export default function App({ signedIn, demoId }: Props) {
  const [home, setHome] = useState<Home | null>(null);
  const [view, setView] = useState<View>({ name: "home" });
  const depth = useRef(0);

  // Add a photo
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [room, setRoom] = useState("");
  const [note, setNote] = useState("");
  const [reading, setReading] = useState<false | "first" | "closer">(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const readId = useRef(0);

  // The tour. What it captured stays here until it is saved or discarded.
  const [captured, setCaptured] = useState<Capture[]>([]);
  const unsaved = useRef<Capture[]>([]); // the same list, for the back button's listener
  const savingTour = useRef(false);
  function keepCaptured(things: Capture[]) {
    unsaved.current = things;
    setCaptured(things);
  }
  /** True if nothing is waiting to be saved, or the user agrees to lose it. */
  function discardTour() {
    if (unsaved.current.length && !window.confirm("Discard this tour?")) return false;
    keepCaptured([]);
    return true;
  }

  // Find and ask
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [asked, setAsked] = useState<Asked | null>(null);

  const draftPhotoUrl = usePhotoUrl(draft && !draft.isNew ? draft.record : undefined);

  useEffect(() => {
    // localStorage only exists in the browser, so load after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    choosePhotoStore(!!demoId);
    setHome(storedHome(demoId));
    // Keep the phone's back button working between screens.
    const onPop = (e: PopStateEvent) => {
      depth.current = e.state?.depth ?? 0;
      const next: View = e.state?.view ?? { name: "home" };
      // Back from an unsaved tour asks first. Saying no goes forward again, adding nothing.
      if (next.name !== "tour" && !discardTour()) {
        window.history.forward();
        return;
      }
      setView(next);
      setError(null);
      readId.current++;
      setReading(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [demoId]);

  useEffect(() => {
    if (!home) return;
    try {
      if (demoId) sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ id: demoId, home }));
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(home));
    } catch {
      /* storage unavailable */
    }
  }, [home, demoId]);

  // Braces matter: newer browsers return a promise from scrollTo, which React would treat as a cleanup.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  function go(next: View) {
    depth.current += 1;
    window.history.pushState({ view: next, depth: depth.current }, "");
    setView(next);
    setError(null);
  }
  const back = () => window.history.back();
  const goHome = () => {
    if (depth.current > 0) window.history.go(-depth.current);
    else setView({ name: "home" });
  };

  const startTour = () => go({ name: "tour" });

  function closeTour() {
    if (discardTour()) goHome();
  }

  async function saveTour() {
    if (!unsaved.current.length || savingTour.current) return; // a double tap saves once
    savingTour.current = true;
    setSaving(true);
    setError(null);
    const things = unsaved.current;
    const records = tourRecords(things);
    const stored: string[] = [];
    const dropPhotos = () => stored.forEach((id) => deletePhoto(id).catch(() => {}));
    try {
      for (const [i, { still }] of things.entries()) {
        if (!still) continue;
        const id = uid();
        await savePhoto(id, still);
        stored.push(id);
        records[i].photoId = id;
      }
      // Discarded with the back button while the photos were being stored.
      if (!unsaved.current.length) return dropPhotos();
      setHome((h) => h && addRecords(h, records));
      keepCaptured([]);
      setQuery("");
      setFilter("All");
      setView({ name: "home" });
      goHome();
    } catch {
      dropPhotos();
      setError("Couldn’t save the photos on this device. Free some space and try again.");
    } finally {
      savingTour.current = false;
      setSaving(false);
    }
  }

  function pickPhoto() {
    const input = fileRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    // A new photo replaces any read still in flight.
    readId.current++;
    setReading(false);
    const chosen = await readPhoto(file);
    setPhoto(chosen);
    setError(null);
    if (view.name !== "add") {
      setRoom("");
      setNote("");
      go({ name: "add" });
    }
  }

  async function read() {
    if (!photo) return;
    const id = ++readId.current;
    setReading("first");
    setError(null);
    try {
      let found = await post<AnalyseResult>(
        "/api/analyse",
        { imageBase64: photo.base64, mimeType: photo.mimeType, room, note },
        "Couldn’t read that photo. Please try again."
      );
      if (id !== readId.current) return; // they left the screen
      if (needsCloseup(found)) {
        setReading("closer");
        try {
          const closer = await post<CloseupResult>(
            "/api/analyse",
            { mode: "closeup", subject: found.name, ...(await closerLook(photo, found.labelBox)) },
            "",
            AbortSignal.timeout(20_000)
          );
          found = mergeCloseup(found, closer);
        } catch {
          /* the first look stands */
        }
        if (id !== readId.current) return;
      }
      setDraft({
        isNew: true,
        demo: found.demo,
        confidence: found.confidence,
        photoTip: found.photoTip,
        others: found.others.map((o) => ({ ...o, id: uid() })),
        reminders: found.reminders,
        record: {
          id: uid(),
          kind: found.kind,
          name: found.name,
          room: room || roomFrom(found.location),
          location: found.location,
          brand: found.brand,
          model: found.model,
          utilityKind: found.utilityKind,
          notes: found.notes,
          steps: found.steps,
          stepsGeneral: found.stepsGeneral,
          details: found.details,
          readings: found.readings,
          issues: found.issues,
          items: found.items.map((i) => ({ ...i, id: uid() })),
          photographed: today(),
        },
      });
      go({ name: "check" });
    } catch (err) {
      if (id === readId.current) setError((err as Error).message);
    } finally {
      if (id === readId.current) setReading(false);
    }
  }

  async function save() {
    if (!draft || !home || saving) return;
    const record: HouseRecord = {
      ...draft.record,
      items: draft.record.items.filter((i) => i.name.trim()),
      details: draft.record.details?.filter((f) => f.value.trim()),
      readings: draft.record.readings?.filter((f) => f.value.trim()),
    };

    if (!draft.isNew) {
      // Only a new location can move the card: its room may not be the one the words suggest.
      const before = home.records.find((r) => r.id === record.id);
      if (record.location !== before?.location) record.room = roomFrom(record.location) || record.room;
      setHome({ ...home, records: home.records.map((r) => (r.id === record.id ? record : r)) });
      setDraft(null);
      back();
      return;
    }

    if (photo) {
      setSaving(true);
      try {
        record.photoId = uid();
        await savePhoto(record.photoId, photo.url);
      } catch {
        setError("Couldn’t save the photo on this device. Free some space and try again.");
        return;
      } finally {
        setSaving(false);
      }
    }
    const others: HouseRecord[] = draft.others
      .filter((o) => o.name.trim())
      .map((o) => ({
        id: o.id,
        kind: o.kind,
        utilityKind: o.utilityKind,
        name: o.name,
        brand: o.brand,
        model: o.model,
        location: o.location || record.location,
        room: roomFrom(o.location) || record.room,
        items: [],
        photoId: record.photoId,
        photographed: record.photographed,
      }));
    const reminders = draft.reminders.map((r) => ({
      ...r,
      id: uid(),
      recordId: r.category === "safety" ? undefined : record.id,
    }));
    setHome(addRecords(home, [record, ...others], reminders));
    setDraft(null);
    setPhoto(null);
    setQuery("");
    goHome();
  }

  function remove(id: string) {
    if (!home || home.example) return;
    const record = home.records.find((r) => r.id === id);
    if (!record || !window.confirm(`Delete ${record.name}?`)) return;
    const records = home.records.filter((r) => r.id !== id);
    if (record.photoId && !records.some((r) => r.photoId === record.photoId)) {
      deletePhoto(record.photoId).catch(() => {});
    }
    setHome({ ...home, records, reminders: home.reminders.filter((r) => r.recordId !== id) });
    setDraft(null);
    goHome();
  }

  async function ask(question: string) {
    if (!home) return;
    setAsked({ question, loading: true });
    let done: Asked;
    try {
      const result = await post<AskResult>(
        "/api/ask",
        { question, records: home.records, reminders: home.reminders },
        "Couldn’t answer just now. Please try again."
      );
      done = { question, loading: false, result };
    } catch (err) {
      done = { question, loading: false, error: (err as Error).message };
    }
    // Ignore answers to a question that has since been replaced.
    setAsked((current) => (current?.question === question ? done : current));
  }

  function changeQuery(next: string) {
    setQuery(next);
    setAsked(null);
  }

  const onMarkDone = (id: string) => setHome((h) => h && { ...h, reminders: markDone(h.reminders, id) });

  const account = signedIn && (
    <form method="post" action="/auth/signout">
      <button className="textbtn">{demoId ? "Leave demo" : "Sign out"}</button>
    </form>
  );

  function screen() {
    if (!home) return null;

    if (view.name === "add" && photo) {
      return (
        <AddPhoto
          photoUrl={photo.url}
          rooms={[
            ...new Set([...DEFAULT_ROOMS, ...(home.example ? [] : home.records.map((r) => r.room).filter(Boolean))]),
          ]}
          room={room}
          note={note}
          reading={reading}
          error={error}
          onRoom={setRoom}
          onNote={setNote}
          onCancel={goHome}
          onRetake={pickPhoto}
          onRead={read}
        />
      );
    }
    if (view.name === "check" && draft) {
      return (
        <CheckSave
          draft={draft}
          photoUrl={draft.isNew ? photo?.url : draftPhotoUrl}
          error={error}
          saving={saving}
          onChange={setDraft}
          onBack={back}
          onSave={save}
          onDelete={() => remove(draft.record.id)}
        />
      );
    }
    if (view.name === "tour") {
      return (
        <Tour
          things={captured}
          saving={saving}
          error={error}
          onThings={keepCaptured}
          onStart={() => go({ name: "tour", live: true })}
          onSave={saveTour}
          onClose={closeTour}
        />
      );
    }
    if (view.name === "reminders") {
      return (
        <Reminders
          reminders={home.reminders}
          records={home.records}
          example={home.example}
          onBack={back}
          onOpen={(id) => go({ name: "device", id })}
          onMarkDone={onMarkDone}
          onRemove={(id) => setHome({ ...home, reminders: home.reminders.filter((r) => r.id !== id) })}
        />
      );
    }
    if (view.name === "device") {
      const record = home.records.find((r) => r.id === view.id);
      if (record) {
        return (
          <Device
            key={record.id}
            record={record}
            reminders={home.reminders.filter((r) => r.recordId === record.id)}
            example={home.example}
            onBack={back}
            onEdit={() => {
              setDraft({ record, others: [], reminders: [], isNew: false, demo: false });
              go({ name: "check" });
            }}
            onAsk={() => {
              const question = `How do I look after the ${record.name.toLowerCase()}?`;
              changeQuery(question);
              ask(question);
              goHome();
            }}
            onMarkDone={onMarkDone}
            onKeepLookup={(web) =>
              setHome({ ...home, records: home.records.map((r) => (r.id === record.id ? { ...r, web } : r)) })
            }
          />
        );
      }
    }
    if (!home.records.length && !home.reminders.length) {
      return (
        <FirstVisit account={account} onAdd={pickPhoto} onTour={startTour} onExample={() => setHome(exampleHome())} />
      );
    }
    return (
      <HomeScreen
        home={home}
        demo={!!demoId}
        account={account}
        query={query}
        asked={asked}
        filter={filter}
        onFilter={setFilter}
        onQuery={changeQuery}
        onAsk={ask}
        onOpen={(id) => go({ name: "device", id })}
        onAdd={pickPhoto}
        onTour={startTour}
        onMarkDone={onMarkDone}
        onReminders={() => go({ name: "reminders" })}
        onLeaveExample={() => {
          changeQuery("");
          setHome(emptyHome());
        }}
      />
    );
  }

  return (
    <>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      {screen()}
    </>
  );
}
