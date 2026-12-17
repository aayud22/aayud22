#!/usr/bin/env node
// Profile card generator: renders animated SVG cards for a GitHub profile README.
// No dependencies. Run:  node scripts/generate.mjs          (needs GITHUB_TOKEN)
//                        node scripts/generate.mjs --demo   (sample data, no token)
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ICONS from "./icons.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "cards");
const CONFIG = JSON.parse(readFileSync(join(ROOT, "profile.config.json"), "utf8"));
const DEMO = process.argv.includes("--demo");

/* ───────────────────────── themes ───────────────────────── */

const THEMES = {
  ember: {
    dark: { panel: "#0f0f12", panel2: "#17171c", border: "#26262e", text: "#f4f4f5", muted: "#a1a1aa", faint: "#5b5b66", a: "#ff7a59", b: "#ffc24b", ok: "#4ade80" },
    light: { panel: "#ffffff", panel2: "#f6f6f7", border: "#e6e6ea", text: "#0b0b0e", muted: "#55555f", faint: "#a5a5ae", a: "#e9542e", b: "#e09a00", ok: "#16a34a" },
  },
  mono: {
    dark: { panel: "#0c0c0d", panel2: "#161618", border: "#2a2a2d", text: "#fafafa", muted: "#a3a3a3", faint: "#525252", a: "#e5e5e5", b: "#8a8a8a", ok: "#4ade80" },
    light: { panel: "#ffffff", panel2: "#f5f5f5", border: "#e5e5e5", text: "#0a0a0a", muted: "#525252", faint: "#a3a3a3", a: "#171717", b: "#737373", ok: "#16a34a" },
  },
  lagoon: {
    dark: { panel: "#0b1116", panel2: "#111a21", border: "#1f2c36", text: "#ecf4f8", muted: "#93a7b4", faint: "#4b5d69", a: "#38bdf8", b: "#34d399", ok: "#4ade80" },
    light: { panel: "#ffffff", panel2: "#f3f8fa", border: "#dde8ee", text: "#0b1720", muted: "#4d6270", faint: "#9fb2be", a: "#0284c7", b: "#059669", ok: "#16a34a" },
  },
  tokyonight: {
    dark: { panel: "#1a1b26", panel2: "#212433", border: "#2f3449", text: "#c0caf5", muted: "#9aa5ce", faint: "#565f89", a: "#7aa2f7", b: "#bb9af7", ok: "#9ece6a" },
    light: { panel: "#e9eaef", panel2: "#e1e2e7", border: "#c8cbdb", text: "#283a73", muted: "#5a6491", faint: "#9aa1c4", a: "#2e7de9", b: "#9854f1", ok: "#587539" },
    editor: { bg: "#16161e", bar: "#1f2030", border: "#2a2e42", text: "#c0caf5", faint: "#3b4261", punct: "#89ddff", str: "#9ece6a", key: "#7aa2f7", kw: "#bb9af7" },
  },
};
// The code editor in the hero stays dark in both modes. A theme can set its own.
let EDITOR = { bg: "#0b0b0e", bar: "#141418", border: "#24242b", text: "#e4e4e7", faint: "#4a4a55", punct: "#8b8b96", str: "#ffd27a", key: "#9cc4ff", kw: "#ff8f6b" };

/* ───────────────────────── helpers ───────────────────────── */

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const r1 = (n) => Math.round(n * 10) / 10;
const fmt = (n) => (n >= 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : n.toLocaleString("en-US"));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const shortDate = (iso) => { const d = new Date(iso + "T00:00:00Z"); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };

