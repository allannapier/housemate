import { defineConfig, devices } from "@playwright/test";

// The specs answer /api/* themselves, so no Gemini key is needed.
export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  use: { baseURL: "http://localhost:3100" },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: { command: "npm run build && npm start -- -p 3100", url: "http://localhost:3100", timeout: 180_000 },
});
