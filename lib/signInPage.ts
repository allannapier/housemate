import { googleConfigured } from "./auth";

const ERRORS: Record<string, string> = {
  refused: "That Google account isn’t approved.",
  failed: "Sign-in didn’t work. Try again.",
};

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Google's mark, as its sign-in buttons require. */
const G = `<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2 5-4.4 6.6v5.5h7.1c4.2-3.9 6.6-9.5 6.6-16.1z"/><path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9H4.5v5.7C8.1 41.1 15.4 46 24 46z"/><path fill="#FBBC05" d="M11.8 28.3c-.4-1.3-.7-2.8-.7-4.3s.3-3 .7-4.3V14H4.5C3 17 2 20.4 2 24s1 7 2.5 10l7.3-5.7z"/><path fill="#EA4335" d="M24 10.7c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.4 2 8.1 6.9 4.5 14l7.3 5.7c1.7-5.2 6.5-9 12.2-9z"/></svg>`;

/**
 * The one screen anyone can see. Self-contained, as the app's own files are behind sign-in.
 * `demoKey` is set only when the page was opened from the demo link.
 */
export function signInPage(demoKey: string | null, error: string | null): string {
  const message = !googleConfigured() ? "Sign-in isn’t set up yet." : error && ERRORS[error];
  const google = demoKey ? `<input type="hidden" name="demo" value="${escape(demoKey)}">` : "";
  // Tapping Demo clears the last demo's home and photos from this tab.
  const demo = demoKey
    ? `<form method="post" action="/auth/demo" onsubmit="try{sessionStorage.removeItem('housemate-demo');indexedDB.deleteDatabase('housemate-demo')}catch(e){}">
  <input type="hidden" name="key" value="${escape(demoKey)}">
  <button class="demo">Demo</button>
</form>`
    : "";
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f4f6fb">
<title>Showhome</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { min-height: 100dvh; display: grid; place-items: center; padding: 16px; background: #f4f6fb; color: #121a2b; font: 16px/1.4 ui-rounded, "Segoe UI", system-ui, sans-serif; }
  main { width: 100%; max-width: 320px; display: flex; flex-direction: column; gap: 12px; text-align: center; }
  h1 { font-size: 32px; }
  h1 + p { color: #545e73; margin-bottom: 20px; }
  button { width: 100%; height: 52px; display: flex; align-items: center; justify-content: center; gap: 12px; border-radius: 999px; font: inherit; font-weight: 800; cursor: pointer; }
  .google { border: 1px solid #838da3; background: #fff; color: inherit; }
  .demo { border: 0; background: #2352d9; color: #fff; }
  [role="alert"] { color: #b3352b; }
  :focus-visible { outline: 3px solid #2352d9; outline-offset: 2px; }
</style>
</head>
<body>
<main>
<h1>Showhome</h1>
<p>Film it as it is. Show it at its best.</p>
<form method="get" action="/auth/google">${google}<button class="google">${G}Sign in with Google</button></form>
${demo}
${message ? `<p role="alert">${message}</p>` : ""}
</main>
</body>
</html>`;
}
