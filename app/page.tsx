"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { demoHouse, emptyHouse, DEMO_ENTRY_IDS } from "@/lib/demoHouse";
import {
  uid,
  type AnalyseResult,
  type AskResult,
  type HouseProfile,
  type TriageResult,
  type Urgency,
} from "@/lib/types";

const STORAGE_KEY = "housemate-profile-v1";

const PHOTO_TYPES = [
  { id: "room", label: "Room" },
  { id: "appliance", label: "Appliance / boiler" },
  { id: "utility", label: "Stopcock / fuse box / meter" },
  { id: "drawer", label: "Drawer / shelf / cupboard" },
  { id: "problem", label: "A problem" },
] as const;

const SUGGESTED_QUESTIONS = [
  "Boiler shows an error, what do I do?",
  "Where are the spare batteries?",
  "There's water coming through the ceiling",
  "The lights just tripped — what now?",
  "Where did I put the passports?",
];

const SAMPLE_TRIAGE = [
  { label: "Hairline crack in the wall", text: "There's a thin crack running down the bedroom wall from the corner of the window" },
  { label: "Damp patch & mould", text: "Black mould and a damp patch on the bathroom ceiling above the shower" },
  { label: "Dripping pipe under sink", text: "A pipe under the kitchen sink is dripping steadily into the cupboard" },
  { label: "Smell of gas", text: "I can smell gas near the boiler" },
];

function urgencyLabel(u: Urgency): string {
  return { monitor: "Monitor it", diy: "DIY-able", professional: "Call a professional", urgent: "Urgent — act now" }[u];
}

function formatDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function dueBadge(iso: string): { text: string; cls: string } | null {
  const days = Math.ceil((new Date(iso + "T00:00:00").getTime() - Date.now()) / 864e5);
  if (days < 0) return { text: "Overdue", cls: "overdue" };
  if (days <= 14) return { text: days === 0 ? "Due today" : `Due in ${days}d`, cls: "soon" };
  return null;
}

/** Downscale an uploaded photo in the browser so uploads stay small. */
async function fileToBase64(file: File): Promise<{ base64: string; mimeType: string; preview: string }> {
  const preview = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = preview;
    });
    const max = 1280;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    if (scale >= 1 && file.size < 2_500_000) {
      return { base64: preview.split(",")[1], mimeType: file.type || "image/jpeg", preview };
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    return { base64: dataUrl.split(",")[1], mimeType: "image/jpeg", preview: dataUrl };
  } catch {
    return { base64: preview.split(",")[1], mimeType: file.type || "image/jpeg", preview };
  }
}

interface PendingResult {
  result: AnalyseResult;
  // Editable copies of the extracted records before they join the profile.
  appliances: { name: string; location: string; detail: string }[];
  utilities: { label: string; location: string; detail: string }[];
  items: { name: string; location: string; detail: string }[];
}

function allEntries(profile: HouseProfile) {
  return [
    ...profile.appliances,
    ...profile.utilities,
    ...profile.items,
    ...profile.reminders,
    ...profile.issues,
  ];
}

function stripDemoEntries(profile: HouseProfile): HouseProfile {
  const keep = <T extends { id: string }>(list: T[]) =>
    list.filter((entry) => !DEMO_ENTRY_IDS.has(entry.id));
  return {
    ...profile,
    name: profile.name === "Demo house" ? "My house" : profile.name,
    label:
      profile.name === "Demo house"
        ? "built from your photos, saved in this browser"
        : profile.label,
    appliances: keep(profile.appliances),
    utilities: keep(profile.utilities),
    items: keep(profile.items),
    reminders: keep(profile.reminders),
    issues: keep(profile.issues),
  };
}

