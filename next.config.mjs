/** Cloudflare preview addresses, e.g. abc123-housemate.someone.workers.dev, but not the live one. */
export const PREVIEW_HOST = ".+-housemate\\..+\\.workers\\.dev";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep previews of unfinished work out of search results.
  async headers() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: PREVIEW_HOST }],
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
    ];
  },
};
export default nextConfig;
