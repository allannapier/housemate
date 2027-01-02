/** What the two routes that make pictures share. */
import { NextResponse } from "next/server";
import { GeminiError, geminiFailure } from "./gemini";

const MAX_BASE64_CHARS = 8_000_000; // ~6MB image

export const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The photo in a request, or the refusal to send back. */
export function photoFrom(
  imageBase64: unknown,
  mimeType: unknown = "image/jpeg",
  max = MAX_BASE64_CHARS
): { data: string; mimeType: string } | NextResponse {
  if (!imageBase64 || typeof imageBase64 !== "string") return refuse("No image provided", 400);
  if (imageBase64.length > max) return refuse("Image too large (max ~6MB)", 413);
  if (typeof mimeType !== "string" || !/^image\/(jpeg|png|webp)$/.test(mimeType)) {
    return refuse("Unsupported image type", 400);
  }
  return { data: imageBase64, mimeType };
}

export function pictureFailure(err: unknown, what: string, fallback: string): NextResponse {
  // Image models are only on paid keys, and a free one is refused or given no quota.
  const unpaid =
    err instanceof GeminiError &&
    ([403, 404].includes(err.status) ||
      /limit: 0\b/.test(err.message) ||
      (err.status === 400 && /billing|free tier/i.test(err.message)));
  if (unpaid) return refuse(`${what} isn’t available on this Gemini key.`, 503);
  const { error, status } = geminiFailure(err, fallback);
  return refuse(error, status);
}
