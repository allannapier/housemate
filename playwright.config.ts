import { defineConfig, devices } from "@playwright/test";
import { AUTH, SIGNED_IN } from "./e2e/auth.env";

// The specs answer /api/* themselves, so no Gemini key is needed.
export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  globalSetup: "./e2e/setup.ts",
  use: { baseURL: "http://localhost:3100", storageState: SIGNED_IN },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npm run build && npm start -- -p 3100",
    // The sign-in screen answers 401, which Playwright takes as ready.
    url: "http://localhost:3100",
    timeout: 180_000,
    env: AUTH,
  },
});
