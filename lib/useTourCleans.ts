/** Photos asked to be cleaned or remodelled during a tour, held until it is saved or discarded. */
import { useCallback, useState } from "react";
import type { CleanJob } from "./live"; // types only: the tour's code loads on tap
import type { Found } from "./gemini"; // types only: it is server code
import { requestCleaned, requestDesign, roomFacts } from "./useShoot";
import type { HouseRecord } from "./types";

/** Longer than this and it is given up, so that saving isn't held for ever. */
const LIMIT = 120_000;

export interface TourClean extends CleanJob {
  /** The cleaned picture, once it arrives. */
  after?: string;
  /** Search results that came with a design. */
  found?: Found;
  error?: string;
}

export const isCleaning = (clean: TourClean) => !clean.after && !clean.error;

export function useTourCleans() {
  const [cleans, setCleans] = useState<TourClean[]>([]);

  const cleanOnTour = useCallback((job: CleanJob, records: HouseRecord[]) => {
    setCleans((list) => [...list, job]);
    // A result for a tour since discarded finds nothing to land on.
    const settle = (result: Partial<TourClean>) =>
      setCleans((list) => list.map((c) => (c.still === job.still ? { ...c, ...result } : c)));
    const limit = AbortSignal.timeout(LIMIT);
    const { still, room, request, mode, style } = job;
    const made =
      mode === "design"
        ? requestDesign(still, { room, request }, limit).then(({ picture, found }) => ({ after: picture, found }))
        : requestCleaned(still, { ...roomFacts({ name: room }, records), mode, style, request }, limit).then((after) => ({
            after,
          }));
    made
      .then(settle)
      .catch((err: Error) => settle({ error: err.message }));
  }, []);

  const clearCleans = useCallback(() => setCleans([]), []);

  return { cleans, cleanOnTour, clearCleans };
}
