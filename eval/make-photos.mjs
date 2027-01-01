// Renders the synthetic test photos in eval/photos. Everything in them is made up,
// so expected.json knows exactly what is (and is not) there. No real house photos.
// Usage: node eval/make-photos.mjs
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

const W = 2048;
const H = 1536;

const text = (x, y, size, body, extra = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" font-family="Arial, sans-serif" ${extra}>${body}</text>`;
const rect = (x, y, w, h, fill, extra = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;

const scenes = {
  "boiler-front": [
    rect(0, 0, W, H, "#d9d4c8"),
    rect(620, 120, 800, 1150, "#fbfbf9", 'rx="40" stroke="#aaa" stroke-width="6"'),
    text(1020, 260, 64, "Worcester", 'text-anchor="middle" font-weight="bold" fill="#123a7a"'),
    text(1020, 320, 40, "BOSCH GROUP", 'text-anchor="middle" fill="#b00"'),
    text(1020, 420, 48, "Greenstar 30i", 'text-anchor="middle" fill="#333"'),
    rect(760, 820, 520, 220, "#1c2530", 'rx="16"'),
    rect(800, 855, 220, 120, "#9fd3b4"),
    text(910, 940, 64, "EA 227", 'text-anchor="middle" font-family="monospace"'),
    `<circle cx="1160" cy="920" r="70" fill="#eee" stroke="#444" stroke-width="6"/>`,
    `<line x1="1160" y1="920" x2="1122" y2="880" stroke="#c00" stroke-width="8"/>`,
    text(1160, 968, 24, "bar", 'text-anchor="middle"'),
    text(1108, 945, 22, "0"),
    text(1150, 872, 22, "2"),
    text(1200, 945, 22, "4"),
    text(860, 1020, 22, "RESET", 'fill="#fff"'),
    ...[700, 880, 1060, 1240].map((x) => rect(x, 1270, 40, 266, "#b87a4b")),
  ],
  "boiler-plate": [
    rect(0, 0, W, H, "#e8e8e4"),
    rect(300, 250, 1450, 1000, "#c9ccd0", 'rx="20" stroke="#666" stroke-width="5"'),
    text(380, 360, 56, "Worcester Bosch", 'font-weight="bold"'),
    ...[
      "Appliance: Gas-fired condensing combination boiler",
      "Model: Greenstar 30i    Type: C13, C33, C53",
      "G.C. No: 47-406-09",
      "Nat gas G20 - 20 mbar",
      "Heat input Qn: 30.0 kW (DHW)   24.0 kW (CH)",
      "Max water pressure PMS: 3 bar   PMW: 10 bar",
      "230 V ~ 50 Hz  IPX4D  150 W",
      "Serial No: 7716-150-0042198-7733600069",
    ].map((line, i) => text(380, 470 + i * 78, 34, line)),
    text(380, 1150, 26, "Made in the United Kingdom"),
  ],
  fusebox: [
    rect(0, 0, W, H, "#cfc8bb"),
    rect(200, 300, 1650, 800, "#f4f4f2", 'rx="24" stroke="#999" stroke-width="6"'),
    text(260, 400, 44, "HAGER  Consumer Unit", 'font-weight="bold"'),
    rect(260, 500, 170, 340, "#333"),
    text(345, 890, 30, "MAIN SWITCH", 'text-anchor="middle"'),
    text(345, 930, 30, "100A", 'text-anchor="middle"'),
    rect(460, 500, 220, 340, "#e8e8e8", 'stroke="#555" stroke-width="4"'),
    rect(545, 580, 50, 150, "#222"),
    text(570, 890, 30, "RCD 63A 30mA", 'text-anchor="middle"'),
    ...[
      ["Cooker", "B32"], ["Sockets Down", "B32"], ["Sockets Up", "B32"], ["Lights Down", "B6"],
      ["Lights Up", "B6"], ["Boiler", "B16"], ["Shower", "B40"], ["Garage", "B20"],
    ].flatMap(([label, rating], i) => {
      const x = 710 + i * 138;
      return [
        rect(x, 500, 120, 340, "#fff", 'stroke="#555" stroke-width="3"'),
        rect(x + 40, 590, 40, 110, "#222"),
        text(x + 60, 550, 30, rating, 'text-anchor="middle"'),
        rect(x, 860, 120, 130, "#fff7c2", 'stroke="#aa9" stroke-width="2"'),
        ...label.split(" ").map((w, j) => text(x + 60, 915 + j * 36, 27, w, 'text-anchor="middle"')),
      ];
    }),
  ],
  meter: [
    rect(0, 0, W, H, "#8d8f8a"),
    rect(450, 200, 1150, 1100, "#ececec", 'rx="60" stroke="#555" stroke-width="8"'),
    text(1025, 330, 52, "ELECTRICITY SMART METER", 'text-anchor="middle" font-weight="bold"'),
    rect(600, 430, 850, 280, "#a9c7a0", 'stroke="#333" stroke-width="5"'),
    text(1380, 590, 130, "014872.6", 'text-anchor="end" font-family="monospace"'),
    text(1390, 680, 44, "kWh  IMPORT", 'text-anchor="end"'),
    text(1025, 830, 34, "Press A for reading", 'text-anchor="middle"'),
    `<circle cx="850" cy="960" r="60" fill="#444"/><circle cx="1200" cy="960" r="60" fill="#444"/>`,
    text(850, 975, 44, "A", 'text-anchor="middle" fill="#fff"'),
    text(1200, 975, 44, "B", 'text-anchor="middle" fill="#fff"'),
    text(1025, 1130, 30, "Serial: E10BG04417", 'text-anchor="middle"'),
    text(1025, 1190, 30, "MPAN 1200023305967", 'text-anchor="middle"'),
  ],
  drawer: [
    rect(0, 0, W, H, "#7b5a3c"),
    rect(90, 90, W - 180, H - 180, "#d9c3a0", 'rx="20"'),
    // two passports
    ...[200, 520].flatMap((x) => [
      rect(x, 180, 270, 380, "#5b1428", 'rx="18"'),
      text(x + 135, 250, 34, "UNITED KINGDOM", 'text-anchor="middle" fill="#d9b45a"'),
      text(x + 135, 500, 40, "PASSPORT", 'text-anchor="middle" fill="#d9b45a"'),
    ]),
    rect(880, 200, 560, 320, "#1d4ed8", 'rx="10"'),
    text(1160, 380, 44, "CAR LOGBOOK (V5C)", 'text-anchor="middle" fill="#fff"'),
    // batteries
    ...[0, 1, 2, 3].flatMap((i) => [
      rect(1520 + i * 100, 220, 72, 260, "#222", 'rx="14"'),
      text(1556 + i * 100, 370, 30, "AA", 'text-anchor="middle" fill="#e8a317"'),
    ]),
    rect(220, 700, 560, 220, "#f2f2f2", 'rx="16"'),
    text(500, 790, 56, "Nurofen", 'text-anchor="middle" font-weight="bold" fill="#c1121f"'),
    text(500, 860, 36, "Ibuprofen 200mg   EXP 08/2027", 'text-anchor="middle"'),
    `<path d="M900 750 q 150 -130 300 0 t 260 60 q -60 160 -300 90 t -260 -40" fill="none" stroke="#111" stroke-width="22"/>`,
    rect(900, 730, 70, 46, "#999"),
    `<circle cx="1700" cy="760" r="120" fill="none" stroke="#111" stroke-width="70"/>`,
    text(1700, 950, 34, "Electrical tape", 'text-anchor="middle"'),
    rect(260, 1060, 500, 90, "#c1121f", 'rx="40"'),
    text(500, 1118, 40, "Maglite", 'text-anchor="middle" fill="#fff"'),
    `<g fill="#bbb" stroke="#555" stroke-width="5"><circle cx="1150" cy="1130" r="75"/><rect x="1210" y="1110" width="280" height="40"/><rect x="1420" y="1150" width="30" height="60"/><circle cx="1180" cy="1240" r="65"/><rect x="1230" y="1225" width="250" height="34"/></g>`,
    rect(1600, 1040, 260, 300, "#f7e7b4"),
    text(1730, 1120, 34, "Boiler", 'text-anchor="middle"'),
    text(1730, 1170, 34, "User Manual", 'text-anchor="middle"'),
  ],
  damp: [
    rect(0, 0, W, H, "#ece7dc"),
    rect(0, 1300, W, 236, "#8a6a4a"),
    rect(0, 1260, W, 40, "#fff"),
    `<defs><radialGradient id="d"><stop offset="0" stop-color="#6d5a2e" stop-opacity=".85"/><stop offset=".7" stop-color="#a08a52" stop-opacity=".55"/><stop offset="1" stop-color="#a08a52" stop-opacity="0"/></radialGradient></defs>`,
    `<ellipse cx="520" cy="1060" rx="520" ry="330" fill="url(#d)"/>`,
    ...Array.from({ length: 240 }, (_, i) => {
      const x = 180 + ((i * 97) % 640);
      const y = 1000 + ((i * 53) % 250);
      return `<circle cx="${x}" cy="${y}" r="${3 + (i % 7)}" fill="#1f2b1c" opacity=".7"/>`;
    }),
    rect(1300, 250, 520, 620, "#bcd7ee", 'stroke="#fff" stroke-width="40"'),
  ],
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
for (const [name, parts] of Object.entries(scenes)) {
  // A slight tilt and soft lighting, so it is not pin-sharp vector art.
  await page.setContent(
    `<body style="margin:0;background:#777"><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;transform:rotate(1.2deg) scale(1.02);filter:blur(0.6px)">${parts.join("")}</svg>
     <div style="position:fixed;inset:0;background:linear-gradient(120deg,rgba(255,255,255,.12),rgba(0,0,0,.18))"></div></body>`
  );
  await page.screenshot({ path: fileURLToPath(new URL(`./photos/${name}.jpg`, import.meta.url)), type: "jpeg", quality: 88 });
}
await browser.close();
