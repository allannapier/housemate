/** Photos asked to be cleaned during a tour, held until the tour is saved or discarded. */
import { useCallback, useState } from "react";
import type { CleanJob } from "./live"; // types only: the tour's code loads on tap
import { requestCleaned, roomFacts } from "./useShoot";
import type { HouseRecord } from "./types";

/** Longer than this and it is given up, so that saving isn't held for ever. */
const LIMIT = 120_000;

export interface TourClean extends CleanJob {
  /** The cleaned picture, once it arrives. */
  after?: string;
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
    requestCleaned(
      job.still,
      { ...roomFacts({ name: job.room }, records), mode: job.mode, style: job.style, request: job.request },
      AbortSignal.timeout(LIMIT)
    )
      .then((after) => settle({ after }))
      .catch((err: Error) => settle({ error: err.message }));
  }, []);

  const clearCleans = useCallback(() => setCleans([]), []);

  return { cleans, cleanOnTour, clearCleans };
}