export default function Home() {
  const [profile, setProfile] = useState<HouseProfile>(() => demoHouse());
  const [mode, setMode] = useState<"demo" | "gemini" | "unknown">("unknown");
  const [model, setModel] = useState<string | null>(null);

  // Photo analysis
  const [photoType, setPhotoType] = useState<string>("drawer");
  const [photoNote, setPhotoNote] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoData, setPhotoData] = useState<{ base64: string; mimeType: string } | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [pending, setPending] = useState<PendingResult | null>(null);
  const [analyseError, setAnalyseError] = useState<string | null>(null);
  const [addedNote, setAddedNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Ask
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [chat, setChat] = useState<{ q: string; a: AskResult }[]>([]);
  const [askError, setAskError] = useState<string | null>(null);

  // Triage
  const [triageText, setTriageText] = useState("");
  const [triagePreview, setTriagePreview] = useState<string | null>(null);
  const [triagePhoto, setTriagePhoto] = useState<{ base64: string; mimeType: string } | null>(null);
  const [triaging, setTriaging] = useState(false);
  const [triageResult, setTriageResult] = useState<TriageResult | null>(null);
  const [triageError, setTriageError] = useState<string | null>(null);
  const triageFileRef = useRef<HTMLInputElement>(null);

  // Inventory search
  const [search, setSearch] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as HouseProfile;
        const entries = allEntries(parsed);
        const hasDemo = entries.some((e) => DEMO_ENTRY_IDS.has(e.id));
        const hasReal = entries.some((e) => !DEMO_ENTRY_IDS.has(e.id));
        // Once someone adds real entries, the fictional demo entries go.
        setProfile(hasDemo && hasReal ? stripDemoEntries(parsed) : parsed);
      }
    } catch {
      /* keep demo house */
    }
    fetch("/api/status")
      .then((r) => r.json())
      .then((s) => {
        setMode(s.mode === "gemini" ? "gemini" : "demo");
        setModel(s.model ?? null);
      })
      .catch(() => setMode("demo"));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      /* storage unavailable */
    }
  }, [profile]);

  const filteredItems = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return profile.items;
    return profile.items.filter(
      (i) =>
        i.name.toLowerCase().includes(s) ||
        i.location.toLowerCase().includes(s) ||
        (i.detail ?? "").toLowerCase().includes(s)
    );
  }, [profile.items, search]);

  const sortedReminders = useMemo(
    () => [...profile.reminders].sort((a, b) => a.due.localeCompare(b.due)),
    [profile.reminders]
  );

  async function onPhotoChosen(file: File | undefined) {
    if (!file) return;
    setAnalyseError(null);
    setPending(null);
    setAddedNote(null);
    const { base64, mimeType, preview } = await fileToBase64(file);
    setPhotoPreview(preview);
    setPhotoData({ base64, mimeType });
  }

  async function analysePhoto() {
    if (!photoData) {
      setAnalyseError("Choose a photo first — or try the demo extraction below.");
      return;
    }
    setAnalysing(true);
    setAnalyseError(null);
    setAddedNote(null);
    try {
      const res = await fetch("/api/analyse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: photoData.base64,
          mimeType: photoData.mimeType,
          photoType,
          note: photoNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Analysis failed");
      const result = data as AnalyseResult;
      setPending({
        result,
        appliances: result.appliances.map((a) => ({
          name: [a.brand, a.model, a.name].filter(Boolean).join(" "),
          location: a.location,
          detail: a.notes ?? "",
        })),
        utilities: result.utilities.map((u) => ({
          label: u.label,
          location: u.location,
          detail: u.notes ?? "",
        })),
        items: result.items.map((i) => ({
          name: i.name,
          location: i.location,
          detail: i.detail ?? "",
        })),
      });
    } catch (err) {
      setAnalyseError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setAnalysing(false);
    }
  }

  function addPendingToHouse() {
    if (!pending) return;
    const r = pending.result;
    setProfile((p) => ({
      ...stripDemoEntries(p),
      appliances: [
        ...stripDemoEntries(p).appliances,
        ...pending.appliances.map((a, i) => ({
          id: uid(),
          name: r.appliances[i]?.name ?? a.name,
          brand: r.appliances[i]?.brand,
          model: r.appliances[i]?.model,
          location: a.location,
          notes: a.detail || r.appliances[i]?.notes,
          howTo: r.appliances[i]?.howTo,
        })),
      ],
      utilities: [
        ...stripDemoEntries(p).utilities,
        ...pending.utilities.map((u, i) => ({
          id: uid(),
          kind: r.utilities[i]?.kind ?? "other",
          label: u.label,
          location: u.location,
          notes: u.detail || r.utilities[i]?.notes,
        })),
      ],
      items: [
        ...stripDemoEntries(p).items,
        ...pending.items.map((i) => ({
          id: uid(),
          name: i.name,
          location: i.location,
          detail: i.detail,
          lastSeen: new Date().toISOString().slice(0, 10),
        })),
      ],
      issues: [
        ...stripDemoEntries(p).issues,
        ...r.issues.map((i) => ({ ...i, id: uid(), status: "open" as const })),
      ],
      reminders: [...stripDemoEntries(p).reminders, ...r.reminders.map((rem) => ({ ...rem, id: uid() }))],
    }));
    const counts = [
      pending.appliances.length && `${pending.appliances.length} appliance(s)`,
      pending.utilities.length && `${pending.utilities.length} utility location(s)`,
      pending.items.length && `${pending.items.length} item(s)`,
      r.issues.length && `${r.issues.length} issue(s)`,
      r.reminders.length && `${r.reminders.length} reminder(s)`,
    ].filter(Boolean);
    setAddedNote(`Added to your house profile: ${counts.join(", ") || "nothing new"}.`);
    setPending(null);
    setPhotoPreview(null);
    setPhotoData(null);
    setPhotoNote("");
  }

  async function ask(q: string) {
    const questionText = q.trim();
    if (!questionText || asking) return;
    setAsking(true);
    setAskError(null);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: questionText, profile }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not answer");
      setChat((c) => [...c, { q: questionText, a: data as AskResult }]);
      setQuestion("");
    } catch (err) {
      setAskError(err instanceof Error ? err.message : "Could not answer");
    } finally {
      setAsking(false);
    }
  }

  async function runTriage(description: string) {
    if (triaging) return;
    if (!description.trim() && !triagePhoto) {
      setTriageError("Describe the problem or add a photo first.");
      return;
    }
    setTriaging(true);
    setTriageError(null);
    try {
      const res = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description,
          imageBase64: triagePhoto?.base64,
          mimeType: triagePhoto?.mimeType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Triage failed");
      setTriageResult(data as TriageResult);
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : "Triage failed");
    } finally {
      setTriaging(false);
    }
  }

  const hasDemoEntries = allEntries(profile).some((e) => DEMO_ENTRY_IDS.has(e.id));
  const hasRealEntries = allEntries(profile).some((e) => !DEMO_ENTRY_IDS.has(e.id));

  function removeDemoEntries() {
    setProfile((p) => stripDemoEntries(p));
    setAddedNote("Demo entries removed — only your real entries remain.");
  }

  function startMyHouse() {
    if (
      hasRealEntries &&
      !window.confirm("Start again with an empty house? Your real entries will be removed.")
    ) {
      return;
    }
    setProfile(emptyHouse());
    setChat([]);
    setTriageResult(null);
    setAddedNote("Empty house ready — add a photo to teach Housemate your home.");
  }

  function loadDemo() {
    if (
      hasRealEntries &&
      !window.confirm("Load the fictional demo house? Your real entries will be replaced.")
    ) {
      return;
    }
    setProfile(demoHouse());
    setChat([]);
    setTriageResult(null);
    setAddedNote(null);
  }

  function removeEntry(kind: keyof HouseProfile, id: string) {
    setProfile((p) => ({
      ...p,
      [kind]: (p[kind] as { id: string }[]).filter((entry) => entry.id !== id),
    }));
  }

  const emergencyUtilities = profile.utilities.filter((u) =>
    ["stopcock", "fusebox", "gasmeter"].includes(u.kind)
  );

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="logo">
            <span className="logo-mark" aria-hidden>⌂</span>
            Housemate
          </div>
          <span className={`mode-pill ${mode === "gemini" ? "live" : ""}`}>
            {mode === "gemini"
              ? `Live · Gemini ${model ?? ""}`.trim()
              : mode === "demo"
                ? "Demo mode — add a Gemini API key for live analysis"
                : "Checking…"}
          </span>
          <nav className="nav">
            <a href="#manual">House manual</a>
            <a href="#photos">Add photos</a>
            <a href="#ask">Ask</a>
            <a href="#triage">Is it serious?</a>
            <a href="#emergency">Emergency</a>
          </nav>
        </div>
      </header>

      <main className="wrap">
        <div className="hero">
          <h1>The housemate who actually knows <em>where everything is</em> — and how it works.</h1>
          <p className="lede">
            Photograph your boiler, fuse box, drawers and damp patches. Housemate builds
            your house manual, remembers where you put things, reminds you about services
            and batteries, and tells you honestly whether a problem can wait, needs a
            DIY fix, or needs a professional.
          </p>
          <div className="hero-ctas">
            <a className="btn" href="#photos">Teach it your house</a>
            <a className="btn secondary" href="#ask">Ask Housemate</a>
            {hasDemoEntries && hasRealEntries && (
              <button className="btn secondary" onClick={removeDemoEntries}>
                Remove demo entries
              </button>
            )}
            {hasDemoEntries && !hasRealEntries && (
              <button className="btn secondary" onClick={startMyHouse}>
                Start my house
              </button>
            )}
            {!hasDemoEntries && (
              <button className="btn secondary" onClick={loadDemo}>
                Load demo house
              </button>
            )}
          </div>
          <p className="meta" style={{ color: "var(--muted)" }}>
            Showing <strong>{profile.name}</strong> — {profile.label}. No sign-up needed;
            your edits are saved in this browser.
          </p>
          <div className="stat-row">
            <div className="stat"><div className="num">{profile.appliances.length}</div><div className="lbl">appliances in the manual</div></div>
            <div className="stat"><div className="num">{profile.items.length}</div><div className="lbl">items indexed — ask where they are</div></div>
            <div className="stat"><div className="num">{profile.utilities.length}</div><div className="lbl">emergency locations recorded</div></div>
            <div className="stat"><div className="num">{profile.reminders.length}</div><div className="lbl">reminders coming up</div></div>
          </div>
        </div>

        {/* House manual */}
        <section className="block" id="manual">
          <h2>House manual</h2>
          <p className="sub">
            Every house should come with one. Housemate writes yours from photos —
            models, quirks, reset steps and service dates included.
          </p>
          {profile.appliances.length === 0 && (
            <div className="card">
              <p className="meta">
                No appliances yet. Photograph your boiler or an appliance label below
                and Housemate will start your manual.
              </p>
            </div>
          )}
          <div className="grid cols-2">
            {profile.appliances.map((a) => (
              <article className="card" key={a.id}>
                <h3>{a.name}{a.brand ? ` · ${a.brand}` : ""}{a.model ? ` ${a.model}` : ""}</h3>
                <p className="meta">{a.location}</p>
                {a.notes && <p>{a.notes}</p>}
                {a.howTo && a.howTo.length > 0 && (
                  <ul>{a.howTo.map((s, i) => <li key={i}>{s}</li>)}</ul>
                )}
                {a.nextService && (
                  <p className="meta">Next service: <strong>{formatDate(a.nextService)}</strong></p>
                )}
                <button className="btn secondary small" onClick={() => removeEntry("appliances", a.id)}>
                  Remove
                </button>
              </article>
            ))}
          </div>
        </section>

        {/* Reminders + open issues */}
        <section className="block" id="reminders">
          <h2>Coming up &amp; being watched</h2>
          <p className="sub">Services, batteries and filters — plus problems Housemate is keeping an eye on.</p>
          <div className="grid cols-2">
            <div className="card">
              <h3>Reminders</h3>
              {sortedReminders.length === 0 && (
                <p className="meta">No reminders yet — they appear as Housemate learns your appliances.</p>
              )}
              {sortedReminders.map((r) => {
                const badge = dueBadge(r.due);
                return (
                  <div className="reminder-row" key={r.id}>
                    <div className="reminder-date">{formatDate(r.due)}</div>
                    <div>
                      <strong>{r.title}</strong>{" "}
                      {badge && <span className={`badge ${badge.cls}`}>{badge.text}</span>}
                      {r.detail && <div className="meta">{r.detail}</div>}
                      <button className="btn secondary small" onClick={() => removeEntry("reminders", r.id)}>
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="grid" style={{ alignContent: "start" }}>
              {profile.issues.map((issue) => (
                <article className="card" key={issue.id}>
                  <h3>{issue.title} <span className={`badge ${issue.urgency}`}>{urgencyLabel(issue.urgency)}</span></h3>
                  <p className="meta">{issue.location} · {issue.status}</p>
                  {issue.likelyCause && <p>{issue.likelyCause}</p>}
                  {issue.steps && <ul>{issue.steps.map((s, i) => <li key={i}>{s}</li>)}</ul>}
                  {issue.costBand && <p className="meta">Cost guide: {issue.costBand}</p>}
                  <button className="btn secondary small" onClick={() => removeEntry("issues", issue.id)}>
                    Remove
                  </button>
                </article>
              ))}
              {profile.issues.length === 0 && (
                <div className="card"><p className="meta">No open issues. Long may it last.</p></div>
              )}
            </div>
          </div>
        </section>

        {/* Add photos */}
        <section className="block" id="photos">
          <h2>Teach Housemate your house</h2>
          <p className="sub">
            One photo at a time: a boiler panel, the stopcock under the sink, a drawer
            full of bits. Gemini reads the photo and drafts profile cards — you check
            and edit them before anything is saved.
          </p>
          <div className="panel">
            <div className="field">
              <label>What is the photo of?</label>
              <div className="chip-row">
                {PHOTO_TYPES.map((t) => (
                  <button
                    key={t.id}
                    className={`chip ${photoType === t.id ? "active" : ""}`}
                    onClick={() => setPhotoType(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="upload-box"
              onClick={() => fileRef.current?.click()}
              role="button"
              aria-label="Upload a house photo"
            >
              {photoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoPreview} alt="Your uploaded house photo" />
              ) : (
                <>
                  <p style={{ fontSize: "1.6rem", margin: "4px 0" }} aria-hidden>⌂</p>
                  <p><strong>Tap to add a photo</strong></p>
                  <p className="hint">JPEG, PNG or WebP. Photos are resized in your browser before analysis.</p>
                </>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => onPhotoChosen(e.target.files?.[0])}
              />
            </div>

            <div className="field" style={{ marginTop: 14 }}>
              <label htmlFor="photo-note">Anything Housemate should know? (optional)</label>
              <input
                id="photo-note"
                type="text"
                placeholder="e.g. Kitchen drawer, left of the cooker"
                value={photoNote}
                onChange={(e) => setPhotoNote(e.target.value)}
              />
            </div>

            <button className="btn" onClick={analysePhoto} disabled={analysing}>
              {analysing ? "Reading the photo…" : "Analyse photo"}
            </button>
            {mode === "demo" && (
              <span className="meta" style={{ marginLeft: 12, color: "var(--muted)" }}>
                Demo mode: you will get a clearly-labelled sample extraction.
              </span>
            )}
            {analyseError && <div className="error-note">{analyseError}</div>}
            {addedNote && <div className="safety-note" style={{ background: "var(--sage-bg)", borderColor: "#c6d8bd" }}>{addedNote}</div>}

            {pending && (
              <div style={{ marginTop: 20 }}>
                <h3 style={{ marginBottom: 4 }}>
                  What Housemate found{" "}
                  {pending.result.demo && <span className="badge demo">Demo data</span>}
                </h3>
                <p className="meta" style={{ color: "var(--muted)" }}>{pending.result.summary}</p>
                {pending.result.confidenceNotes && (
                  <p className="meta" style={{ color: "var(--muted)" }}>Not sure about: {pending.result.confidenceNotes}</p>
                )}
                <div className="grid cols-2" style={{ marginTop: 12 }}>
                  {pending.appliances.map((a, i) => (
                    <div className="card result-card" key={`pa-${i}`}>
                      <div className="kind">Appliance</div>
                      <input type="text" value={a.name} aria-label="Appliance name"
                        onChange={(e) => setPending((p) => p && ({ ...p, appliances: p.appliances.map((x, j) => j === i ? { ...x, name: e.target.value } : x) }))} />
                      <input type="text" value={a.location} aria-label="Appliance location" placeholder="Location"
                        onChange={(e) => setPending((p) => p && ({ ...p, appliances: p.appliances.map((x, j) => j === i ? { ...x, location: e.target.value } : x) }))} />
                      <input type="text" value={a.detail} aria-label="Appliance notes" placeholder="Notes"
                        onChange={(e) => setPending((p) => p && ({ ...p, appliances: p.appliances.map((x, j) => j === i ? { ...x, detail: e.target.value } : x) }))} />
                    </div>
                  ))}
                  {pending.utilities.map((u, i) => (
                    <div className="card result-card" key={`pu-${i}`}>
                      <div className="kind">Emergency location</div>
                      <input type="text" value={u.label} aria-label="Utility label"
                        onChange={(e) => setPending((p) => p && ({ ...p, utilities: p.utilities.map((x, j) => j === i ? { ...x, label: e.target.value } : x) }))} />
                      <input type="text" value={u.location} aria-label="Utility location" placeholder="Location"
                        onChange={(e) => setPending((p) => p && ({ ...p, utilities: p.utilities.map((x, j) => j === i ? { ...x, location: e.target.value } : x) }))} />
                      <input type="text" value={u.detail} aria-label="Utility notes" placeholder="Notes"
                        onChange={(e) => setPending((p) => p && ({ ...p, utilities: p.utilities.map((x, j) => j === i ? { ...x, detail: e.target.value } : x) }))} />
                    </div>
                  ))}
                  {pending.items.map((item, i) => (
                    <div className="card result-card" key={`pi-${i}`}>
                      <div className="kind">Item — where it lives</div>
                      <input type="text" value={item.name} aria-label="Item name"
                        onChange={(e) => setPending((p) => p && ({ ...p, items: p.items.map((x, j) => j === i ? { ...x, name: e.target.value } : x) }))} />
                      <input type="text" value={item.location} aria-label="Item location" placeholder="Location"
                        onChange={(e) => setPending((p) => p && ({ ...p, items: p.items.map((x, j) => j === i ? { ...x, location: e.target.value } : x) }))} />
                      <input type="text" value={item.detail} aria-label="Item detail" placeholder="Detail"
                        onChange={(e) => setPending((p) => p && ({ ...p, items: p.items.map((x, j) => j === i ? { ...x, detail: e.target.value } : x) }))} />
                    </div>
                  ))}
                  {pending.result.issues.map((issue, i) => (
                    <div className="card result-card" key={`piss-${i}`}>
                      <div className="kind">Issue spotted</div>
                      <h3>{issue.title} <span className={`badge ${issue.urgency}`}>{urgencyLabel(issue.urgency)}</span></h3>
                      <p className="meta">{issue.location}</p>
                      {issue.likelyCause && <p>{issue.likelyCause}</p>}
                    </div>
                  ))}
                  {pending.result.reminders.map((r, i) => (
                    <div className="card result-card" key={`pr-${i}`}>
                      <div className="kind">Reminder</div>
                      <h3>{r.title}</h3>
                      <p className="meta">Due {formatDate(r.due)}{r.detail ? ` — ${r.detail}` : ""}</p>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button className="btn" onClick={addPendingToHouse}>Add to my house</button>
                  <button className="btn secondary" onClick={() => setPending(null)}>Discard</button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Ask */}
        <section className="block" id="ask">
          <h2>Ask Housemate</h2>
          <p className="sub">
            Answers are grounded in your house profile — your boiler model, your
            stopcock, your drawers — not generic internet advice.
          </p>
          <div className="panel">
            <div className="chip-row" style={{ marginBottom: 14 }}>
              {SUGGESTED_QUESTIONS.map((q) => (
                <button key={q} className="chip" onClick={() => ask(q)} disabled={asking}>{q}</button>
              ))}
            </div>
            <form
              onSubmit={(e) => { e.preventDefault(); ask(question); }}
              style={{ display: "flex", gap: 10, flexWrap: "wrap" }}
            >
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. How do I top up the boiler pressure?"
                aria-label="Ask Housemate a question"
                style={{ flex: 1, minWidth: 220, padding: "11px 14px", border: "1px solid var(--line)", borderRadius: 999 }}
              />
              <button className="btn" type="submit" disabled={asking}>
                {asking ? "Thinking…" : "Ask"}
              </button>
            </form>
            {askError && <div className="error-note">{askError}</div>}
            <div className="ask-log">
              {chat.map((turn, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <div className="ask-q">{turn.q}</div>
                  <div className="ask-a">
                    {turn.a.demo && <span className="badge demo" style={{ marginBottom: 6 }}>Demo mode</span>}
                    <p style={{ margin: 0 }}>{turn.a.answer}</p>
                    {turn.a.steps.length > 0 && (
                      <ol>{turn.a.steps.map((s, j) => <li key={j}>{s}</li>)}</ol>
                    )}
                    {turn.a.safety && <div className="safety-note"><strong>Safety:</strong> {turn.a.safety}</div>}
                    {turn.a.groundedIn && turn.a.groundedIn.length > 0 && (
                      <p className="grounded">From your house profile: {turn.a.groundedIn.join(" · ")}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Triage */}
        <section className="block" id="triage">
          <h2>Is this serious?</h2>
          <p className="sub">
            Crack, damp patch, drip, funny smell — get an honest verdict: monitor it,
            fix it yourself, book a professional, or act now. With likely cause, steps,
            tools and a rough cost band.
          </p>
          <div className="panel">
            <div className="chip-row" style={{ marginBottom: 14 }}>
              {SAMPLE_TRIAGE.map((s) => (
                <button
                  key={s.label}
                  className="chip"
                  disabled={triaging}
                  onClick={() => { setTriageText(s.text); runTriage(s.text); }}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="field">
              <label htmlFor="triage-text">Describe the problem</label>
              <textarea
                id="triage-text"
                value={triageText}
                onChange={(e) => setTriageText(e.target.value)}
                placeholder="e.g. Brown stain spreading on the ceiling under the bathroom, worse after showers"
              />
            </div>
            <div
              className="upload-box"
              onClick={() => triageFileRef.current?.click()}
              role="button"
              aria-label="Upload a photo of the problem"
              style={{ marginBottom: 14 }}
            >
              {triagePreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={triagePreview} alt="Photo of the problem" />
              ) : (
                <p className="hint" style={{ margin: 0 }}>Add a photo of the problem (optional, but it helps a lot)</p>
              )}
              <input
                ref={triageFileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const { base64, mimeType, preview } = await fileToBase64(file);
                  setTriagePreview(preview);
                  setTriagePhoto({ base64, mimeType });
                }}
              />
            </div>
            <button className="btn" onClick={() => runTriage(triageText)} disabled={triaging}>
              {triaging ? "Assessing…" : "Get a verdict"}
            </button>
            {triageError && <div className="error-note">{triageError}</div>}

            {triageResult && (
              <article className="card" style={{ marginTop: 18 }}>
                <h3>
                  {triageResult.title}{" "}
                  <span className={`badge ${triageResult.urgency}`}>{urgencyLabel(triageResult.urgency)}</span>{" "}
                  {triageResult.demo && <span className="badge demo">Demo mode</span>}
                </h3>
                <p><strong>Likely cause:</strong> {triageResult.likelyCause}</p>
                {triageResult.steps.length > 0 && (
                  <>
                    <strong>What to do</strong>
                    <ol style={{ marginTop: 6, paddingLeft: 20 }}>
                      {triageResult.steps.map((s, i) => <li key={i}>{s}</li>)}
                    </ol>
                  </>
                )}
                {triageResult.tools.length > 0 && (
                  <p className="meta">Tools: {triageResult.tools.join(", ")}</p>
                )}
                {triageResult.costBand && <p className="meta">Cost guide (estimate): {triageResult.costBand}</p>}
                {triageResult.callProfessionalIf && (
                  <p><strong>Call a professional if:</strong> {triageResult.callProfessionalIf}</p>
                )}
                {triageResult.safety && (
                  <div className="safety-note"><strong>Safety:</strong> {triageResult.safety}</div>
                )}
                <button
                  className="btn secondary small"
                  style={{ marginTop: 14 }}
                  onClick={() => {
                    setProfile((p) => ({
                      ...stripDemoEntries(p),
                      issues: [
                        {
                          id: uid(),
                          title: triageResult.title,
                          location: "Location to confirm",
                          urgency: triageResult.urgency,
                          likelyCause: triageResult.likelyCause,
                          steps: triageResult.steps,
                          tools: triageResult.tools,
                          costBand: triageResult.costBand,
                          safety: triageResult.safety,
                          status: triageResult.urgency === "monitor" ? "watching" : "open",
                        },
                        ...stripDemoEntries(p).issues,
                      ],
                    }));
                    setTriageResult(null);
                  }}
                >
                  Track this in my house profile
                </button>
              </article>
            )}
          </div>
        </section>

        {/* Inventory */}
        <section className="block" id="inventory">
          <h2>Where is it?</h2>
          <p className="sub">
            Everything Housemate has indexed from your drawer, shelf and cupboard photos.
            Search it, or just ask above.
          </p>
          <div className="search-bar">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items and places — try “batteries” or “garage”"
              aria-label="Search inventory"
            />
          </div>
          <div className="grid cols-3">
            {filteredItems.map((item) => (
              <article className="card" key={item.id}>
                <h3>{item.name}</h3>
                <p className="meta">{item.location}{item.detail ? ` — ${item.detail}` : ""}</p>
                {item.lastSeen && <p className="meta">Last seen {formatDate(item.lastSeen)}</p>}
                <button className="btn secondary small" onClick={() => removeEntry("items", item.id)}>
                  Remove
                </button>
              </article>
            ))}
          </div>
          {filteredItems.length === 0 && (
            <p className="meta" style={{ color: "var(--muted)" }}>
              Nothing matches “{search}”. Add a photo of where it lives and Housemate will index it.
            </p>
          )}
        </section>

        {/* Emergency card */}
        <section className="block" id="emergency">
          <div className="emergency">
            <h2>Emergency card</h2>
            <p className="sub">
              The three things you need at 2am with water coming through the ceiling.
              Keep this page bookmarked — and teach Housemate yours with a photo.
            </p>
            {profile.utilities.length === 0 && (
              <div className="card">
                <p className="meta">
                  No emergency locations yet. Photograph your stopcock and fuse box
                  below so they are here when you need them at 2am.
                </p>
              </div>
            )}
            <div className="grid cols-3">
              {emergencyUtilities.map((u) => (
                <article className="card" key={u.id}>
                  <h3>{u.label}</h3>
                  <p className="big-loc">{u.location}</p>
                  {u.notes && <p className="meta">{u.notes}</p>}
                  <button className="btn secondary small" onClick={() => removeEntry("utilities", u.id)}>
                    Remove
                  </button>
                </article>
              ))}
              {profile.utilities
                .filter((u) => !["stopcock", "fusebox", "gasmeter"].includes(u.kind))
                .map((u) => (
                  <article className="card" key={u.id}>
                    <h3>{u.label}</h3>
                    <p className="big-loc">{u.location}</p>
                    {u.notes && <p className="meta">{u.notes}</p>}
                    <button className="btn secondary small" onClick={() => removeEntry("utilities", u.id)}>
                      Remove
                    </button>
                  </article>
                ))}
            </div>
            <div className="safety-note" style={{ marginTop: 18 }}>
              <strong>Smell gas?</strong> Leave the house, do not touch light switches,
              and call the gas emergency line from outside (0800 111 999 in the UK).
              <strong> Water everywhere?</strong> Stopcock first, then electrics off in
              the affected area.
            </div>
          </div>
        </section>

        <footer className="site">
          <p>
            <strong>Housemate</strong> — built for the Google DeepMind / Cerebral Valley
            Gemini API New Year Hackathon. Photo analysis, grounded answers and triage
            call the Gemini API at runtime when a key is configured; otherwise the app
            runs in a clearly-labelled demo mode.
          </p>
          <p>
            Housemate is a helpful guide, not a substitute for qualified tradespeople.
            Gas work must be done by a Gas Safe registered engineer; fixed electrics and
            structural work need qualified professionals. Cost bands are rough UK
            estimates only. Demo house data is fictional.
          </p>
        </footer>
      </main>
    </>
  );
}
