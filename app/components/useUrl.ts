import { useEffect, useState } from "react";
import type { Picture } from "@/lib/projects";
import { pictureUrl } from "@/lib/useProjects";

/** A stored or bundled picture, once it is ready to show. */
export function useUrl(picture?: Picture): string | undefined {
  const id = picture?.id;
  const [loaded, setLoaded] = useState<{ id: string; url?: string }>();
  useEffect(() => {
    if (!picture) return;
    let live = true;
    pictureUrl(picture)
      .then((url) => live && setLoaded({ id: picture.id, url }))
      .catch(() => {});
    return () => {
      live = false;
    };
    // A picture never changes under its id.
  }, [id]);
  return picture?.url ?? (loaded && loaded.id === id ? loaded.url : undefined);
}
