import type { Picture } from "@/lib/projects";
import { useUrl } from "./useUrl";

/** A stored or bundled picture filling its box. */
export default function Thumb({ picture, className, alt = "" }: { picture?: Picture; className: string; alt?: string }) {
  const url = useUrl(picture);
  return (
    <span className={className}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt={alt} />}
    </span>
  );
}
