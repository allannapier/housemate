"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { exampleHome } from "@/lib/exampleHome";
import { addRecords, DEFAULT_ROOMS, emptyHome, markDone, roomFrom, today, tourRecords } from "@/lib/home";
import { mergeCloseup, needsCloseup } from "@/lib/analysis";
import type { Capture } from "@/lib/live"; // types only: the tour's code loads on tap
import { forgetOffline } from "@/lib/offline";
import { closerLook, deletePhoto, readPhoto, roomPhoto, savePhoto, type Photo } from "@/lib/photos";
import {
  addRooms,
  changeRoom,
  chosenShot,
  designRoom,
  emptyShoot,
  exampleShoot,
  moveRoom,
  newRoom,
  newShot,
  photoIds,
  variantOf,
  type Room,
} from "@/lib/shoot";
import { uid, type AnalyseResult, type AskResult, type CloseupResult, type HouseRecord } from "@/lib/types";
import { savedNote, useHome } from "@/lib/useHome";
import { useShoot } from "@/lib/useShoot";
import { useTourCleans } from "@/lib/useTourCleans";
import AddPhoto from "./components/AddPhoto";
import CheckSave, { type Draft } from "./components/CheckSave";
import Device from "./components/Device";
import FirstVisit from "./components/FirstVisit";
import HomeScreen, { type Asked } from "./components/HomeScreen";
import Logo from "./components/Logo";
import Reminders from "./components/Reminders";
import { usePhotoUrl } from "./components/Photo";
import Listing, { type ListingDraft } from "./components/showhome/Listing";
import Social from "./components/showhome/Social";
import Studio from "./components/showhome/Studio";
import { usePictures } from "./components/showhome/usePictures";
import type { Filmed } from "./components/Tour";

const Design = dynamic(() => import("./components/showhome/Design"), { ssr: false });

// Loaded only when someone taps "Film my home".
const Tour = dynamic(() => import("./components/Tour"), { ssr: false });

type View =
  /** "home" is the rooms to show; "records" is what has been remembered about the house. */
  | { name: "home" | "records" | "add" | "check" | "reminders" | "listing" | "social" }
  /** `live` marks the entry added by Start, which is removed when the tour ends. */
  | { name: "tour"; live?: boolean }
  | { name: "device" | "design"; id: string };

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
  /** The signed-in account. Not set in a demo, or under `next dev` with sign-in not set up. */
  email?: string;
  /** Set in a demo. */
  demoId?: string;
}

