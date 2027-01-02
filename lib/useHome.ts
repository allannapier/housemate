/**
 * The home on screen: kept on this device, and for a signed-in account saved online too.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { applyChanges, changes, hasChanges, noEntries, type Entries } from "./changes";
import { CloudError, downloadPhoto, syncHome, uploadPhotos } from "./cloud";
import { addRecords, emptyHome, upgradeV1 } from "./home";
import { keepForOffline } from "./offline";
import { choosePhotoStore, setPhotoSource, showPhoto } from "./photos";
import type { Home } from "./types";

/** A home from before accounts, and still where `next dev` without sign-in keeps it. */
const DEVICE_KEY = "housemate-home-v2";
const OLD_KEY = "housemate-profile-v1";
/** A demo's home stays in this tab, apart from the real one. Also cleared by the sign-in page. */
const DEMO_KEY = "housemate-demo";
/** Which account took over the home that was on this device, so no other one does. */
const OWNER_KEY = "housemate-home-owner";
const accountKey = (account: string) => `housemate-home:${account}`;

export type Saved =
  /** Nowhere to save online: a demo, local development, or the server can't just now. */
  | "local"
  /** Not heard from the server yet. */
  | "loading"
  | "online"
  | "offline"
  | "signin";

interface Stored {
  home: Home;
  /** What the server had when this device last heard from it. */
  base: Entries;
}

function deviceHome(): Home | null {
  const saved = localStorage.getItem(DEVICE_KEY);
  if (saved) return JSON.parse(saved) as Home;
  const old = localStorage.getItem(OLD_KEY);
  return old ? upgradeV1(JSON.parse(old)) : null;
}

function load(account?: string, demoId?: string): Stored {
  const stored: Stored = { home: emptyHome(), base: noEntries() };
  try {
    if (demoId) {
      const demo = JSON.parse(sessionStorage.getItem(DEMO_KEY) ?? "null");
      if (demo?.id === demoId) stored.home = demo.home as Home;
    } else if (!account) {
      stored.home = deviceHome() ?? stored.home;
    } else {
      const saved = localStorage.getItem(accountKey(account));
      if (saved) Object.assign(stored, JSON.parse(saved) as Stored);
      // What was already on this device goes to whoever signs in on it first.
      const before = localStorage.getItem(OWNER_KEY) ? null : deviceHome();
      if (before && !before.example && (before.records.length || before.reminders.length)) {
        stored.home = addRecords(stored.home, before.records, before.reminders);
        localStorage.setItem(accountKey(account), JSON.stringify(stored));
        localStorage.setItem(OWNER_KEY, account);
      }
    }
  } catch {
    /* unreadable: start fresh */
  }
  return stored;
}

export function useHome(account?: string, demoId?: string) {
  const [home, setHome] = useState<Home | null>(null);
  const [saved, setSaved] = useState<Saved>(account ? "loading" : "local");
  const base = useRef<Entries>(noEntries());
  const latest = useRef<Home | null>(null);
  const busy = useRef(false);
  const pulled = useRef(false);

  const sync = useCallback(async () => {
    const sent = latest.current;
    // The example home is made up, and is never saved.
    if (!account || busy.current || !sent) return;
    if (sent.example) return setSaved((s) => (s === "loading" ? "local" : s));
    busy.current = true;
    try {
      const mine = changes(base.current, sent);
      await uploadPhotos(account, mine.put.records, base.current.records);
      const server = await syncHome(account, mine);
      setHome((current) => {
        if (!current || current.example) return current;
        base.current = server;
        // Anything changed here while that was on its way stays, to be sent next.
        return { example: false, ...applyChanges(server, changes(sent, current)) };
      });
      setSaved("online");
      // Keep every photo here too, so that cards can be seen without signal.
      void (async () => {
        for (const { photoId } of server.records) if (photoId) await showPhoto(photoId).catch(() => {});
      })();
    } catch (err) {
      const status = err instanceof CloudError ? err.status : 0;
      setSaved(status === 401 || status === 409 ? "signin" : status ? "local" : "offline");
    } finally {
      busy.current = false;
    }
  }, [account]);

  useEffect(() => {
    // Storage only exists in the browser, so load after the first render.
    choosePhotoStore(!!demoId);
    setPhotoSource(account ? (id) => downloadPhoto(account, id) : undefined);
    const stored = load(account, demoId);
    base.current = stored.base;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHome(stored.home);
    if (!account) return;

    keepForOffline().catch(() => {});
    // Catch up with other devices, and send anything that couldn't be sent.
    const again = () => {
      if (document.visibilityState === "visible") sync();
    };
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", again);
    };
  }, [account, demoId, sync]);

  useEffect(() => {
    latest.current = home;
    if (!home) return;
    try {
      if (demoId) sessionStorage.setItem(DEMO_KEY, JSON.stringify({ id: demoId, home }));
      else if (account) localStorage.setItem(accountKey(account), JSON.stringify({ home, base: base.current }));
      else localStorage.setItem(DEVICE_KEY, JSON.stringify(home));
    } catch {
      /* storage unavailable */
    }
    if (!pulled.current || (!home.example && hasChanges(changes(base.current, home)))) {
      pulled.current = true;
      sync();
    }
  }, [home, account, demoId, sync]);

  /** There are changes here that the server doesn't have yet. */
  const waiting = !!account && !!home && !home.example && hasChanges(changes(base.current, home));

  return { home, setHome, saved, waiting };
}

/** Where the home is kept, in one line. */
export function savedNote(saved: Saved, waiting: boolean, demo: boolean): string {
  if (demo) return "A demo home, kept only in this tab.";
  if (saved === "loading" || (saved === "online" && waiting)) return "Saving…";
  if (saved === "online") return "Saved to your account.";
  if (saved === "offline") {
    return waiting ? "Saved on this phone. It’ll upload when you’re online." : "Offline. This is the copy on your phone.";
  }
  if (saved === "signin") return "Saved on this phone. Reload to sign in and upload it.";
  return "Saved only on this phone.";
}