const rgb = (h) => { h = h.replace("#", ""); if (h.length === 3) h = [...h].map((c) => c + c).join(""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (x, y, t) => { const [p, q] = [rgb(x), rgb(y)]; return hex(p.map((v, i) => v + (q[i] - v) * t)); };
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (x, y) => { const [l1, l2] = [lum(x), lum(y)].sort((m, n) => n - m); return (l1 + 0.05) / (l2 + 0.05); };
// Brand colour, unless it would disappear on the panel (black logos in dark mode, etc.).
const iconColor = (brand, t) => (contrast("#" + brand, t.panel2) < 1.9 ? t.text : "#" + brand);

// Rough text width, good enough for layout without a font engine.
function textWidth(s, size, mono = false) {
  if (mono) return s.length * size * 0.6;
  let w = 0;
  for (const ch of s) {
    if ("il.,:;'|!".includes(ch)) w += 0.27;
    else if ("frtI() -".includes(ch)) w += 0.36;
    else if ("mwMW".includes(ch)) w += 0.85;
    else if (ch >= "A" && ch <= "Z") w += 0.66;
    else if (ch >= "0" && ch <= "9") w += 0.57;
    else w += 0.54;
  }
  return w * size;
}
function wrap(text, size, max, maxLines = 3) {
  const words = text.split(/\s+/); const lines = []; let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (textWidth(next, size) > max && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S+$/, "") + "…"; }
  return lines;
}

const SANS = `'Inter','Segoe UI Variable','Segoe UI',-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif`;
const MONO = `ui-monospace,'SF Mono','JetBrains Mono','Cascadia Code',Menlo,Consolas,monospace`;

// Shared frame: rounded panel, accent gradient, base styles, reduced-motion opt-out.
// Every animation is written so its resting state is the finished card, so
// "reduced motion" simply switches animations off.
function frame({ w, h, t, title, desc, body, css = "", defs = "" }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>
<defs>
<linearGradient id="ga" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${t.a}"/><stop offset="1" stop-color="${t.b}"/></linearGradient>
<clipPath id="card"><rect width="${w}" height="${h}" rx="16"/></clipPath>
${defs}
</defs>
<style>
text{font-family:${SANS};fill:${t.text}}
.m{font-family:${MONO}}
.lbl{font-family:${MONO};font-size:10.5px;letter-spacing:.14em;fill:${t.muted};font-weight:600}
.mut{fill:${t.muted}}
.fade{animation:fade .7s cubic-bezier(.2,.7,.2,1) both}
@keyframes fade{from{opacity:0;transform:translateY(6px)}}
@keyframes rise{from{transform:scaleY(0)}}
@keyframes pop{from{opacity:0;transform:scale(.6)}}
${css}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<g clip-path="url(#card)">
<rect width="${w}" height="${h}" fill="${t.panel}"/>
${body}
</g>
<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="15.5" fill="none" stroke="${t.border}"/>
</svg>
`;
}

function icon(slug, x, y, size, t, colorOverride) {
  const ic = ICONS[slug];
  if (!ic) { // monogram fallback
    const label = slug.slice(0, 2).toUpperCase();
    return `<text x="${x + size / 2}" y="${y + size * 0.72}" text-anchor="middle" font-size="${size * 0.6}" font-weight="700" fill="${t.muted}">${esc(label)}</text>`;
  }
  const k = size / 24;
  return `<path transform="translate(${x} ${y}) scale(${r1(k * 100) / 100})" fill="${colorOverride || iconColor(ic.hex, t)}" d="${ic.path}"/>`;
}
const stackEntry = (s) => { const [slug, label] = s.split(":"); return { slug, label: label || ICONS[slug]?.title || slug }; };

/* ───────────────────────── cards ───────────────────────── */

function heroCard(t, data) {
  const W = 840, H = 300, cfg = CONFIG.hero;
  let body = "";
  // ambient glow + dot grid
  body += `<circle class="drift1" cx="150" cy="10" r="230" fill="url(#glowA)"/><circle class="drift2" cx="720" cy="300" r="220" fill="url(#glowB)"/>`;
  body += `<rect width="${W}" height="${H}" fill="url(#dots)"/>`;

  // status pill
  const st = cfg.status, stW = textWidth(st, 12) + 44;
  body += `<g class="fade" style="animation-delay:.05s"><rect x="40" y="34" width="${r1(stW)}" height="28" rx="14" fill="${t.panel2}" stroke="${t.border}"/>
<circle cx="57" cy="48" r="4" fill="${t.ok}"/><circle class="ping" cx="57" cy="48" r="4" fill="none" stroke="${t.ok}" stroke-width="2"/>
<text x="69" y="52.5" font-size="12" class="mut">${esc(st)}</text></g>`;

  body += `<text class="fade" style="animation-delay:.15s" x="38" y="124" font-size="50" font-weight="800" letter-spacing="-1.5" fill="url(#ga)">${esc(cfg.name)}</text>`;
  body += `<text class="fade" style="animation-delay:.25s" x="40" y="158" font-size="19" font-weight="600">${esc(cfg.role)}</text>`;
  wrap(cfg.tagline, 14, 400, 2).forEach((ln, i) => {
    body += `<text class="fade mut" style="animation-delay:${0.33 + i * 0.05}s" x="40" y="${190 + i * 21}" font-size="14">${esc(ln)}</text>`;
  });

  // tech chips
  let cx = 40;
  cfg.chips.map(stackEntry).forEach(({ slug, label }, i) => {
    const w = textWidth(label, 12) + 42;
    if (cx + w > 468) return;
    body += `<g class="fade" style="animation-delay:${0.45 + i * 0.06}s"><rect x="${r1(cx)}" y="240" width="${r1(w)}" height="30" rx="15" fill="${t.panel2}" stroke="${t.border}"/>${icon(slug, cx + 11, 248, 14, t)}<text x="${r1(cx + 31)}" y="259.5" font-size="12" font-weight="500">${esc(label)}</text></g>`;
    cx += w + 8;
  });

  // code editor with a typing effect
  const ex = 482, ey = 30, ew = 320, eh = 240, lh = 20.5, fs = 12.2, cw = fs * 0.6;
  let ed = `<rect x="${ex}" y="${ey}" width="${ew}" height="${eh}" rx="12" fill="${EDITOR.bg}" stroke="${EDITOR.border}"/>
<path d="M${ex} ${ey + 12}a12 12 0 0 1 12-12h${ew - 24}a12 12 0 0 1 12 12v18h-${ew}z" fill="${EDITOR.bar}"/>
<circle cx="${ex + 16}" cy="${ey + 15}" r="4.5" fill="#ff5f57"/><circle cx="${ex + 31}" cy="${ey + 15}" r="4.5" fill="#febc2e"/><circle cx="${ex + 46}" cy="${ey + 15}" r="4.5" fill="#28c840"/>
<text x="${ex + ew / 2}" y="${ey + 19}" text-anchor="middle" font-size="11" class="m" style="fill:${EDITOR.punct}">${esc(cfg.code.file)}</text>`;
  // The snippet types itself out, holds, erases and types again on a loop.
  const lines = cfg.code.lines, spans = [];
  let tcur = 0.7;
  lines.forEach((line) => { const dur = Math.max(0.15, line.length * 0.035); spans.push([tcur, tcur + dur]); tcur += dur + 0.12; });
  const typedAt = tcur, CYCLE = typedAt + 7, eraseAt = CYCLE - 0.8, pct = (s) => r1((s / CYCLE) * 1000) / 10;
  let typeKf = "", lastX = 0, lastY = 0;
  lines.forEach((line, i) => {
    const y = ey + 54 + i * lh, x = ex + 40;
    ed += `<text x="${ex + 26}" y="${y}" text-anchor="end" font-size="${fs}" class="m" style="fill:${EDITOR.faint}">${i + 1}</text>`;
    ed += `<text x="${x}" y="${y}" font-size="${fs}" class="m" xml:space="preserve">${highlight(line)}</text>`;
    const lw = r1(line.length * cw + 2), n = line.length;
    if (line.trim()) {
      const [s, e] = spans[i];
      typeKf += `@keyframes ty${i}{0%,${pct(s)}%{transform:translateX(0);animation-timing-function:steps(${n})}${pct(e)}%,${pct(eraseAt)}%{transform:translateX(${lw}px)}${pct(eraseAt)}%{animation-timing-function:steps(${Math.min(n, 8)})}100%{transform:translateX(0)}}\n`;
      ed += `<rect x="${r1(x - 1)}" y="${r1(y - fs)}" width="${lw}" height="${r1(fs + 5)}" fill="${EDITOR.bg}" style="transform:translateX(${lw}px);animation:ty${i} ${r1(CYCLE)}s linear infinite"/>`;
    }
    lastX = x + n * cw + 3; lastY = y;
  });
  ed += `<g style="animation:caretShow ${r1(CYCLE)}s linear infinite"><rect class="caret" x="${r1(lastX)}" y="${r1(lastY - fs + 1)}" width="7" height="${fs + 3}" fill="${t.a}"/></g>`;
  typeKf += `@keyframes caretShow{0%,${pct(typedAt - 0.1)}%{opacity:0}${pct(typedAt)}%,${pct(eraseAt)}%{opacity:1}${pct(eraseAt + 0.05)}%,100%{opacity:0}}`;
  body += `<g clip-path="url(#ed)" class="fade" style="animation-delay:.2s">${ed}</g>`;

  const defs = `<radialGradient id="glowA"><stop offset="0" stop-color="${t.a}" stop-opacity=".20"/><stop offset="1" stop-color="${t.a}" stop-opacity="0"/></radialGradient>
<radialGradient id="glowB"><stop offset="0" stop-color="${t.b}" stop-opacity=".16"/><stop offset="1" stop-color="${t.b}" stop-opacity="0"/></radialGradient>
<pattern id="dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="${t.faint}" opacity=".28"/></pattern>
<clipPath id="ed"><rect x="${ex}" y="${ey}" width="${ew}" height="${eh}" rx="12"/></clipPath>`;
  const css = `.ping{transform-box:fill-box;transform-origin:center;animation:ping 1.8s cubic-bezier(0,0,.2,1) infinite}
@keyframes ping{0%{transform:scale(1);opacity:.9}80%,100%{transform:scale(3);opacity:0}}
${typeKf}
.caret{animation:blink 1.1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.drift1{animation:drift 14s ease-in-out infinite alternate}.drift2{animation:drift 17s ease-in-out infinite alternate-reverse}
@keyframes drift{to{transform:translate(40px,20px)}}`;
  return frame({ w: W, h: H, t, title: `${cfg.name}: ${cfg.role}`, desc: `${cfg.tagline} ${cfg.status}.`, body, css, defs });
}

function highlight(line) {
  const out = []; const re = /("[^"]*")|\b(const|let|export|default|return|import|from)\b|\b([A-Za-z_]\w*)(?=\s*:)|([{}\[\](),;:=.])/g;
  let last = 0, m;
  const span = (s, c) => `<tspan style="fill:${c}">${esc(s)}</tspan>`;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(span(line.slice(last, m.index), EDITOR.text));
    if (m[1]) out.push(span(m[1], EDITOR.str)); else if (m[2]) out.push(span(m[2], EDITOR.kw)); else if (m[3]) out.push(span(m[3], EDITOR.key)); else out.push(span(m[4], EDITOR.punct));
    last = re.lastIndex;
  }
  if (last < line.length) out.push(span(line.slice(last), EDITOR.text));
  return out.join("");
}

function statsCard(t, d) {
  const W = 840, H = 236;
  let body = `<text class="lbl" x="30" y="40">ACTIVITY · LAST 12 MONTHS</text>`;
  body += `<text class="fade" x="28" y="92" font-size="44" font-weight="800" letter-spacing="-1.5" fill="url(#ga)">${fmt(d.total)}</text>`;
  body += `<text class="fade mut" x="${r1(36 + textWidth(fmt(d.total), 44) * 1.12)}" y="91" font-size="13">contributions</text>`;
  const tiles = [
    ["CURRENT STREAK", d.currentStreak, d.currentStreak === 1 ? "day" : "days"],
    ["LONGEST STREAK", d.longestStreak, "days"],
    ["COMMITS", fmt(d.commits), "past year"],
    ["PULL REQUESTS", fmt(d.prs), "past year"],
    ["ALL-TIME", fmt(d.allTime), `since ${d.since}`],
    ["BEST DAY", d.bestDay.count, shortDate(d.bestDay.date)],
  ];
  tiles.forEach(([k, v, u], i) => {
    const x = 28 + (i % 3) * 126, y = 114 + Math.floor(i / 3) * 56;
    body += `<g class="fade" style="animation-delay:${0.1 + i * 0.06}s"><rect x="${x}" y="${y}" width="118" height="48" rx="10" fill="${t.panel2}" stroke="${t.border}"/>
<text x="${x + 11}" y="${y + 17}" class="m mut" font-size="8.6" letter-spacing=".08em" font-weight="600">${k}</text>
<text x="${x + 11}" y="${y + 38}" font-size="17" font-weight="700">${esc(v)}<tspan class="mut" font-size="10.5" font-weight="400" dx="5">${esc(u)}</tspan></text></g>`;
  });
  body += `<line x1="420" y1="30" x2="420" y2="206" stroke="${t.border}"/>`;

  // weekly bars
  const bx = 446, bw = 366, by = 60, bh = 128, n = d.weeks.length, max = Math.max(1, ...d.weeks.map((w) => w.total));
  const peakW = d.weeks.reduce((a, w) => (w.total > a.total ? w : a), d.weeks[0]);
  body += `<text class="lbl" x="${bx}" y="40">WEEKLY CONTRIBUTIONS</text><text class="m mut" x="${bx + bw}" y="40" text-anchor="end" font-size="10.5">peak ${peakW.total} / week</text>`;
  [0.5, 1].forEach((f) => (body += `<line x1="${bx}" x2="${bx + bw}" y1="${r1(by + bh - bh * f)}" y2="${r1(by + bh - bh * f)}" stroke="${t.border}" stroke-dasharray="2 4"/>`));
  const step = bw / n;
  d.weeks.forEach((w, i) => {
    const h = w.total ? Math.max(3, (w.total / max) * bh) : 2;
    const fill = w.total ? (w === peakW ? t.b : "url(#bar)") : t.border;
    body += `<rect class="bar" style="animation-delay:${r1(0.2 + i * 0.012)}s,${r1(1 + i * 0.06)}s" x="${r1(bx + i * step + 0.8)}" y="${r1(by + bh - h)}" width="${r1(step - 1.8)}" height="${r1(h)}" rx="1.6" fill="${fill}"/>`;
  });
  body += `<line x1="${bx}" x2="${bx + bw}" y1="${by + bh + 0.5}" y2="${by + bh + 0.5}" stroke="${t.border}"/>`;
  let lastM = -1;
  d.weeks.forEach((w, i) => {
    const m = new Date(w.start + "T00:00:00Z").getUTCMonth();
    if (m !== lastM && i < n - 2) { if (lastM !== -1 && m % 2 === 0) body += `<text class="m mut" x="${r1(bx + i * step)}" y="${by + bh + 20}" font-size="10">${MONTHS[m]}</text>`; lastM = m; }
  });
  const defs = `<linearGradient id="bar" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${t.a}" stop-opacity=".55"/><stop offset="1" stop-color="${t.a}"/></linearGradient>`;
  const css = `.bar{transform-box:fill-box;transform-origin:50% 100%;animation:rise .6s cubic-bezier(.2,.8,.2,1) both,wave 4s ease-in-out infinite}
@keyframes wave{0%,100%{opacity:1}50%{opacity:.4}}`;
  return frame({ w: W, h: H, t, title: "GitHub activity", desc: `${d.total} contributions in the last 12 months. Current streak ${d.currentStreak} days, longest ${d.longestStreak} days, ${d.commits} commits, ${d.prs} pull requests, ${d.allTime} all-time.`, body, css, defs });
}

// Isometric "commit skyline": each day is a tower, rising from the bottom-left
// (a year ago) to the top-right (today).
function skylineCard(t, d) {
  const W = 840, H = 450;
  const Wv = [10.6, -4.3], Dv = [8.2, 4.1], O = [44, 392], HMAX = 92, G = 0.82;
  const max = Math.max(1, ...d.days.map((x) => x.count));
  const ramp = [t.panel2, mix(t.panel2, t.a, 0.4), mix(t.panel2, t.a, 0.7), t.a, t.b];
  const pt = (w, dd, h = 0) => [O[0] + w * Wv[0] + dd * Dv[0], O[1] + w * Wv[1] + dd * Dv[1] - h];
  const P = (p) => `${r1(p[0])},${r1(p[1])}`;
  const cells = d.days.map((x) => ({ ...x })).sort((p, q) => (p.dd - p.w) - (q.dd - q.w) || p.w - q.w);
  let city = "";
  let peak = null;
  for (const c of cells) {
    const h = c.count ? 4 + (HMAX - 4) * Math.sqrt(c.count / max) : 1.4;
    const top = ramp[c.level];
    const left = c.count ? mix(top, "#000000", 0.22) : mix(t.panel2, t.border, 0.9);
    const right = c.count ? mix(top, "#000000", 0.42) : t.border;
    const a = pt(c.w, c.dd), b = pt(c.w + G, c.dd), cc = pt(c.w + G, c.dd + G), e = pt(c.w, c.dd + G);
    const up = (p) => [p[0], p[1] - h];
    const delay = r1(0.15 + c.w * 0.016 + c.dd * 0.01);
    city += `<g class="${c.count ? "bld" : ""}"${c.count ? ` style="animation-delay:${delay}s"` : ""}><path d="M${P(e)}L${P(cc)}L${P(up(cc))}L${P(up(e))}Z" fill="${right}"/><path d="M${P(a)}L${P(e)}L${P(up(e))}L${P(up(a))}Z" fill="${left}"/><path d="M${P(up(a))}L${P(up(b))}L${P(up(cc))}L${P(up(e))}Z" fill="${top}"/>${c.count ? `<path class="glint" style="animation-delay:${r1(1.5 + c.w * 0.07 + c.dd * 0.03)}s" d="M${P(up(a))}L${P(up(b))}L${P(up(cc))}L${P(up(e))}Z" fill="#ffffff"/>` : ""}</g>`;
    if (c.count === max && (!peak || c.date > peak.date)) peak = { ...c, h };
  }
  let body = `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
  body += `<text class="lbl" x="30" y="42">COMMIT SKYLINE</text>`;
  body += `<text class="fade" x="28" y="90" font-size="40" font-weight="800" letter-spacing="-1.2" fill="url(#ga)">${fmt(d.total)}</text>`;
  body += `<text class="fade mut" x="30" y="114" font-size="13">contributions in the last year</text>`;
  // legend
  body += `<g class="fade" style="animation-delay:.3s"><text class="m mut" x="30" y="146" font-size="10">less</text>`;
  ramp.forEach((c, i) => (body += `<rect x="${60 + i * 15}" y="137" width="11" height="11" rx="2.5" fill="${c}" stroke="${t.border}" stroke-width="${i ? 0 : 1}"/>`));
  body += `<text class="m mut" x="${60 + 5 * 15 + 4}" y="146" font-size="10">more  ·  height = contributions</text></g>`;
  body += `<g>${city}</g>`;
  if (peak) {
    const tp = pt(peak.w + G / 2, peak.dd + G / 2, peak.h);
    const label = `${peak.count} · ${shortDate(peak.date)}`, lw = textWidth(label, 11, true) + 18;
    body += `<g class="pin"><line x1="${r1(tp[0])}" y1="${r1(tp[1] - 4)}" x2="${r1(tp[0])}" y2="${r1(tp[1] - 26)}" stroke="${t.b}" stroke-width="1.4"/><circle cx="${r1(tp[0])}" cy="${r1(tp[1] - 3)}" r="2.6" fill="${t.b}"/>
<rect x="${r1(tp[0] - lw / 2)}" y="${r1(tp[1] - 47)}" width="${r1(lw)}" height="21" rx="10.5" fill="${t.panel}" stroke="${t.b}"/><text class="m" x="${r1(tp[0])}" y="${r1(tp[1] - 32.5)}" text-anchor="middle" font-size="11" font-weight="600">${esc(label)}</text></g>`;
  }
  // insights
  const ins = [
    ["BUSIEST MONTH", d.busiestMonth.label, `${d.busiestMonth.count} contributions`],
    ["FAVOURITE DAY", d.favDay.label, `${d.favDay.count} contributions`],
    ["ACTIVE DAYS", d.activeDays, `of ${d.days.length} · ${Math.round((d.activeDays / d.days.length) * 100)}%`],
    ["DAILY AVERAGE", (d.total / d.days.length).toFixed(1), "per day"],
  ];
  ins.forEach(([k, v, s], i) => {
    const x = 572 + (i % 2) * 128, y = 330 + Math.floor(i / 2) * 54;
    body += `<g class="fade" style="animation-delay:${0.9 + i * 0.08}s"><text class="m mut" x="${x}" y="${y}" font-size="9" letter-spacing=".1em" font-weight="600">${k}</text><text x="${x}" y="${y + 21}" font-size="16" font-weight="700">${esc(v)}</text><text class="mut" x="${x}" y="${y + 36}" font-size="10.5">${esc(s)}</text></g>`;
  });
  const defs = `<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.panel}"/><stop offset=".6" stop-color="${t.panel}"/><stop offset="1" stop-color="${mix(t.panel, t.a, 0.07)}"/></linearGradient>`;
  const css = `.bld{transform-box:fill-box;transform-origin:50% 100%;animation:rise .8s cubic-bezier(.2,.9,.25,1.05) both}
.pin{animation:fade .5s ease 1.6s both,bob 3s ease-in-out 2.2s infinite}
@keyframes bob{50%{transform:translateY(-4px)}}
.glint{opacity:0;animation:glint 7s ease-in-out infinite}
@keyframes glint{0%,100%{opacity:0}6%{opacity:.75}14%{opacity:0}}`;
  return frame({ w: W, h: H, t, title: "Commit skyline", desc: `${d.total} contributions in the last year as an isometric skyline. Busiest month ${d.busiestMonth.label}, favourite day ${d.favDay.label}, ${d.activeDays} active days.`, body, css, defs });
}

function languagesCard(t, d) {
  const W = 412, H = 366, langs = d.languages;
  let body = `<text class="lbl" x="26" y="40">LANGUAGES</text><text class="m mut" x="${W - 26}" y="40" text-anchor="end" font-size="10.5">by code size</text>`;
  const cx = 104, cy = 196, R = 66;
  body += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${t.panel2}" stroke-width="20"/><g class="orbit"><circle cx="${cx}" cy="${cy}" r="${R + 17}" fill="none" stroke="${t.border}" stroke-dasharray="2 5"/><circle cx="${cx}" cy="${cy - R - 17}" r="3.5" fill="${t.b}"/></g>`;
  let acc = 0;
  langs.forEach((l, i) => {
    const gap = langs.length > 1 ? 0.6 : 0, len = Math.max(0.1, l.pct - gap);
    body += `<circle class="seg" style="animation-delay:${r1(0.2 + i * 0.1)}s" cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${l.color}" stroke-width="20" pathLength="100" stroke-dasharray="${r1(len * 100) / 100} ${r1((100 - len) * 100) / 100}" stroke-dashoffset="${r1(-acc * 100) / 100}" transform="rotate(-90 ${cx} ${cy})"/>`;
    acc += l.pct;
  });
  const top = langs[0];
  body += `<text class="fade" x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="24" font-weight="800">${Math.round(top.pct)}%</text><text class="fade mut" x="${cx}" y="${cy + 22}" text-anchor="middle" font-size="11">${esc(top.name)}</text>`;
  const lx = 200, lw = 186, topPct = top.pct;
  langs.forEach((l, i) => {
    const y = 88 + i * 40;
    body += `<g class="fade" style="animation-delay:${0.3 + i * 0.07}s"><circle cx="${lx + 5}" cy="${y - 4}" r="5" fill="${l.color}"/><text x="${lx + 17}" y="${y}" font-size="13" font-weight="600">${esc(l.name)}</text><text class="m mut" x="${lx + lw}" y="${y}" text-anchor="end" font-size="11">${l.pct.toFixed(1)}%</text>
<rect x="${lx}" y="${y + 9}" width="${lw}" height="4" rx="2" fill="${t.panel2}"/><rect class="grow" style="animation-delay:${0.4 + i * 0.07}s" x="${lx}" y="${y + 9}" width="${r1(Math.max(3, (l.pct / topPct) * lw))}" height="4" rx="2" fill="${l.color}"/></g>`;
  });
  body += `<text class="mut" x="26" y="${H - 24}" font-size="11">Across ${d.repoCount} repositories · updated ${d.updated}</text>`;
  const css = `.orbit{transform-box:view-box;transform-origin:${cx}px ${cy}px;animation:spin 18s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.seg{animation:draw 1s cubic-bezier(.3,.7,.2,1) both}@keyframes draw{from{stroke-dasharray:0 100}}
.grow{transform-box:fill-box;transform-origin:0 50%;animation:grow .9s cubic-bezier(.2,.8,.2,1) both}@keyframes grow{from{transform:scaleX(0)}}`;
  return frame({ w: W, h: H, t, title: "Most used languages", desc: langs.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(", "), body, css });
}

function stackCard(t) {
  const W = 412, H = 366, items = CONFIG.stack.map(stackEntry), cols = 4, tw = 85, th = 66, gap = 8;
  let body = `<text class="lbl" x="26" y="40">TECH STACK</text><text class="m mut" x="${W - 26}" y="40" text-anchor="end" font-size="10.5">${items.length} tools</text>`;
  const shown = items.slice(0, 16), lastRow = Math.floor((shown.length - 1) / cols), inLast = shown.length - lastRow * cols;
  shown.forEach(({ slug, label }, i) => {
    const row = Math.floor(i / cols), off = row === lastRow ? ((cols - inLast) * (tw + gap)) / 2 : 0;
    const x = 26 + off + (i % cols) * (tw + gap), y = 60 + row * (th + gap);
    const fs = textWidth(label, 11) > tw - 10 ? 9.5 : 11;
    body += `<g class="tile" style="animation-delay:${r1(0.1 + i * 0.045)}s"><g class="float" style="animation-delay:${r1(i * 0.22)}s"><rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="11" fill="${t.panel2}" stroke="${t.border}"/>${icon(slug, x + tw / 2 - 11, y + 11, 22, t)}<text x="${x + tw / 2}" y="${y + 53}" text-anchor="middle" font-size="${fs}" class="mut" font-weight="500">${esc(label)}</text></g></g>`;
  });
  const css = `.tile{transform-box:fill-box;transform-origin:center;animation:pop .5s cubic-bezier(.2,.9,.3,1.2) both}
.float{animation:float 4.5s ease-in-out infinite}@keyframes float{50%{transform:translateY(-3px)}}`;
  return frame({ w: W, h: H, t, title: "Tech stack", desc: items.map((i) => i.label).join(", "), body, css });
}

const shine = (W, H, delay) => ({
  body: `<rect class="shine" style="animation-delay:${delay}s" x="${-W * 0.5}" y="0" width="${W * 0.35}" height="${H}" fill="url(#shine)" transform="skewX(-20)"/>`,
  defs: `<linearGradient id="shine" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".09"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
  css: `.shine{animation:shine 8s ease-in-out infinite}@keyframes shine{0%,72%{transform:skewX(-20deg) translateX(0)}100%{transform:skewX(-20deg) translateX(${Math.round(W * 1.9)}px)}}`,
});
let SHINE_I = 0;
function projectCard(t, p, repo) {
  const W = p.wide ? 840 : 412, H = 184;
  const initials = p.title.split(/\s+/).map((s) => s[0]).join("").slice(0, 2).toUpperCase();
  let body = `<rect x="22" y="22" width="38" height="38" rx="10" fill="url(#ga)"/><text x="41" y="47" text-anchor="middle" font-size="14" font-weight="800" fill="${t.panel}">${esc(initials)}</text>`;
  body += `<text x="72" y="38" font-size="16" font-weight="700">${esc(p.title)}</text><text class="m mut" x="72" y="56" font-size="10.5">${esc(p.subtitle || `${CONFIG.login}/${p.repo}`)}</text>`;
  if (p.live) body += `<g><rect x="${W - 76}" y="25" width="54" height="22" rx="11" fill="${mix(t.panel, t.ok, 0.12)}" stroke="${mix(t.panel, t.ok, 0.4)}"/><circle cx="${W - 64}" cy="36" r="3.2" fill="${t.ok}"/><circle class="ping" cx="${W - 64}" cy="36" r="3.2" fill="none" stroke="${t.ok}" stroke-width="1.6"/><text x="${W - 56}" y="40" font-size="11" font-weight="600" fill="${t.ok}">Live</text></g>`;
  else if (p.badge) { const bw = textWidth(p.badge, 11) + 22; body += `<rect x="${r1(W - 22 - bw)}" y="25" width="${r1(bw)}" height="22" rx="11" fill="${mix(t.panel, t.b, 0.14)}" stroke="${mix(t.panel, t.b, 0.45)}"/><text x="${r1(W - 22 - bw / 2)}" y="40" text-anchor="middle" font-size="11" font-weight="600" fill="${t.b}">${esc(p.badge)}</text>`; }
  wrap(p.blurb, 12.5, W - 46, 3).forEach((ln, i) => (body += `<text class="mut" x="23" y="${88 + i * 19}" font-size="12.5">${esc(ln)}</text>`));
  let x = 22;
  (p.tags || []).forEach((tag) => {
    const w = textWidth(tag, 10.5, true) + 16;
    if (x + w > W - 120) return;
    body += `<rect x="${r1(x)}" y="${H - 40}" width="${r1(w)}" height="20" rx="6" fill="${t.panel2}" stroke="${t.border}"/><text class="m mut" x="${r1(x + 8)}" y="${H - 26.5}" font-size="10.5">${esc(tag)}</text>`;
    x += w + 6;
  });
  if (repo) {
    let rx = W - 22; const parts = [];
    if (repo.lang) parts.push(`<circle cx="0" cy="-3.5" r="4.5" fill="${repo.lang.color || t.muted}"/><text x="9" y="0" font-size="11" class="mut">${esc(repo.lang.name)}</text>`);
    const langW = repo.lang ? textWidth(repo.lang.name, 11) + 9 : 0;
    const starTxt = `★ ${repo.stars}`, starW = textWidth(starTxt, 11) + 4;
    body += `<text x="${rx}" y="${H - 26}" text-anchor="end" font-size="11" class="mut">${starTxt}</text>`;
    if (repo.lang) body += `<g transform="translate(${r1(rx - starW - 12 - langW)} ${H - 26})">${parts[0]}</g>`;
  }
  const css = `.ping{transform-box:fill-box;transform-origin:center;animation:ping 1.8s cubic-bezier(0,0,.2,1) infinite}@keyframes ping{0%{transform:scale(1);opacity:.9}80%,100%{transform:scale(2.8);opacity:0}}`;
  const sh = shine(W, H, (SHINE_I++ % 4) * 1.1);
  return frame({ w: W, h: H, t, title: p.title, desc: p.blurb, body: body + sh.body, css: css + sh.css, defs: sh.defs });
}

const SOCIAL_GLYPHS = {
  web: (c) => `<circle cx="12" cy="12" r="9" fill="none" stroke="${c}" stroke-width="1.8"/><path d="M3 12h18M12 3c2.6 2.8 3.8 5.8 3.8 9s-1.2 6.2-3.8 9c-2.6-2.8-3.8-5.8-3.8-9S9.4 5.8 12 3z" fill="none" stroke="${c}" stroke-width="1.8"/>`,
  linkedin: (c) => `<rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="${c}" stroke-width="1.8"/><path d="M8 10.5V16M8 7.6v.1M11.5 16v-5.5M11.5 13c0-1.6 1-2.6 2.3-2.6s2.2.9 2.2 2.6V16" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>`,
  mail: (c) => `<rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="${c}" stroke-width="1.8"/><path d="M4 7l8 6 8-6" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/>`,
  calendar: (c) => `<rect x="3.5" y="5" width="17" height="15" rx="3" fill="none" stroke="${c}" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="15" r="1.6" fill="${c}"/>`,
};
function socialCard(t, s) {
  const W = 200, H = 46;
  const body = `<rect width="${W}" height="${H}" fill="url(#sg)"/><g transform="translate(16 12) scale(.92)">${(SOCIAL_GLYPHS[s.kind] || SOCIAL_GLYPHS.web)(t.a)}</g>
<text x="48" y="28" font-size="13.5" font-weight="600">${esc(s.label)}</text><path d="M${W - 30} ${H / 2 + 4}l7-7M${W - 29} ${H / 2 - 3}h6v6" fill="none" stroke="${t.muted}" stroke-width="1.6" stroke-linecap="round"/>`;
  const defs = `<linearGradient id="sg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${mix(t.panel, t.a, 0.08)}"/><stop offset="1" stop-color="${t.panel}"/></linearGradient>`;
  const sh = shine(W, H, 4.5 + (SHINE_I++ % 4) * 0.4);
  return frame({ w: W, h: H, t, title: s.label, desc: `${s.label}: ${s.url.replace(/^mailto:/, "")}`, body: body + sh.body, defs: defs + sh.defs, css: sh.css });
}

/* ───────────────────────── data ───────────────────────── */

async function gql(query, variables) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set (or run with --demo).");
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-cards" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(json.errors || json.message)}`);
  return json.data;
}

async function fetchData(login) {
  const { user } = await gql(`query($login:String!){user(login:$login){createdAt
    contributionsCollection{totalCommitContributions totalPullRequestContributions restrictedContributionsCount
      contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel weekday}}}}
    repositories(first:100,ownerAffiliations:OWNER,isFork:false,orderBy:{field:PUSHED_AT,direction:DESC}){totalCount
      nodes{name stargazerCount primaryLanguage{name color} languages(first:12,orderBy:{field:SIZE,direction:DESC}){edges{size node{name color}}}}}}}`, { login });

  const startYear = new Date(user.createdAt).getUTCFullYear(), nowYear = new Date().getUTCFullYear();
  const yearFields = [];
  for (let y = startYear; y <= nowYear; y++) yearFields.push(`y${y}:contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){contributionCalendar{totalContributions}}`);
  const years = (await gql(`query($login:String!){user(login:$login){${yearFields.join(" ")}}}`, { login })).user;
  const allTime = Object.values(years).reduce((s, y) => s + y.contributionCalendar.totalContributions, 0);

  const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  const cc = user.contributionsCollection;
  const weeks = cc.contributionCalendar.weeks.map((w) => w.contributionDays.map((x) => ({ date: x.date, count: x.contributionCount, level: LEVEL[x.contributionLevel] ?? 0, dd: x.weekday })));
  const repos = user.repositories.nodes.map((r) => ({ name: r.name, stars: r.stargazerCount, lang: r.primaryLanguage, languages: r.languages.edges.map((e) => ({ name: e.node.name, color: e.node.color, size: e.size })) }));
  return {
    weeks, repos, repoCount: user.repositories.totalCount, since: startYear, allTime,
    total: cc.contributionCalendar.totalContributions, commits: cc.totalCommitContributions + cc.restrictedContributionsCount, prs: cc.totalPullRequestContributions,
  };
}

function demoData() {
  let s = 20221; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const end = new Date(Date.UTC(2026, 11, 17)), start = new Date(end); start.setUTCDate(start.getUTCDate() - 364 - end.getUTCDay());
  const days = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay(), m = d.getUTCMonth(), burst = [2, 3, 7, 8, 10].includes(m) ? 1.8 : 1;
    const base = wd === 0 || wd === 6 ? 0.35 : 1;
    const active = rnd() < 0.72 * base + 0.1;
    days.push({ date: d.toISOString().slice(0, 10), count: active ? Math.round(rnd() ** 2 * 14 * burst * base + 1) : 0, dd: wd });
  }
  const weeks = []; days.forEach((x, i) => { (weeks[Math.floor(i / 7)] ||= []).push(x); });
  const counts = days.map((x) => x.count).filter(Boolean).sort((a, b) => a - b), q = (f) => counts[Math.floor(f * (counts.length - 1))];
  days.forEach((x) => (x.level = !x.count ? 0 : x.count <= q(0.25) ? 1 : x.count <= q(0.5) ? 2 : x.count <= q(0.75) ? 3 : 4));
  const total = days.reduce((a, x) => a + x.count, 0);
  const L = (name, color, size) => ({ name, color, size });
  const repos = [
    { name: "scrape-smart-ai-chatbot-frontend", stars: 3, lang: { name: "TypeScript", color: "#3178c6" }, languages: [L("TypeScript", "#3178c6", 182000), L("CSS", "#563d7c", 9000)] },
    { name: "mehfil-cafe-pos-AD", stars: 2, lang: { name: "TypeScript", color: "#3178c6" }, languages: [L("TypeScript", "#3178c6", 240000), L("PLpgSQL", "#336790", 21000), L("CSS", "#563d7c", 6000)] },
    { name: "lumina-metrics-AD", stars: 1, lang: { name: "TypeScript", color: "#3178c6" }, languages: [L("TypeScript", "#3178c6", 120000), L("JavaScript", "#f1e05a", 4000)] },
    { name: "handy-gesture-py", stars: 2, lang: { name: "Python", color: "#3572A5" }, languages: [L("Python", "#3572A5", 38000)] },
    { name: "scrape-smart-backend", stars: 1, lang: { name: "Python", color: "#3572A5" }, languages: [L("Python", "#3572A5", 26000)] },
    { name: "sky-cast", stars: 0, lang: { name: "TypeScript", color: "#3178c6" }, languages: [L("TypeScript", "#3178c6", 31000), L("CSS", "#563d7c", 3000)] },
    { name: "ayushi.dev", stars: 1, lang: { name: "TypeScript", color: "#3178c6" }, languages: [L("TypeScript", "#3178c6", 96000), L("JavaScript", "#f1e05a", 18000), L("HTML", "#e34c26", 7000)] },
  ];
  return { weeks, repos, repoCount: 9, since: 2021, allTime: total * 3 + 412, total, commits: Math.round(total * 0.82), prs: 64 };
}