export default function App({ email, demoId }: Props) {
  const { home, setHome, saved, waiting } = useHome(email, demoId);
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
  const [filmed, setFilmed] = useState<Filmed[]>([]);
  // The same lists, for the back button's listener.
  const unsaved = useRef<{ things: Capture[]; rooms: Filmed[] }>({ things: [], rooms: [] });
  const savingTour = useRef(false);
  const { cleans, cleanOnTour, clearCleans } = useTourCleans();
  function keepCaptured(things: Capture[]) {
    unsaved.current = { ...unsaved.current, things };
    setCaptured(things);
  }
  function keepFilmed(rooms: Filmed[]) {
    unsaved.current = { ...unsaved.current, rooms };
    setFilmed(rooms);
  }
  const nothingUnsaved = () => !unsaved.current.things.length && !unsaved.current.rooms.length;
  function clearTour() {
    keepCaptured([]);
    keepFilmed([]);
    clearCleans();
  }
  /** True if nothing is waiting to be saved, or the user agrees to lose it. */
  function discardTour() {
    if (!nothingUnsaved() && !window.confirm("Discard this tour?")) return false;
    clearTour();
    return true;
  }

  // The rooms being shown
  const { shoot, setShoot, busy, errors, clean, cleanAll, remodel, undo, found, noteFound } = useShoot(email, demoId);
  const [problem, setProblem] = useState<string | null>(null);
  const [listing, setListing] = useState<ListingDraft>({ purpose: "airbnb", extra: "" });
  const pictures = usePictures(shoot?.rooms ?? []);
  const sampleRecords = useMemo(() => exampleHome().records, []);
  // What is known about the house describes its rooms, but made-up cards only the made-up ones.
  const roomRecords = shoot?.example ? sampleRecords : home?.example ? [] : (home?.records ?? []);

  // Find and ask
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [asked, setAsked] = useState<Asked | null>(null);

  const draftPhotoUrl = usePhotoUrl(draft && !draft.isNew ? draft.record : undefined);

  useEffect(() => {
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
  }, []);

  // A reload anywhere in the records goes back to them, so that the history still makes sense.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const state = window.history.state;
    if (!["records", "add", "check", "device", "reminders"].includes(state?.view?.name)) return;
    depth.current = state.depth;
    // The records are one step above the rooms.
    if (state.depth > 1) window.history.go(1 - state.depth);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else setView({ name: "records" });
  }, []);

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
  /** Back to the house records, which sit one step above the rooms. */
  const goRecords = () => {
    if (depth.current > 1) window.history.go(1 - depth.current);
    else setView({ name: "records" });
  };

  const startTour = () => go({ name: "tour" });

  function closeTour() {
    if (discardTour()) goHome();
  }

  async function saveTour() {
    if (nothingUnsaved() || savingTour.current) return; // a double tap saves once
    savingTour.current = true;
    setSaving(true);
    setError(null);
    const { things, rooms } = unsaved.current;
    const records = tourRecords(things);
    const stored: string[] = [];
    const store = async (url: string) => {
      const id = uid();
      await savePhoto(id, url);
      stored.push(id);
      return id;
    };
    const dropPhotos = () => stored.forEach((id) => deletePhoto(id).catch(() => {}));
    try {
      for (const [i, { still }] of things.entries()) {
        if (still) records[i].photoId = await store(still);
      }
      const added: Room[] = [];
      for (const room of rooms) {
        const shots = [];
        /** A still that was cleaned, and how, in case the chosen one only has a design. */
        let tidied: { id: string; mode: Room["mode"]; style: Room["style"] } | undefined;
        /** How the chosen photo was cleaned, if it was asked for, so that the card shows it. */
        let setting: Partial<Pick<Room, "mode" | "style">> = {};
        for (const [i, url] of room.urls.entries()) {
          const shot = newShot(await store(url));
          const clean = cleans.find((c) => c.still === url);
          if (clean?.mode === "design") {
            if (clean.after) {
              const id = await store(clean.after);
              shot.designs = [{ id, request: clean.request }];
              if (clean.found) noteFound(id, clean.found);
            }
          } else if (clean) {
            const { mode, style } = clean;
            shot.ask = clean.request || undefined;
            if (clean.after) {
              shot.cleaned[variantOf({ mode, style })] = { id: await store(clean.after) };
              tidied = { id: shot.id, mode, style };
            }
            if (i === room.chosen) setting = { mode, style };
          }
          shots.push(shot);
        }
        const chosen = shots[room.chosen];
        // The listing gets the tidied photo, and the design stays a tap away.
        if (chosen.designs && tidied) {
          const { id, ...how } = tidied;
          added.push({ ...newRoom(room.name.trim(), shots, id), ...how, designShot: chosen.id });
        } else {
          added.push({ ...newRoom(room.name.trim(), shots, chosen.id), ...setting });
        }
      }
      // Discarded with the back button while the photos were being stored.
      if (nothingUnsaved()) return dropPhotos();
      setHome((h) => h && addRecords(h, records));
      setShoot((s) => s && addRooms(s, added));
      clearTour();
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

  /** Keep a photo from a file for a room, or null if it can't be opened or stored. */
  async function storeRoomPhoto(file: File): Promise<string | null> {
    try {
      const url = await roomPhoto(file);
      const id = uid();
      await savePhoto(id, url);
      return id;
    } catch {
      return null;
    }
  }

  /** Each photo is a room. */
  async function addPhotos(files: File[]) {
    setProblem(null);
    const added: Room[] = [];
    let failed = 0;
    for (const file of files) {
      const id = await storeRoomPhoto(file);
      if (id) added.push(newRoom("Room 1", [newShot(id)]));
      else failed++;
    }
    setShoot((s) => s && addRooms(s, added));
    if (failed) setProblem(failed === 1 ? "Couldn’t open one of the photos." : `Couldn’t open ${failed} of the photos.`);
  }

  async function retake(roomId: string, file: File) {
    setProblem(null);
    const id = await storeRoomPhoto(file);
    if (!id) return setProblem("Couldn’t open that photo.");
    setShoot((s) => s && changeRoom(s, roomId, (r) => ({ ...r, shots: [newShot(id), ...r.shots], chosen: id })));
  }

  function forgetRoomPhotos(rooms: Room[]) {
    rooms.flatMap(photoIds).forEach((id) => deletePhoto(id).catch(() => {}));
  }

  function removeRoom(room: Room) {
    if (!window.confirm(`Remove ${room.name || "this room"}?`)) return;
    forgetRoomPhotos([room]);
    setShoot((s) => s && { example: s.example && s.rooms.length > 1, rooms: s.rooms.filter((r) => r.id !== room.id) });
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
    goRecords();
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
    goRecords();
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

  const account = !!(email || demoId) && (
    <form method="post" action="/auth/signout" onSubmit={forgetOffline}>
      <button className="textbtn">{demoId ? "Leave demo" : "Sign out"}</button>
    </form>
  );

  function screen() {
    if (!home || !shoot) return null;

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
          kept={demoId ? "kept only in this tab" : email ? "saved to your account" : "saved only on this phone"}
          onRoom={setRoom}
          onNote={setNote}
          onCancel={goRecords}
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
          rooms={filmed}
          saving={saving}
          error={error}
          onThings={keepCaptured}
          onRooms={keepFilmed}
          cleans={cleans}
          onClean={(job) =>
            cleanOnTour(job, [...(home?.example ? [] : (home?.records ?? [])), ...tourRecords(unsaved.current.things)])
          }
          onStart={() => {
            clearCleans();
            go({ name: "tour", live: true });
          }}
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
              goRecords();
            }}
            onMarkDone={onMarkDone}
            onKeepLookup={(web) =>
              setHome({ ...home, records: home.records.map((r) => (r.id === record.id ? { ...r, web } : r)) })
            }
          />
        );
      }
    }
    if (view.name === "listing") {
      return <Listing pictures={pictures} records={roomRecords} draft={listing} onDraft={setListing} onBack={back} />;
    }
    if (view.name === "social") {
      return <Social pictures={pictures} onBack={back} />;
    }
    if (view.name === "design") {
      const room = shoot.rooms.find((r) => r.id === view.id);
      if (room) {
        const picked = designRoom(room);
        return (
          <Design
            key={picked.id}
            room={picked}
            busy={busy.includes(`${chosenShot(picked).id}:design`)}
            error={errors[`design:${picked.id}`]}
            found={found}
            onChange={(request, items, again, product) => remodel(picked, request, items, again, product)}
            onUndo={() => undo(picked)}
            onBack={back}
          />
        );
      }
    }
    if (view.name === "home" || view.name === "design") {
      return (
        <Studio
          shoot={shoot}
          account={account}
          busy={busy}
          errors={errors}
          problem={problem}
          onFilm={startTour}
          onAddPhotos={addPhotos}
          onExample={() => setShoot(exampleShoot())}
          onLeaveExample={() => {
            forgetRoomPhotos(shoot.rooms);
            setShoot(emptyShoot());
          }}
          onRecords={() => go({ name: "records" })}
          onChange={(id, change) => setShoot((s) => s && changeRoom(s, id, change))}
          onClean={(room) => clean(room, roomRecords)}
          onCleanAll={() => cleanAll(roomRecords)}
          onRetake={retake}
          onMove={(id, by) => setShoot((s) => s && moveRoom(s, id, by))}
          onRemove={removeRoom}
          onDesign={(room) => go({ name: "design", id: room.id })}
          onListing={() => go({ name: "listing" })}
          onSocial={() => go({ name: "social" })}
        />
      );
    }
    if (!home.records.length && !home.reminders.length) {
      // A new device: don't offer the first-visit screen to someone whose home is on its way.
      if (saved === "loading") {
        return (
          <div className="screen">
            <header className="bar">
              <Logo />
              <div className="actions">
                <button className="textbtn" onClick={back}>Rooms</button>
                {account}
              </div>
            </header>
            <p className="muted welcome" role="status">Loading your home…</p>
          </div>
        );
      }
      return (
        <FirstVisit
          account={account}
          onRooms={back}
          onAdd={pickPhoto}
          onTour={startTour}
          onExample={() => setHome(exampleHome())}
        />
      );
    }
    return (
      <HomeScreen
        home={home}
        savedNote={savedNote(saved, waiting, !!demoId)}
        account={account}
        onRooms={back}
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
