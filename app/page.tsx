"use client";

import { useEffect, useRef, useState } from "react";
import { exampleHome } from "@/lib/exampleHome";
import { DEFAULT_ROOMS, emptyHome, markDone, roomFrom, today, upgradeV1 } from "@/lib/home";
import { deletePhoto, readPhoto, savePhoto, type Photo } from "@/lib/photos";
import { uid, type AnalyseResult, type AskResult, type Home, type HouseRecord } from "@/lib/types";
import AddPhoto from "./components/AddPhoto";
import CheckSave, { type Draft } from "./components/CheckSave";
import Device from "./components/Device";
import FirstVisit from "./components/FirstVisit";
import HomeScreen, { type Asked } from "./components/HomeScreen";
import { usePhotoUrl } from "./components/Photo";

const STORAGE_KEY = "housemate-home-v2";
const OLD_STORAGE_KEY = "housemate-profile-v1";

type View = { name: "home" | "add" | "check" } | { name: "device"; id: string };

function storedHome(): Home {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved) as Home;
    const old = localStorage.getItem(OLD_STORAGE_KEY);
    if (old) return upgradeV1(JSON.parse(old));
  } catch {
    /* unreadable: start fresh */
  }
  return emptyHome();
}

async function post<T>(url: string, body: unknown, fallback: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) throw new Error(data?.error ?? fallback);
  return data as T;
}

export default function App() {
  const [home, setHome] = useState<Home | null>(null);
  const [view, setView] = useState<View>({ name: "home" });
  const depth = useRef(0);

  // Add a photo
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [room, setRoom] = useState("");
  const [note, setNote] = useState("");
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const readId = useRef(0);

  // Find and ask
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [asked, setAsked] = useState<Asked | null>(null);

  const draftPhotoUrl = usePhotoUrl(draft && !draft.isNew ? draft.record : undefined);

  useEffect(() => {
    // localStorage only exists in the browser, so load after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHome(storedHome());
    // Keep the phone's back button working between screens.
    const onPop = (e: PopStateEvent) => {
      depth.current = e.state?.depth ?? 0;
      setView(e.state?.view ?? { name: "home" });
      setError(null);
      readId.current++;
      setReading(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!home) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(home));
    } catch {
      /* storage unavailable */
    }
  }, [home]);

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
    setReading(true);
    setError(null);
    try {
      const found = await post<AnalyseResult>(
        "/api/analyse",
        { imageBase64: photo.base64, mimeType: photo.mimeType, room, note },
        "Couldn’t read that photo. Please try again."
      );
      if (id !== readId.current) return; // they left the screen
      setDraft({
        isNew: true,
        demo: found.demo,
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
    const record: HouseRecord = { ...draft.record, items: draft.record.items.filter((i) => i.name.trim()) };

    if (!draft.isNew) {
      record.room = roomFrom(record.location) || record.room;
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
    const titles = new Set(reminders.map((r) => r.title.toLowerCase()));
    // The example home makes way for the first real photo.
    const base = home.example ? emptyHome() : home;
    setHome({
      example: false,
      records: [record, ...others, ...base.records],
      reminders: [...base.reminders.filter((r) => !titles.has(r.title.toLowerCase())), ...reminders],
    });
    setDraft(null);
    setPhoto(null);
    setQuery("");
    goHome();
  }

  function remove(id: string) {
    if (!home) return;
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
    if (view.name === "device") {
      const record = home.records.find((r) => r.id === view.id);
      if (record) {
        return (
          <Device
            record={record}
            reminders={home.reminders.filter((r) => r.recordId === record.id)}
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
          />
        );
      }
    }
    if (!home.records.length && !home.reminders.length) {
      return <FirstVisit onAdd={pickPhoto} onExample={() => setHome(exampleHome())} />;
    }
    return (
      <HomeScreen
        home={home}
        query={query}
        asked={asked}
        filter={filter}
        onFilter={setFilter}
        onQuery={changeQuery}
        onAsk={ask}
        onOpen={(id) => go({ name: "device", id })}
        onAdd={pickPhoto}
        onMarkDone={onMarkDone}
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