function derive(raw) {
  const days = [];
  raw.weeks.forEach((wk, w) => wk.forEach((x) => days.push({ ...x, w })));
  const weeks = raw.weeks.map((wk) => ({ start: wk[0].date, total: wk.reduce((a, x) => a + x.count, 0) }));
  // streaks (today may still be empty; that doesn't break the current streak)
  let longest = 0, run = 0;
  for (const x of days) { run = x.count ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0, i = days.length - 1;
  if (days[i] && !days[i].count) i--;
  for (; i >= 0 && days[i].count; i--) current++;
  const bestDay = days.reduce((a, x) => (x.count >= a.count ? x : a), days[0]);
  const byMonth = {};
  days.forEach((x) => (byMonth[x.date.slice(0, 7)] = (byMonth[x.date.slice(0, 7)] || 0) + x.count));
  const [bm, bmc] = Object.entries(byMonth).sort((a, b) => b[1] - a[1])[0];
  const byWd = Array(7).fill(0); days.forEach((x) => (byWd[x.dd] += x.count));
  const fav = byWd.indexOf(Math.max(...byWd));
  // languages by size across owned repos
  const exclude = new Set(CONFIG.languages?.exclude || []), sizes = {};
  raw.repos.forEach((r) => r.languages.forEach((l) => { if (!exclude.has(l.name)) (sizes[l.name] ||= { name: l.name, color: l.color, size: 0 }).size += l.size; }));
  const all = Object.values(sizes).sort((a, b) => b.size - a.size), sum = all.reduce((a, l) => a + l.size, 0) || 1, maxN = CONFIG.languages?.max || 6;
  let languages = all.slice(0, maxN).map((l) => ({ ...l, color: l.color || "#8b8b96", pct: (l.size / sum) * 100 }));
  const other = all.slice(maxN).reduce((a, l) => a + l.size, 0);
  if (other) { languages = languages.slice(0, maxN - 1); languages.push({ name: "Other", color: "#8b8b96", pct: 100 - languages.reduce((a, l) => a + l.pct, 0) }); }
  if (!languages.length) languages = [{ name: "—", color: "#8b8b96", pct: 100 }];
  return {
    ...raw, days, weeks, longestStreak: longest, currentStreak: current, bestDay,
    busiestMonth: { label: `${MONTHS[+bm.slice(5) - 1]} ${bm.slice(0, 4)}`, count: bmc },
    favDay: { label: WEEKDAYS[fav], count: byWd[fav] },
    activeDays: days.filter((x) => x.count).length, languages,
    updated: new Date().toISOString().slice(0, 10),
  };
}

/* ───────────────────────── main ───────────────────────── */

const login = process.env.PROFILE_LOGIN || CONFIG.login;
const raw = DEMO ? demoData() : await fetchData(login);
const data = derive(raw);
const theme = THEMES[CONFIG.theme] || THEMES.ember;
if (theme.editor) EDITOR = theme.editor;
mkdirSync(OUT, { recursive: true });
let n = 0;
const save = (name, svg) => { writeFileSync(join(OUT, name), svg); n++; };
for (const mode of ["dark", "light"]) {
  const t = theme[mode];
  save(`hero-${mode}.svg`, heroCard(t, data));
  save(`stats-${mode}.svg`, statsCard(t, data));
  save(`skyline-${mode}.svg`, skylineCard(t, data));
  save(`languages-${mode}.svg`, languagesCard(t, data));
  save(`stack-${mode}.svg`, stackCard(t));
  CONFIG.projects.forEach((p, i) => {
    const r = data.repos.find((x) => x.name.toLowerCase() === p.repo.toLowerCase());
    save(`project-${i + 1}-${mode}.svg`, projectCard(t, p, r && { stars: r.stars, lang: r.lang }));
  });
  (CONFIG.work || []).forEach((p, i) => save(`work-${i + 1}-${mode}.svg`, projectCard(t, p, null)));
  CONFIG.socials.forEach((s) => save(`social-${s.kind}-${mode}.svg`, socialCard(t, s)));
}
// Cache-bust: stamp README image links with a hash of the cards, so GitHub shows new versions right away.
const hash = createHash("sha1").update(readdirSync(OUT).sort().map((f) => readFileSync(join(OUT, f), "utf8")).join("")).digest("hex").slice(0, 8);
const readmePath = join(ROOT, "README.md");
const readme = readFileSync(readmePath, "utf8"), stamped = readme.replace(/(cards\/[\w-]+\.svg)(\?v=\w+)?/g, `$1?v=${hash}`);
if (stamped !== readme) writeFileSync(readmePath, stamped);
console.log(`${DEMO ? "[demo] " : ""}Wrote ${n} cards to cards/ · ${data.total} contributions, ${data.languages.length} languages`);
