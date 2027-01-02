"use client";

import { useEffect, useState } from "react";
import { chosenShot, cleanedOf, type Room } from "@/lib/shoot";
import { pictureUrl } from "@/lib/useShoot";

export interface RoomPictures {
  id: string;
  name: string;
  before?: string;
  /** Not set until the room has been cleaned. */
  after?: string;
  /** What the picture being shown off is. */
  mark: "AI-staged" | "Example" | "";
  staged: boolean;
}

/** Each room's chosen still and its cleaned version, once read from the device. */
export function usePictures(rooms: Room[]): RoomPictures[] | null {
  const [loaded, setLoaded] = useState<RoomPictures[] | null>(null);
  const wanted = JSON.stringify(
    rooms.map((room) => ({ id: room.id, name: room.name, shot: chosenShot(room), after: cleanedOf(room), mode: room.mode }))
  );

  useEffect(() => {
    let live = true;
    Promise.all(
      (JSON.parse(wanted) as { id: string; name: string; shot: ReturnType<typeof chosenShot>; after?: ReturnType<typeof cleanedOf>; mode: Room["mode"] }[]).map(
        async ({ id, name, shot, after, mode }): Promise<RoomPictures> => ({
          id,
          name: name.trim() || "Room",
          before: await pictureUrl(shot).catch(() => undefined),
          after: after && (await pictureUrl(after).catch(() => undefined)),
          mark: shot.url && (!after || after.url) ? "Example" : after ? "AI-staged" : "",
          staged: !!after && mode === "staged",
        })
      )
    ).then((pictures) => live && setLoaded(pictures));
    return () => {
      live = false;
    };
  }, [wanted]);

  return loaded;
}
