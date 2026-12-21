import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { SETTINGS_VERSION, DEFAULT_METAPROMPT, DEFAULT_DIMENSIONS, DEFAULT_CRITERIA, DEFAULT_THRESHOLDS, DEFAULT_PRICES, DEFAULT_XS_TIER, DEFAULT_BUNDLE } from "./defaults.js";

const SIZES = ["XS", "S", "M", "L"];
const SIZE_NAMES = { XS: "Extra small", S: "Small", M: "Medium", L: "Large" };

const firebaseConfig = {
  apiKey: "AIzaSyDmF_s1GLJipHQSmjKus7OpoFDHmz0ZeEI",
  authDomain: "new-price-model.firebaseapp.com",
  projectId: "new-price-model",
  storageBucket: "new-price-model.firebasestorage.app",
  messagingSenderId: "515127620412",
  appId: "1:515127620412:web:9e5da9def0c5f276976439",
  measurementId: "G-946M96J1T2",
};

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = getFirestore(fb);

const main = document.getElementById("main");
const nav = document.getElementById("nav");
const LVL = { LOW: 0, MID: 1, HIGH: 2 };
const LVL_DA = { LOW: "Lav", MID: "Mellem", HIGH: "Høj" };
const normLevel = (l) => {
  const k = String(l || "").trim().toUpperCase();
  return { S: "LOW", M: "MID", L: "HIGH", LAV: "LOW", MELLEM: "MID", "HØJ": "HIGH" }[k] || (k in LVL ? k : "LOW");
};

let user = null;
let settings = null;
let cache = { project: null, sections: [], section: null };

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => new Intl.NumberFormat("da-DK", { style: "currency", currency: "DKK", maximumFractionDigits: 0 }).format(n || 0);
const fmtDate = (ts) => (ts?.toDate ? ts.toDate().toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" }) : "–");
const $ = (sel) => main.querySelector(sel);
const val = (sel) => $(sel)?.value ?? "";
const num = (v) => Number(String(v).replace(/\./g, "").replace(",", ".")) || 0;

function toast(msg, kind = "ok") {
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function go(hash) { location.hash = hash; }

// Enkel dialog i appens eget design (i stedet for browserens prompt)
function openModal({ title, text = "", fields = [], ok = "OK" }) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <h2>${esc(title)}</h2>${text ? `<p class="muted">${esc(text)}</p>` : ""}
      ${fields.map((f) => `<label>${esc(f.label)}<input data-id="${f.id}" placeholder="${esc(f.placeholder || "")}" value="${esc(f.value || "")}"></label>`).join("")}
      <div class="row modal-actions"><button class="ghost" data-x>Annullér</button><button data-ok>${esc(ok)}</button></div></div>`;
    document.body.appendChild(wrap);
    const close = (v) => { wrap.remove(); resolve(v); };
    const submit = () => {
      const v = Object.fromEntries([...wrap.querySelectorAll("input")].map((i) => [i.dataset.id, i.value.trim()]));
      if (fields[0] && !v[fields[0].id]) { wrap.querySelector("input").focus(); return; }
      close(v);
    };
    wrap.querySelector("[data-x]").onclick = () => close(null);
    wrap.querySelector("[data-ok]").onclick = submit;
    wrap.onclick = (e) => { if (e.target === wrap) close(null); };
    wrap.onkeydown = (e) => { if (e.key === "Escape") close(null); if (e.key === "Enter") submit(); };
    setTimeout(() => wrap.querySelector("input, [data-ok]")?.focus(), 30);
  });
}

// ---------- settings ----------
async function loadSettings() {
  const snap = await getDoc(doc(db, "settings", "global"));
  const d = snap.exists() ? snap.data() : {};
  const current = (d.version || 1) >= SETTINGS_VERSION; // ældre opsætning (point-model) erstattes af dimensionsmodellen
  settings = {
    version: SETTINGS_VERSION,
    metaprompt: d.metaprompt ?? DEFAULT_METAPROMPT,
    dimensions: current && d.dimensions?.length ? d.dimensions : structuredClone(DEFAULT_DIMENSIONS),
    criteria: current && d.criteria?.length ? d.criteria : structuredClone(DEFAULT_CRITERIA),
    thresholds: current && d.thresholds?.tiers?.length ? d.thresholds : structuredClone(DEFAULT_THRESHOLDS),
    defaultPrices: { ...DEFAULT_PRICES, ...(d.defaultPrices || {}) },
  };
  // omdøb "Nyhed" i ældre opsætninger
  const nov = settings.dimensions.find((d) => d.id === "NOVEL" && d.name === "Nyhed");
  if (nov) Object.assign(nov, DEFAULT_DIMENSIONS.find((d) => d.id === "NOVEL"));
  // tilføj XS og konfigurationspakke til ældre opsætninger
  const th = settings.thresholds;
  if (!th.tiers.some((x) => x.size === "XS")) th.tiers.unshift(structuredClone(DEFAULT_XS_TIER));
  if (!th.bundle) th.bundle = { ...DEFAULT_BUNDLE };
}

async function saveSettings() {
  await setDoc(doc(db, "settings", "global"), { ...settings, updatedAt: serverTimestamp() });
}

// ---------- sizing ----------
function calcStory(story) {
  const crit = Object.fromEntries(settings.criteria.filter((c) => c.active !== false).map((c) => [c.id, c]));
  const dims = settings.dimensions.map((d) => ({ ...d, level: "LOW", evidence: [] }));
  const byId = Object.fromEntries(dims.map((d) => [d.id, d]));
  const info = [];
  for (const m of story.criteria || []) {
    const c = crit[m.id];
    if (!c) continue;
    const row = { ...m, level: normLevel(m.level), c };
    const d = byId[c.dimension];
    if (!d) { info.push(row); continue; }
    d.evidence.push(row);
    if (LVL[row.level] > LVL[d.level]) d.level = row.level;
  }
  const high = dims.filter((d) => d.level === "HIGH").length;
  const mid = dims.filter((d) => d.level === "MID").length;
  let { size, rule, split } = evalTiers(settings.thresholds, high, mid, story.bcFit);
  const items = Array.isArray(story.bundleItems) ? story.bundleItems.length : 0;
  if (story.bundle && high === 0) {
    const b = settings.thresholds.bundle || DEFAULT_BUNDLE;
    const bs = items <= b.xsMax ? "XS" : items <= b.sMax ? "S" : "M";
    size = bs; split = false;
    rule = `Konfigurationspakke med ${items} standardfunktioner giver ${bs} (1–${b.xsMax} giver XS, ${b.xsMax + 1}–${b.sMax} giver S, flere giver M)`;
  }
  const unclear = info.some((r) => r.c.id === "C29" && r.level !== "LOW") || info.some((r) => r.level === "HIGH");
  return { dims, info, high, mid, size, rule, effective: story.sizeOverride || size, overridden: !!story.sizeOverride, split, unclear };
}

const SIZE_ORDER = ["L", "M", "XS", "S"];
const inRange = (v, c) => v >= (Number(c.min) || 0) && (c.max === null || c.max === "" || c.max === undefined || v <= Number(c.max));
function condMatch(r, high, mid) {
  const parts = [];
  if (r.high?.on) parts.push(inRange(high, r.high));
  if (r.mid?.on) parts.push(inRange(mid, r.mid));
  if (!parts.length) return false;
  return r.op === "OR" ? parts.some(Boolean) : parts.every(Boolean);
}
function rangeText(c, what) {
  const max = c.max === null || c.max === "" || c.max === undefined ? null : Number(c.max);
  const min = Number(c.min) || 0;
  if (max === null) return `${min}+ ${what}`;
  if (min === max) return `${min} ${what}`;
  return min === 0 ? `højst ${max} ${what}` : `${min}–${max} ${what}`;
}
function condText(r) {
  const p = [];
  if (r.high?.on) p.push(rangeText(r.high, "Høj"));
  if (r.mid?.on) p.push(rangeText(r.mid, "Mellem"));
  return p.join(r.op === "OR" ? " eller " : " og ") || "(ingen betingelse)";
}
function evalTiers(t, high, mid, fit) {
  const tiers = Object.fromEntries((t.tiers || []).map((x) => [x.size, x]));
  const std = ["Standard", "Konfiguration"].includes(fit);
  let size = null, rule;
  for (const k of SIZE_ORDER) if (tiers[k] && (!tiers[k].stdOnly || std) && condMatch(tiers[k], high, mid)) { size = k; rule = `${high} Høj og ${mid} Mellem${tiers[k].stdOnly ? " · ren standard/konfiguration" : ""} giver ${k} (${condText(tiers[k])})`; break; }
  if (!size) { size = t.fallback || "L"; rule = `${high} Høj og ${mid} Mellem giver ${size} (ingen regel matcher – standardvalg)`; }
  const split = !!t.split && condMatch(t.split, high, mid);
  return { size, rule, split };
}

const priceFrom = (prices, k) => Number(prices?.[k] ?? settings?.defaultPrices?.[k] ?? 0) || 0;
function sectionTotals(section, prices) {
  const res = { XS: 0, S: 0, M: 0, L: 0, count: 0, price: 0 };
  for (const s of section.result?.stories || []) {
    const k = calcStory(s).effective;
    res[k] = (res[k] || 0) + 1; res.count++; res.price += priceFrom(prices, k);
  }
  return res;
}

// ---------- prompt ----------
function buildSystemPrompt(project) {
  const crit = settings.criteria.filter((c) => c.active !== false);
  const dimTable = settings.dimensions.map((d) => `${d.id} – ${d.name} | Lav: ${d.LOW} | Mellem: ${d.MID} | Høj: ${d.HIGH}`).join("\n");
  const groups = [...settings.dimensions.map((d) => [d.id, d.name]), ["INFO", "Information (påvirker ikke størrelsen)"]];
  const critTable = groups.map(([id, name]) => {
    const rows = crit.filter((c) => c.dimension === id);
    return rows.length ? `[${id} – ${name}]\n` + rows.map((c) => `${c.id} ${c.name} | LOW: ${c.LOW} | MID: ${c.MID} | HIGH: ${c.HIGH}`).join("\n") : "";
  }).filter(Boolean).join("\n\n");
  const meta = [
    `Projekt: ${project.name || ""}`,
    project.customer && `Kunde: ${project.customer}`,
    project.industry && `Branche: ${project.industry}`,
    project.bcVersion && `BC-version/miljø: ${project.bcVersion}`,
    project.modules && `Moduler/apps i brug: ${project.modules}`,
    project.description && `Beskrivelse: ${project.description}`,
  ].filter(Boolean).join("\n");

  return `${settings.metaprompt}

${project.projectPrompt ? `PROJEKTSPECIFIKT OPDRAG:\n${project.projectPrompt}\n` : ""}
PROJEKTETS METADATA:
${meta}

PRINCIPPER FOR STØRRELSE (fast):
- Størrelse afspejler kun observerbart scope: hvad der skal bygges og verificeres. Aldrig timer, dage, velocity, AI-forbrug, hvem der laver det, eller senioritet.
- Kunde og leveranceteam skal kunne nå samme vurdering ud fra story-teksten alene. Hver begrundelse skal pege på noget konkret i teksten eller i BC.
- Størrelsen beregnes af systemet ud fra 7 dimensioner – du skal IKKE selv angive S/M/L.

LEVERANCEPLAN PR. STORY (fast – påvirker IKKE størrelsen):
- List i "tasks" de konkrete opgaver, der skal laves for at levere storyen (typisk 3–8): opsætning, AL-udvikling, data, test, dokumentation, afklaring. Skriv dem så konkret, at de kan udføres – nævn BC-sider/objekter.
- "who" for hver opgave:
  - "Agent" – kan udføres af en AI-agent alene med lav risiko (fx generere AL-kode til table/page extensions, Configuration Package/RapidStart-data, testcodeunits, testscenarier, Word-layout-udkast, dokumentation og brugervejledning).
  - "Agent + review" – agenten laver arbejdet, et menneske reviewer og godkender (fx kode i pull request, opsætning i sandbox, datamapping, rettigheder).
  - "Menneske" – kræver menneskelig dømmekraft, adgang eller ansvar (fx workshops og beslutninger med kunden, opsætning der kræver kundens konti/legitimationsoplysninger, UAT-godkendelse, idriftsættelse i produktion, økonomiske/juridiske valg).
- "humanInLoop": hvad et menneske konkret skal godkende, beslutte eller verificere ved opgaven (tom tekst hvis intet).

KONFIGURATIONSPAKKE (fast):
- Saml alle små, selvstændige opsætningsopgaver i afsnittet (opsætning af én standardfunktion uden kode, uden afhængighed af udvikling, standard UAT) i ÉN story med "bundle": true og titlen "Konfigurationspakke: …". List hver standardfunktion i "bundleItems" som { feature, setup } – setup skal konkret beskrive, hvad der sættes op, og lav en opgave pr. funktion i "tasks".
- Opsætning der er større (fx flertrins-godkendelse, omfattende datamigrering) eller hænger sammen med udvikling, laves som egne stories med "bundle": false.
- Alle andre stories har "bundle": false og tom "bundleItems".

STANDARD SKAL VÆRE TYDELIG (fast):
- bcFit: "Standard" = virker i BC med stamdata/små valg; "Konfiguration" = standard BC, men kræver opsætning (ingen kode); "Tilpasning" = AL-udvidelse af en standardproces; "Ny udvikling" = ny funktionalitet uden standardmønster.
- Afhængigheder (C30) vurderes kun som det, storyen selv venter på. At andre stories afhænger af denne, gør den ikke større. Afhængighed af ren opsætning (fx e-mailkonto, dimensioner) er Lav.
- Ren opsætning af standardfunktioner (Standard/Konfiguration) skal normalt ligge på Lav i alle dimensioner.
- Hvis et krav både kan løses med standard OG har et gap, så lav to stories: én for standard-/konfigurationsdelen og én for gap'et. Bland dem ikke.
- Navngiv altid de standardfunktioner, der bruges (standardFeatures), og skriv gap'et konkret (bcGap). Ved Standard/Konfiguration er bcGap tom og objects en tom liste.

DE 7 DIMENSIONER (BC-kontekst):
${dimTable}

KRITERIER (konkret evidens, grupperet pr. dimension – brug kun disse id'er):
${critTable}

For hver story: vælg de kriterier, der er relevante, og angiv niveau LOW, MID eller HIGH ud fra beskrivelserne, med en kort, observerbar begrundelse. Dimensionens niveau bliver det højeste blandt dens kriterier. Vurder altid C25 (dækning i standard), C30 (afhængigheder) og C29 (kravklarhed). Hvis en story får HIGH på 3 eller flere dimensioner, så del den op i mindre stories.

SVAR UDELUKKENDE MED ÉT GYLDIGT JSON-OBJEKT (ingen markdown, ingen værktøjskald, ingen tekst udenom).
JSON-regler: "stories" er et array af objekter (aldrig en tekststreng). Brug ALDRIG dobbelte anførselstegn (") inde i tekstværdier – brug ’enkelte’ eller «guillemets» i stedet. Ingen linjeskift inde i tekstværdier.
Format:
{
  "summary": "2–4 sætninger om afsnittet og den samlede løsning",
  "stories": [
    {
      "title": "Kort titel",
      "bundle": false,
      "bundleItems": [{ "feature": "Kun ved konfigurationspakke: standardfunktionen, fx Payment Terms", "setup": "Hvad der konkret sættes op, fx 3 betalingsbetingelser: netto 8, netto 30, LM+30" }],
      "asA": "rolle",
      "iWant": "hvad",
      "soThat": "hvorfor",
      "acceptanceCriteria": ["..."],
      "bcFit": "Standard | Konfiguration | Tilpasning | Ny udvikling",
      "standardFeatures": ["Navngivne standardfunktioner i BC der bruges, fx Price List Lines, Approval Workflow, Reminder Terms"],
      "bcStandard": "Hvad standard BC dækker i denne story, og hvilken opsætning der skal laves",
      "bcGap": "Hvad standard IKKE dækker og derfor skal udvikles – tom tekst hvis intet",
      "objects": ["Kun objekter der skal udvikles/udvides, fx Table ext. 18 Customer – tom liste ved Standard/Konfiguration"],
      "criteria": [{ "id": "C25", "level": "LOW", "note": "kort, observerbar begrundelse" }],
      "reason": "Samlet begrundelse for omfanget",
      "assumptions": ["..."],
      "tasks": [{ "task": "Konkret opgave", "type": "Opsætning | Udvikling | Data | Test | Dokumentation | Afklaring", "who": "Agent | Agent + review | Menneske", "humanInLoop": "Hvad et menneske godkender/beslutter – tom hvis intet" }]
    }
  ],
  "openQuestions": ["Spørgsmål til kunden"]
}`;
}

let jsonrepairFn = null;
async function parseJson(txt) {
  let t = txt.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = t.indexOf("{");
  if (a < 0) throw new Error("Svaret indeholdt ikke JSON");
  t = t.slice(a);
  const b = t.lastIndexOf("}");
  try { return { data: JSON.parse(t.slice(0, b + 1)), repaired: false }; }
  catch (first) {
    if (!jsonrepairFn) jsonrepairFn = (await import("https://esm.sh/jsonrepair@3.8.0")).jsonrepair;
    try { return { data: JSON.parse(jsonrepairFn(t)), repaired: true }; }
    catch { throw new Error(`Ugyldigt JSON fra AI'en (${first.message})`); }
  }
}

async function runAnalysis(system, userText, { onStart, onProgress } = {}) {
  const token = await user.getIdToken();
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ system, user: userText }),
  });
  if (!res.ok || !res.body) throw new Error(`Analyse fejlede (${res.status}): ${await res.text()}`);
  const model = res.headers.get("x-llm-model") || "";
  onStart?.(model);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let out = "", thinking = 0;
  for (;;) {
    let r;
    try { r = await reader.read(); }
    catch (e) { const err = new Error(`Forbindelsen blev afbrudt efter ${out.length.toLocaleString("da-DK")} tegn (${e.message}). Prøv igen – er afsnittet meget langt, så del det op.`); err.raw = out; throw err; }
    const { done, value } = r;
    if (done) break;
    const chunk = dec.decode(value, { stream: true });
    thinking += (chunk.match(/\u0002/g) || []).length;
    out += chunk.replace(/[\u0002\u0003]/g, "");
    onProgress?.(out, thinking);
  }
  let truncated = false;
  if (out.includes("\n[[TRUNCATED]]")) { truncated = true; out = out.replace("\n[[TRUNCATED]]", ""); }
  const errIdx = out.indexOf("\n[[ERROR]]");
  if (errIdx >= 0) { const e = new Error(out.slice(errIdx + 10)); e.raw = out; throw e; }
  return { raw: out, model, truncated };
}

// Live-status: læser den streamede JSON og viser, hvad AI'en arbejder på
const FIELD_DA = {
  summary: "Skriver opsummering af afsnittet",
  title: "Navngiver story", asA: "Formulerer user story", iWant: "Formulerer user story", soThat: "Formulerer user story",
  acceptanceCriteria: "Skriver acceptkriterier", bundle: "Samler små opsætninger i konfigurationspakke", bundleItems: "Samler små opsætninger i konfigurationspakke", feature: "Samler små opsætninger i konfigurationspakke", setup: "Beskriver hvad der sættes op", bcFit: "Vurderer fit/gap mod standard BC", bcStandard: "Beskriver hvad standard BC dækker", standardFeatures: "Navngiver standardfunktioner i BC", bcGap: "Beskriver gap – hvad der skal udvikles",
  objects: "Finder berørte BC-objekter", criteria: "Vurderer BC-kriterier", id: "Vurderer BC-kriterier", level: "Vurderer BC-kriterier", note: "Begrunder kriterie",
  reason: "Begrunder omfanget", assumptions: "Noterer antagelser",
  tasks: "Planlægger konkrete opgaver", task: "Planlægger konkrete opgaver", type: "Planlægger konkrete opgaver", who: "Fordeler opgaver mellem agent og menneske", humanInLoop: "Markerer hvor mennesket skal ind", openQuestions: "Samler åbne spørgsmål til kunden",
};
function readStream(out) {
  const unq = (x) => { try { return JSON.parse(`"${x}"`); } catch { return x; } };
  const storiesAt = out.search(/"stories"\s*:/);
  const titles = [...out.matchAll(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => unq(m[1]));
  const keys = [...out.matchAll(/"(\w+)"\s*:/g)];
  const last = keys.at(-1)?.[1];
  const sumM = out.match(/"summary"\s*:\s*"((?:[^"\\]|\\.)*)("?)/);
  const lastStoryStart = Math.max(0, out.lastIndexOf('"title"'));
  const critInCurrent = (out.slice(lastStoryStart).match(/"level"\s*:\s*"(LOW|MID|HIGH)"/g) || []).length;
  return {
    summary: sumM ? unq(sumM[1]) : "", summaryDone: !!sumM?.[2],
    inStories: storiesAt >= 0, titles, last, activity: FIELD_DA[last] || "Arbejder…",
    critInCurrent, questions: /"openQuestions"\s*:/.test(out), chars: out.length,
  };
}
function renderProgress(el, st) {
  const sec = Math.round((Date.now() - st.t0) / 1000);
  const step = (state, label, sub = "") => `<li class="ps ${state}"><span class="pi">${state === "done" ? "" : state === "run" ? '<span class="spin"></span>' : state === "err" ? "!" : "·"}</span><div><b>${label}</b>${sub ? `<div class="psub">${sub}</div>` : ""}</div></li>`;
  const r = st.read;
  const phase = st.phase; // prompt | wait | stream | post | error
  const items = [];
  items.push(step("done", "Afsnit gemt", esc(st.title)));
  items.push(step("done", "Prompt bygget", `Opdrag + projektets kontekst + ${settings.dimensions.length} dimensioner + ${settings.criteria.filter((c) => c.active !== false).length} BC-kriterier · ${st.promptChars.toLocaleString("da-DK")} tegn`));
  items.push(step(st.model ? "done" : phase === "error" ? "err" : "run", "Sendt til AI", st.model ? "Forbundet" : phase === "error" ? "AI-tjenesten afviste kaldet" : "forbinder…"));
  if (phase !== "prompt" && (st.model || phase !== "error")) {
    const reading = phase === "wait" || (phase === "stream" && !r?.summary);
    items.push(step(reading ? "run" : "done", "Læser afsnittet og BC-konteksten", reading ? (st.thinking ? `AI'en gennemgår kravene… (${st.thinking.toLocaleString("da-DK")} trin)` : "Venter på første svar…") : st.thinking ? `Gennemgik kravene i ${st.thinking.toLocaleString("da-DK")} trin` : ""));
  }
  if (r?.summary) items.push(step(r.summaryDone ? "done" : "run", "Opsummering", `<i>${esc(r.summary.slice(0, 260))}${r.summary.length > 260 ? "…" : ""}</i>`));
  if (r?.inStories) {
    const n = r.titles.length;
    const storyItems = r.titles.map((t, i) => {
      const current = i === n - 1 && phase === "stream" && !r.questions;
      return `<li class="${current ? "run" : "done"}"><span class="pi">${current ? '<span class="spin"></span>' : ""}</span><b>US${String(i + 1).padStart(2, "0")}</b> ${esc(t)}${current ? `<div class="psub">${esc(r.activity)}${r.critInCurrent ? ` · ${r.critInCurrent} kriterier vurderet` : ""}</div>` : ""}</li>`;
    }).join("");
    items.push(step(r.questions || phase !== "stream" ? "done" : "run", `Nedbryder i user stories <span class="pcount">${n}</span>`, `<ul class="pstories">${storyItems || "<li class='run'><span class='pi'><span class='spin'></span></span>Finder første story…</li>"}</ul>`));
  }
  if (r?.questions) items.push(step(phase === "stream" ? "run" : "done", "Samler åbne spørgsmål til kunden"));
  if (phase === "post" || phase === "done") {
    items.push(step(phase === "post" ? "run" : "done", "Beregner størrelser og priser", `7 dimensioner pr. story, regler for størrelse og projektets priser`));
  }
  if (phase === "error") items.push(step("err", "Fejl", esc(st.error)));
  el.innerHTML = `
    <div class="ph"><b>${phase === "error" ? "Analysen fejlede" : phase === "done" ? "Færdig" : "AI arbejder"}</b><span class="muted xs">${sec} s · ${(r?.chars || 0).toLocaleString("da-DK")} tegn modtaget</span></div>
    <ol class="psteps">${items.join("")}</ol>
    ${phase === "error" && st.raw ? `<details class="sub"><summary>Vis rå svar fra AI'en (${st.raw.length.toLocaleString("da-DK")} tegn)</summary><pre class="prompt">${esc(st.raw)}</pre></details>` : ""}`;
}

// ---------- PDF ----------
let pdfjs = null;
async function readPdf(file, from, to) {
  if (!pdfjs) {
    pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.worker.min.mjs";
  }
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const start = Math.max(1, from || 1), end = Math.min(pdf.numPages, to || pdf.numPages);
  const parts = [];
  for (let p = start; p <= end; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    let line = "";
    for (const it of tc.items) { line += it.str; line += it.hasEOL ? "\n" : " "; }
    parts.push(`--- Side ${p} ---\n${line.replace(/[ \t]+\n/g, "\n").trim()}`);
  }
  return { text: parts.join("\n\n"), pages: pdf.numPages, range: `${start}-${end}` };
}

// ---------- views ----------
function renderNav() {
  if (!user) { nav.innerHTML = ""; return; }
  const h = location.hash || "#/";
  nav.innerHTML = `
    <a href="#/" class="${h === "#/" || h.startsWith("#/p/") ? "on" : ""}">Projekter</a>
    <a href="#/setup" class="${h === "#/setup" ? "on" : ""}">Opsætning</a>
    <span class="who">${esc(user.email)}</span>
    <button class="ghost sm" id="logout">Log ud</button>`;
  nav.querySelector("#logout").onclick = () => signOut(auth);
}

function viewLogin() {
  main.innerHTML = `
  <div class="login card">
    <h1>BC Estimering</h1>
    <p class="muted">Log ind med den bruger, der er oprettet i Firebase.</p>
    <label>E-mail<input id="em" type="email" autocomplete="username"></label>
    <label>Adgangskode<input id="pw" type="password" autocomplete="current-password"></label>
    <div class="row"><button id="login">Log ind</button><button class="ghost" id="reset">Glemt adgangskode</button></div>
    <p class="err" id="lerr"></p>
  </div>`;
  const doLogin = async () => {
    try { await signInWithEmailAndPassword(auth, val("#em").trim(), val("#pw")); }
    catch (e) { $("#lerr").textContent = "Login fejlede: " + (e.code || e.message); }
  };
  $("#login").onclick = doLogin;
  $("#pw").onkeydown = (e) => { if (e.key === "Enter") doLogin(); };
  $("#reset").onclick = async () => {
    try { await sendPasswordResetEmail(auth, val("#em").trim()); toast("Mail til nulstilling er sendt"); }
    catch (e) { $("#lerr").textContent = e.code || e.message; }
  };
}

async function viewProjects() {
  main.innerHTML = `<p class="muted">Henter projekter…</p>`;
  const snap = await getDocs(query(collection(db, "projects"), orderBy("updatedAt", "desc")));
  const projects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  main.innerHTML = `
  <div class="head"><div><h1>Projekter</h1><p class="muted sub">Fra kravtekst til user stories, størrelse og pris.</p></div><button id="newp">+ Nyt projekt</button></div>
  ${projects.length ? `
  <div class="pgrid">${projects.map((p) => `
    <a class="pcard" href="#/p/${p.id}">
      <div class="pc-top"><b>${esc(p.name)}</b><span class="muted xs">${fmtDate(p.updatedAt)}</span></div>
      <div class="muted">${esc(p.customer) || "Ingen kunde angivet"}</div>
      <div class="pc-bottom"><span><b>${p.sectionCount ?? 0}</b> ${(p.sectionCount ?? 0) === 1 ? "afsnit" : "afsnit"}</span><span class="pc-price">${money(p.totalPrice)}</span></div>
    </a>`).join("")}
    <button class="pcard pnew" id="newp2"><span>+</span>Nyt projekt</button>
  </div>` : `<div class="empty card"><h2>Kom i gang på 3 trin</h2>
    <div class="flow three"><div><span>1</span><b>Opret et projekt</b>Kunde, priser og evt. særlige forhold</div><div><span>2</span><b>Indsæt et afsnit</b>Upload en PDF eller indsæt tekst fra analysen</div><div><span>3</span><b>Tryk Analysér</b>Få user stories, størrelse og pris – med begrundelse</div></div></div>`}`;
  const create = async () => {
    const v = await openModal({ title: "Nyt projekt", text: "Du kan altid ændre det senere.", ok: "Opret projekt",
      fields: [{ id: "name", label: "Projektnavn", placeholder: "fx Grossist A/S – BC-implementering" }, { id: "customer", label: "Kunde", placeholder: "fx Grossist A/S" }] });
    if (!v) return;
    const ref = await addDoc(collection(db, "projects"), {
      name: v.name, customer: v.customer || "", industry: "", bcVersion: "BC SaaS (nyeste)", modules: "", description: "", projectPrompt: "",
      prices: { ...settings.defaultPrices }, sectionCount: 0, totalPrice: 0,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    go(`#/p/${ref.id}`);
  };
  $("#newp").onclick = create;
  if ($("#newp2")) $("#newp2").onclick = create;
}

async function loadProject(pid) {
  const snap = await getDoc(doc(db, "projects", pid));
  if (!snap.exists()) throw new Error("Projektet findes ikke");
  cache.project = { id: pid, ...snap.data() };
  const ss = await getDocs(query(collection(db, "projects", pid, "sections"), orderBy("createdAt", "asc")));
  cache.sections = ss.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function updateProjectTotals() {
  const p = cache.project;
  const total = cache.sections.reduce((a, s) => a + sectionTotals(s, p.prices).price, 0);
  await updateDoc(doc(db, "projects", p.id), { sectionCount: cache.sections.length, totalPrice: total, updatedAt: serverTimestamp() });
  p.totalPrice = total;
}

async function viewProject(pid) {
  main.innerHTML = `<p class="muted">Henter projekt…</p>`;
  await loadProject(pid);
  const p = cache.project;
  const rows = cache.sections.map((s) => ({ s, t: sectionTotals(s, p.prices) }));
  const sum = rows.reduce((a, { t }) => ({ XS: a.XS + (t.XS || 0), S: a.S + t.S, M: a.M + t.M, L: a.L + t.L, count: a.count + t.count, price: a.price + t.price }), { XS: 0, S: 0, M: 0, L: 0, count: 0, price: 0 });

  main.innerHTML = `
  <div class="crumbs"><a href="#/">Projekter</a> <span class="sep">/</span> ${esc(p.name)}</div>
  <div class="head"><h1>${esc(p.name)}</h1>
    <div class="row"><button class="ghost" id="csv">Eksportér CSV</button><button class="ghost danger" id="delp">Slet projekt</button></div></div>

  <div class="kpis">
    <div class="kpi"><span>Afsnit</span><b>${cache.sections.length}</b></div>
    <div class="kpi"><span>User stories</span><b>${sum.count}</b></div>
    <div class="kpi"><span>XS / S / M / L</span><b>${sum.XS} / ${sum.S} / ${sum.M} / ${sum.L}</b></div>
    <div class="kpi accent"><span>Samlet pris</span><b>${money(sum.price)}</b></div>
  </div>

  <div class="grid2">
    <div class="card">
      <h2>Afsnit</h2>
      ${rows.length ? `<table class="list">
        <thead><tr><th>Afsnit</th><th class="r">Stories</th><th class="r">Standard</th><th class="r">XS/S/M/L</th><th class="r">Pris</th><th>Status</th></tr></thead>
        <tbody>${rows.map(({ s, t }) => `
          <tr data-go="#/p/${p.id}/s/${s.id}"><td><b>${esc(s.title)}</b><div class="muted xs">${s.sourceType === "pdf" ? "PDF: " + esc(s.fileName) : "Indsat tekst"}</div></td>
          <td class="r">${t.count}</td><td class="r">${(s.result?.stories || []).filter(isStd).length} af ${t.count}</td><td class="r">${t.XS || 0}/${t.S}/${t.M}/${t.L}</td><td class="r">${money(t.price)}</td>
          <td>${s.result ? `<span class="pill ok">Analyseret</span>` : `<span class="pill">Kladde</span>`}</td></tr>`).join("")}</tbody>
      </table>` : `<p class="muted">Ingen afsnit endnu.</p>`}
      <div class="row mt"><button id="news">+ Nyt afsnit</button></div>
    </div>

    <div class="card">
      <h2>Priser for projektet</h2>
      <div class="pricegrid">
        ${SIZES.map((k) => `<label class="pricecard"><span class="size big ${k}">${k}</span><span class="pc-name">${SIZE_NAMES[k]}</span><span class="pc-in"><input id="pr${k}" inputmode="numeric" value="${priceFrom(p.prices, k)}"> kr.</span></label>`).join("")}
      </div>
      <h2 class="mt">Projektets metadata</h2>
      <label>Navn<input id="pname" value="${esc(p.name)}"></label>
      <label>Kunde<input id="pcust" value="${esc(p.customer)}"></label>
      <div class="grid2 tight">
        <label>Branche<input id="pind" value="${esc(p.industry)}"></label>
        <label>BC-version / miljø<input id="pver" value="${esc(p.bcVersion)}"></label>
      </div>
      <label>Moduler / apps i brug<input id="pmod" value="${esc(p.modules)}" placeholder="fx Finans, Salg, Lager, Continia Document Capture"></label>
      <label>Beskrivelse<textarea id="pdesc" rows="3">${esc(p.description)}</textarea></label>
      <label>Projektspecifikt opdrag (lægges oven i metaprompten)<textarea id="pprompt" rows="4" placeholder="fx Kunden ønsker minimal tilpasning. Brug Continia til dokumentflow.">${esc(p.projectPrompt)}</textarea></label>
      <button id="savep">Gem projekt</button>
    </div>
  </div>`;

  main.querySelectorAll("tr[data-go]").forEach((tr) => (tr.onclick = () => go(tr.dataset.go)));
  $("#news").onclick = () => go(`#/p/${p.id}/new`);
  $("#savep").onclick = async () => {
    const data = {
      name: val("#pname"), customer: val("#pcust"), industry: val("#pind"), bcVersion: val("#pver"),
      modules: val("#pmod"), description: val("#pdesc"), projectPrompt: val("#pprompt"),
      prices: Object.fromEntries(SIZES.map((k) => [k, num(val(`#pr${k}`))])),
    };
    Object.assign(p, data);
    await updateDoc(doc(db, "projects", p.id), { ...data, updatedAt: serverTimestamp() });
    await updateProjectTotals();
    toast("Projekt gemt – priser genberegnet");
    viewProject(p.id);
  };
  $("#delp").onclick = async () => {
    if (!confirm(`Slet projektet "${p.name}" og alle dets afsnit? Det kan ikke fortrydes.`)) return;
    for (const s of cache.sections) await deleteDoc(doc(db, "projects", p.id, "sections", s.id));
    await deleteDoc(doc(db, "projects", p.id));
    go("#/");
  };
  $("#csv").onclick = () => exportCsv(p, cache.sections);
}

function exportCsv(p, sections) {
  const head = ["Afsnit", "Story", "Konfigurationspakke", "Som", "Vil jeg", "Så", "Acceptkriterier", "BC-fit", "Standardfunktioner", "Det dækker standard", "Gap (skal udvikles)", "Objekter", ...settings.dimensions.map((d) => d.name), "Høj", "Mellem", "Beregnet", "Valgt størrelse", "Pris", "Begrundelse", "Opgaver (udføres af · human in the loop)"];
  const lines = [head];
  for (const s of sections) for (const st of s.result?.stories || []) {
    const c = calcStory(st);
    lines.push([s.title, st.title, st.bundle ? bundleList(st).map((x) => `${x.feature}: ${x.setup}`).join("; ") : "", st.asA, st.iWant, st.soThat, (st.acceptanceCriteria || []).join("; "), st.bcFit, (st.standardFeatures || []).join(", "), st.bcStandard, st.bcGap,
      (st.objects || []).join(", "), ...c.dims.map((d) => LVL_DA[d.level]), c.high, c.mid, c.size, c.effective, priceFrom(p.prices, c.effective), st.reason,
      (Array.isArray(st.tasks) ? st.tasks : []).map((t, i) => `${i + 1}. ${t.task} [${whoOf(t.who).label}]${t.humanInLoop ? ` – godkendes: ${t.humanInLoop}` : ""}`).join(" | ")]);
  }
  const csv = "\ufeff" + lines.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${p.name.replace(/[^\wæøåÆØÅ -]/g, "")} - user stories.csv`;
  a.click();
}

async function viewSection(pid, sid) {
  main.innerHTML = `<p class="muted">Henter afsnit…</p>`;
  if (cache.project?.id !== pid) await loadProject(pid);
  const p = cache.project;
  let s = sid ? cache.sections.find((x) => x.id === sid) : null;
  if (sid && !s) {
    const snap = await getDoc(doc(db, "projects", pid, "sections", sid));
    if (!snap.exists()) { main.innerHTML = `<p>Afsnittet findes ikke.</p>`; return; }
    s = { id: sid, ...snap.data() };
  }
  if (!s) s = { title: "", sourceType: "paste", text: "", fileName: "" };
  cache.section = s;
  const hasResult = !!s.result;

  main.innerHTML = `
  <div class="crumbs"><a href="#/">Projekter</a> <span class="sep">/</span> <a href="#/p/${p.id}">${esc(p.name)}</a> <span class="sep">/</span> ${esc(s.title || "Nyt afsnit")}</div>
  <div class="head"><h1>${esc(s.title || "Nyt afsnit")}</h1>
    ${s.id ? `<button class="ghost danger" id="dels">Slet afsnit</button>` : ""}</div>

  <details class="card" ${hasResult ? "" : "open"} id="inputbox">
    <summary><h2>Input ${s.text ? `<span class="muted xs">(${s.text.length.toLocaleString("da-DK")} tegn)</span>` : ""}</h2></summary>
    <label>Titel på afsnit<input id="stitle" value="${esc(s.title)}" placeholder="fx 4.2 Salgspriser og rabatter"></label>
    <label class="dropzone" id="dz">
      <input type="file" id="pdf" accept="application/pdf">
      <span><b>Træk en PDF hertil</b> eller klik for at vælge · <span class="muted">eller indsæt teksten direkte herunder</span></span>
    </label>
    <div class="pdfrow">
      <span class="muted xs" id="pdfinfo">${s.sourceType === "pdf" ? `PDF: ${esc(s.fileName)} · sider ${esc(s.pages || "")}` : ""}</span>
      <span class="pdfpages">Kun sider <input id="pfrom" type="number" min="1" class="xsinput" placeholder="fra"> – <input id="pto" type="number" min="1" class="xsinput" placeholder="til"></span>
    </div>
    <label>Tekst fra analysen <span class="muted xs" id="charcount">${s.text ? `${s.text.length.toLocaleString("da-DK")} tegn` : ""}</span><textarea id="stext" rows="14" placeholder="Indsæt afsnittet her – fx et kapitel fra kravspecifikationen">${esc(s.text)}</textarea></label>
    <details class="sub"><summary>Avanceret: vis hvad der sendes til AI'en</summary><pre class="prompt">${esc(buildSystemPrompt(p))}</pre></details>
    <div class="row mt actions-main"><button id="analyze" class="big">${hasResult ? "Analysér igen" : "Analysér"}</button><button class="ghost" id="saves">Gem som kladde</button></div>
    <div id="progress" class="progress hidden"></div>
  </details>

  <div id="results">${hasResult ? renderResults(p, s) : ""}</div>`;

  let pdfFile = null;
  $("#pdf").onchange = async (e) => {
    pdfFile = e.target.files[0];
    if (!pdfFile) return;
    await loadPdfText();
  };
  const dz = $("#dz");
  ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("over"); }));
  dz.addEventListener("drop", async (e) => {
    const f = [...(e.dataTransfer?.files || [])].find((x) => x.type === "application/pdf" || /\.pdf$/i.test(x.name));
    if (!f) return toast("Træk en PDF-fil ind", "err");
    pdfFile = f; await loadPdfText();
  });
  const loadPdfText = async () => {
    $("#pdfinfo").textContent = "Læser PDF…";
    try {
      const r = await readPdf(pdfFile, num(val("#pfrom")), num(val("#pto")));
      $("#stext").value = r.text;
      s.sourceType = "pdf"; s.fileName = pdfFile.name; s.pages = r.range;
      if (!val("#stitle")) $("#stitle").value = pdfFile.name.replace(/\.pdf$/i, "");
      $("#pdfinfo").textContent = `PDF: ${pdfFile.name} · sider ${r.range} af ${r.pages} – ret gerne teksten til, før du analyserer`;
      $("#charcount").textContent = `${r.text.length.toLocaleString("da-DK")} tegn`;
      if (!r.text.replace(/--- Side \d+ ---/g, "").trim()) toast("PDF'en ser ud til at være scannet (ingen tekst). Indsæt teksten manuelt.", "err");
    } catch (err) { $("#pdfinfo").textContent = "Kunne ikke læse PDF: " + err.message; }
  };
  $("#pfrom").onchange = $("#pto").onchange = () => pdfFile && loadPdfText();
  $("#stext").oninput = () => { if (!pdfFile && s.sourceType !== "pdf") s.sourceType = "paste"; $("#charcount").textContent = `${val("#stext").length.toLocaleString("da-DK")} tegn`; };

  const saveSection = async () => {
    s.title = val("#stitle").trim() || "Uden titel";
    s.text = val("#stext");
    const data = { title: s.title, text: s.text, sourceType: s.sourceType || "paste", fileName: s.fileName || "", pages: s.pages || "", updatedAt: serverTimestamp() };
    if (s.id) await updateDoc(doc(db, "projects", pid, "sections", s.id), data);
    else {
      const ref = await addDoc(collection(db, "projects", pid, "sections"), { ...data, createdAt: serverTimestamp() });
      s.id = ref.id; cache.sections.push(s);
      history.replaceState(null, "", `#/p/${pid}/s/${s.id}`);
    }
    await updateProjectTotals();
  };

  $("#saves").onclick = async () => { await saveSection(); toast("Afsnit gemt"); };
  if ($("#dels")) $("#dels").onclick = async () => {
    if (!confirm("Slet dette afsnit og dets user stories?")) return;
    await deleteDoc(doc(db, "projects", pid, "sections", s.id));
    cache.sections = cache.sections.filter((x) => x.id !== s.id);
    await updateProjectTotals();
    go(`#/p/${pid}`);
  };

  $("#analyze").onclick = async () => {
    const text = val("#stext").trim();
    if (text.length < 40) return toast("Indsæt eller upload en tekst først", "err");
    if (s.result && !confirm("Erstat den eksisterende nedbrydning (inkl. manuelle størrelser)?")) return;
    const btn = $("#analyze"); btn.disabled = true;
    const prog = $("#progress"); prog.classList.remove("hidden"); prog.classList.add("live");
    const st = { t0: Date.now(), phase: "prompt", title: val("#stitle").trim() || "Uden titel", promptChars: 0, model: "", read: null };
    const tick = setInterval(() => renderProgress(prog, st), 1000);
    renderProgress(prog, st);
    let lastDraw = 0;
    try {
      await saveSection();
      st.title = s.title;
      const system = buildSystemPrompt(p);
      const userText = `AFSNIT: ${s.title}\n\n${text}`;
      st.promptChars = system.length + userText.length;
      renderProgress(prog, st);
      const { raw, model, truncated } = await runAnalysis(system, userText, {
        onStart: (m) => { st.model = m; st.phase = "wait"; renderProgress(prog, st); },
        onProgress: (out, thinking) => {
          st.thinking = thinking;
          if (!out) return;
          st.phase = "stream"; st.raw = out;
          if (Date.now() - lastDraw > 250) { st.read = readStream(out); renderProgress(prog, st); lastDraw = Date.now(); }
        },
      });
      st.raw = raw; st.read = readStream(raw); st.phase = "post"; renderProgress(prog, st);
      const { data: result, repaired } = await parseJson(raw);
      if (typeof result.stories === "string") { try { result.stories = (await parseJson(result.stories)).data; } catch { result.stories = null; } }
      if (result.stories && !Array.isArray(result.stories)) result.stories = result.stories.stories || Object.values(result.stories);
      if (!Array.isArray(result.stories) || !result.stories.length) { const e = new Error("AI'en returnerede ingen user stories i gyldigt format. Prøv igen."); e.raw = raw; throw e; }
      result.openQuestions = Array.isArray(result.openQuestions) ? result.openQuestions : result.openQuestions ? [String(result.openQuestions)] : [];
      result.stories = (result.stories || []).map((st2, i) => ({ ...st2, id: `US${String(i + 1).padStart(2, "0")}`, sizeOverride: "" }));
      s.result = result; s.model = model;
      await updateDoc(doc(db, "projects", pid, "sections", s.id), { result, model, analyzedAt: serverTimestamp(), updatedAt: serverTimestamp() });
      await updateProjectTotals();
      st.phase = "done"; renderProgress(prog, st);
      clearInterval(tick);
      toast(`${result.stories.length} user stories oprettet${repaired ? " (svaret blev repareret)" : ""}${truncated ? " – svaret blev afkortet, tjek sidste story" : ""}`, truncated ? "err" : "ok");
      setTimeout(() => viewSection(pid, s.id), 900);
    } catch (err) {
      clearInterval(tick);
      st.phase = "error"; st.error = err.message; st.raw = err.raw || st.raw;
      renderProgress(prog, st);
    } finally { btn.disabled = false; }
  };

  bindResults(pid, s);
}

const FITS = [
  { k: "Standard", cls: "std", icon: "", label: "Standard BC", desc: "Virker i standard – kun stamdata og små valg" },
  { k: "Konfiguration", cls: "cfg", icon: "", label: "Konfiguration", desc: "Standard BC med opsætning – ingen kode" },
  { k: "Tilpasning", cls: "ext", icon: "", label: "Tilpasning", desc: "AL-udvidelse af en standardproces" },
  { k: "Ny udvikling", cls: "new", icon: "", label: "Ny udvikling", desc: "Ny funktionalitet uden standardmønster" },
];
const fitOf = (st) => FITS.find((f) => f.k === st.bcFit) || { k: st.bcFit || "Ukendt", cls: "unk", icon: "", label: st.bcFit || "Ikke angivet", desc: "" };
// Pakkens indhold: [{ feature, setup }] – ældre svar kan være tekststrenge
function bundleList(st) {
  const tasks = Array.isArray(st.tasks) ? st.tasks : [];
  return (Array.isArray(st.bundleItems) ? st.bundleItems : []).map((b) => {
    if (b && typeof b === "object") return { feature: b.feature || b.name || "", setup: b.setup || b.description || "" };
    const name = String(b);
    const t = tasks.find((x) => String(x.task || "").toLowerCase().includes(name.toLowerCase()));
    return { feature: name, setup: t ? t.task : "" };
  });
}
const isStd = (st) => ["Standard", "Konfiguration"].includes(st.bcFit);

const WHO = {
  "Agent": { cls: "ag", icon: "", label: "Agent" },
  "Agent + review": { cls: "ar", icon: "", label: "Agent + review" },
  "Menneske": { cls: "hu", icon: "", label: "Menneske" },
};
const whoOf = (w) => {
  const k = String(w || "").toLowerCase();
  if (k.includes("review") || (k.includes("agent") && k.includes("menneske"))) return WHO["Agent + review"];
  if (k.includes("agent")) return WHO["Agent"];
  return WHO["Menneske"];
};

function tasksTable(st) {
  const tasks = Array.isArray(st.tasks) ? st.tasks : [];
  if (!tasks.length) return `<p class="muted xs">Ingen opgaveliste – kør analysen igen for at få en leveranceplan.</p>`;
  return `<table class="tasks">
    <thead><tr><th>#</th><th>Hvad skal laves</th><th>Type</th><th>Udføres af</th><th>Human in the loop</th></tr></thead>
    <tbody>${tasks.map((t, i) => { const w = whoOf(t.who); return `<tr>
      <td class="muted">${i + 1}</td>
      <td>${esc(t.task)}</td>
      <td><span class="ttype">${esc(t.type || "")}</span></td>
      <td><span class="who ${w.cls}">${w.label}</span></td>
      <td>${t.humanInLoop ? `<span class="hitl">${esc(t.humanInLoop)}</span>` : '<span class="muted xs">–</span>'}</td>
    </tr>`; }).join("")}</tbody>
  </table>`;
}

function deliveryOverview(stories) {
  const all = stories.flatMap((st, si) => (Array.isArray(st.tasks) ? st.tasks : []).map((t) => ({ ...t, story: st.id || `US${si + 1}` })));
  if (!all.length) return "";
  const groups = Object.values(WHO).map((w) => ({ ...w, n: all.filter((t) => whoOf(t.who) === w).length }));
  const checkpoints = all.filter((t) => t.humanInLoop);
  return `
  <div class="card mixcard">
    <div class="head"><h2>Leveranceplan – agenter og mennesker</h2><span class="muted xs">Påvirker ikke størrelse eller pris – fordelingen mellem menneske og agent ændrer ikke storyens scope</span></div>
    <div class="mixbar">${groups.filter((g) => g.n).map((g) => `<span class="mb ${g.cls}" style="flex:${g.n}">${g.n}</span>`).join("")}</div>
    <div class="mixlegend">${groups.map((g) => `<div><span class="who ${g.cls}">${g.label}</span> <b>${g.n}</b> opgaver · ${Math.round((g.n / all.length) * 100)} %</div>`).join("")}</div>
    ${checkpoints.length ? `<details class="sub mt"><summary><b>${checkpoints.length} menneskelige kontrolpunkter</b> (human in the loop)</summary>
      <ul class="cplist">${checkpoints.map((t) => `<li><b>${esc(t.story)}</b> ${esc(t.task)} <div class="hitl">Godkendes: ${esc(t.humanInLoop)}</div></li>`).join("")}</ul></details>` : ""}
  </div>`;
}

function fitOverview(p, stories) {
  const rows = FITS.map((f) => {
    const list = stories.filter((st) => st.bcFit === f.k);
    return { ...f, n: list.length, price: list.reduce((a, st) => a + (priceFrom(p.prices, calcStory(st).effective)), 0) };
  });
  const total = stories.length || 1;
  const stdN = rows[0].n + rows[1].n;
  return `
  <div class="card fitcard">
    <div class="head"><h2>Hvad er standard?</h2><span class="fit-headline"><b>${stdN} af ${stories.length}</b> stories løses med standard Business Central (uden kode)</span></div>
    <div class="fitbar">${rows.filter((r) => r.n).map((r) => `<span class="fb ${r.cls}" style="flex:${r.n}" title="${esc(r.label)}: ${r.n}">${r.n}</span>`).join("")}</div>
    <div class="fitlegend">${rows.map((r) => `<div class="fl ${r.cls} ${r.n ? "" : "zero"}"><span class="fdot"></span><div><b>${esc(r.label)}</b> · ${r.n} ${r.n === 1 ? "story" : "stories"} · ${money(r.price)}<div class="muted xs">${esc(r.desc)}</div></div></div>`).join("")}</div>
  </div>`;
}

function renderResults(p, s) {
  const r = s.result;
  const t = sectionTotals(s, p.prices);
  return `
  <div class="kpis">
    <div class="kpi"><span>User stories</span><b>${t.count}</b></div>
    ${SIZES.map((k) => `<div class="kpi"><span><i class="size ${k}">${k}</i> ${SIZE_NAMES[k]} · ${money(priceFrom(p.prices, k))}</span><b>${t[k] || 0}</b></div>`).join("")}
    <div class="kpi accent"><span>Pris for afsnittet</span><b>${money(t.price)}</b></div>
  </div>
  ${r.summary ? `<div class="card"><h2>Opsummering</h2><p>${esc(r.summary)}</p>${s.analyzedAt ? `<p class="muted xs">Analyseret ${fmtDate(s.analyzedAt)}</p>` : ""}</div>` : ""}
  ${fitOverview(p, r.stories || [])}
  ${deliveryOverview(r.stories || [])}
  ${[["std", "Dækket af standard Business Central", "Standard og konfiguration – ingen udvikling", true], ["dev", "Kræver udvikling", "Tilpasning og ny udvikling", false]].map(([cls, title, sub, std]) => {
    const list = (r.stories || []).map((st, i) => [st, i]).filter(([st]) => isStd(st) === std);
    if (!list.length) return "";
    const sum = list.reduce((a, [st]) => a + (priceFrom(p.prices, calcStory(st).effective)), 0);
    return `<div class="group-head ${cls}"><div><h2>${title}</h2><span class="muted xs">${sub}</span></div><div class="gh-sum">${list.length} ${list.length === 1 ? "story" : "stories"} · <b>${money(sum)}</b></div></div>
      ${list.map(([st, i]) => renderStory(p, st, i)).join("")}`;
  }).join("")}
  ${r.openQuestions?.length ? `<div class="card"><h2>Åbne spørgsmål til kunden</h2><ul>${r.openQuestions.map((q) => `<li>${esc(q)}</li>`).join("")}</ul></div>` : ""}`;
}

function renderStory(p, st, i) {
  const c = calcStory(st);
  const fit = fitOf(st);
  const lvl = (l) => `<i class="lvl ${l}">${LVL_DA[l]}</i>`;
  const tasks = Array.isArray(st.tasks) ? st.tasks : [];
  const raised = c.dims.filter((d) => d.level !== "LOW");
  const whyShort = st.bundle ? c.rule
    : raised.length ? raised.map((d) => `${d.name}: ${LVL_DA[d.level]}`).join(" · ")
    : "Alle områder er enkle (Lav)";
  return `
  <article class="card story fit-${fit.cls} ${st.bundle ? "is-bundle" : ""}">
    <header class="st-head">
      <span class="size big ${c.effective}" title="${esc(SIZE_NAMES[c.effective] || c.effective)}">${c.effective}</span>
      <div class="st-title">
        <div class="st-meta"><span class="fitpill ${fit.cls}">${esc(fit.label)}</span>${st.bundle ? `<span class="fitpill pk">Konfigurationspakke</span>` : ""}<span class="muted xs">${esc(st.id)}${c.overridden ? ` · størrelse sat manuelt (beregnet ${c.size})` : ""}</span></div>
        <h3>${esc(st.title)}</h3>
        <p class="us">Som <b>${esc(st.asA)}</b> vil jeg <b>${esc(st.iWant)}</b>, så <b>${esc(st.soThat)}</b>.</p>
      </div>
      <div class="st-price"><b>${money(priceFrom(p.prices, c.effective))}</b><span class="muted xs">${esc(SIZE_NAMES[c.effective] || "")}</span></div>
    </header>

    ${c.split ? `<div class="warnbox"><b>${esc(settings.thresholds.split?.label || "Opdelingsregel")}:</b> ${esc(settings.thresholds.split?.note || "del storyen op før build")}.</div>` : ""}
    ${c.unclear ? `<div class="warnbox"><b>Uafklaret:</b> Kravet er ikke helt afklaret – afklar det, før størrelsen låses.</div>` : ""}

    ${st.bundle ? (() => { const bl = bundleList(st); return `<div class="bundlebox">
      <div class="bb-head"><b>Indhold i konfigurationspakken</b><span>${bl.length} standardfunktioner samlet i én leverance – prissat samlet som ${c.effective}</span></div>
      <table class="bundletab"><thead><tr><th>#</th><th>Standardfunktion i BC</th><th>Hvad der sættes op</th></tr></thead>
      <tbody>${bl.map((x, j) => `<tr><td class="muted">${j + 1}</td><td><b>${esc(x.feature)}</b></td><td>${esc(x.setup) || '<span class="muted">–</span>'}</td></tr>`).join("")}</tbody></table>
    </div>`; })() : ""}

    <div class="stdgap ${st.bundle ? "hidden" : ""}">
      <div class="sg std"><h4>Det klarer standard BC</h4>
        <p>${esc(st.bcStandard) || '<span class="muted">–</span>'}</p>
        ${st.standardFeatures?.length ? `<div class="chips">${st.standardFeatures.map((o) => `<span class="chip stdchip">${esc(o)}</span>`).join("")}</div>` : ""}
      </div>
      <div class="sg gap ${st.bcGap || st.objects?.length ? "" : "none"}"><h4>Det skal udvikles</h4>
        ${st.bcGap || st.objects?.length ? `<p>${esc(st.bcGap || "")}</p>${st.objects?.length ? `<div class="chips">${st.objects.map((o) => `<span class="chip">${esc(o)}</span>`).join("")}</div>` : ""}` : `<p class="muted">Intet – løses uden kode.</p>`}
      </div>
    </div>

    <div class="why-line"><span class="muted">Hvorfor ${c.effective}?</span> ${esc(whyShort)}</div>

    <details class="fold">
      <summary>Acceptkriterier <span class="cnt">${(st.acceptanceCriteria || []).length}</span></summary>
      <ul>${(st.acceptanceCriteria || []).map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
      ${st.assumptions?.length ? `<h4>Antagelser</h4><ul>${st.assumptions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    </details>

    <details class="fold">
      <summary>Leveranceplan <span class="cnt">${tasks.length} opgaver</span>
        <span class="mini-mix">${Object.values(WHO).map((w) => { const n = tasks.filter((t) => whoOf(t.who) === w).length; return n ? `<span class="who ${w.cls}">${w.label} ${n}</span>` : ""; }).join("")}</span></summary>
      ${tasksTable(st)}
    </details>

    <details class="fold">
      <summary>Beregning af størrelse <span class="cnt">${c.high} Høj · ${c.mid} Mellem</span></summary>
      <p class="muted">${esc(st.reason || "")}</p>
      <table class="crit dimtab">
        <tbody>${c.dims.map((d) => `<tr class="${d.level}">
          <td class="dname"><b>${esc(d.name)}</b><div class="muted xs">${esc(d[d.level])}</div></td>
          <td>${lvl(d.level)}</td>
          <td>${d.evidence.length ? d.evidence.map((m) => `<div class="ev">${lvl(m.level)} <b>${esc(m.c.id)}</b> ${esc(m.c.name)}${m.note ? `<span class="muted"> – ${esc(m.note)}</span>` : ""}</div>`).join("") : `<span class="muted xs">–</span>`}</td>
        </tr>`).join("")}</tbody>
        <tfoot><tr><td colspan="3"><b>Regel:</b> ${esc(c.rule)}</td></tr></tfoot>
      </table>
      ${c.info.length ? `<div class="xs mt">${c.info.map((m) => `<div class="ev">${lvl(m.level)} <b>${esc(m.c.id)}</b> ${esc(m.c.name)}${m.note ? `<span class="muted"> – ${esc(m.note)}</span>` : ""}</div>`).join("")}</div>` : ""}
    </details>

    <footer class="row sfoot">
      <label class="inline">Størrelse
        <select data-override="${i}">
          <option value="">Automatisk (${c.size})</option>
          ${SIZES.map((k) => `<option ${st.sizeOverride === k ? "selected" : ""}>${k}</option>`).join("")}
        </select></label>
      <button class="ghost sm danger" data-delstory="${i}">Fjern</button>
    </footer>
  </article>`;
}

function bindResults(pid, s) {
  const persist = async () => {
    await updateDoc(doc(db, "projects", pid, "sections", s.id), { result: s.result, updatedAt: serverTimestamp() });
    await updateProjectTotals();
    $("#results").innerHTML = renderResults(cache.project, s);
    bindResults(pid, s);
  };
  main.querySelectorAll("[data-override]").forEach((el) => (el.onchange = async () => {
    s.result.stories[+el.dataset.override].sizeOverride = el.value;
    await persist();
  }));
  main.querySelectorAll("[data-delstory]").forEach((el) => (el.onclick = async () => {
    if (!confirm("Fjern denne user story?")) return;
    s.result.stories.splice(+el.dataset.delstory, 1);
    await persist();
  }));
}

let setupTab = "crit";
let setupDirty = false;
window.addEventListener("beforeunload", (e) => { if (setupDirty) { e.preventDefault(); e.returnValue = ""; } });

function viewSetup() {
  const draft = structuredClone(settings);
  const collapsed = new Set();
  let filter = "";
  setupDirty = false;
  const tabs = [["help", "Sådan regnes det"], ["meta", "Metaprompt"], ["dims", "Dimensioner"], ["rules", "Regler & priser"], ["crit", "BC-kriterier"]];
  const LV3 = [["LOW", "Lav"], ["MID", "Mellem"], ["HIGH", "Høj"]];
  const groups = () => [...draft.dimensions.map((d) => ({ id: d.id, name: d.name })), { id: "INFO", name: "Information – tæller ikke i størrelsen" }];

  main.innerHTML = `
  <div class="setup-bar">
    <div class="sb-title"><h1>Opsætning</h1><span class="dirty hidden" id="dirty">Ikke gemte ændringer</span></div>
    <div class="row">
      <button class="ghost danger sm" id="resetall" title="Erstatter og gemmer hele opsætningen med standardmodellen">Nulstil alt til ny model</button>
      <button class="ghost sm" id="reset">Indlæs standard</button>
      <button id="saveset">Gem opsætning</button>
    </div>
  </div>
  <div class="tabs" id="tabs">${tabs.map(([k, n]) => `<button class="tab" data-tab="${k}">${n}</button>`).join("")}</div>
  <div id="tabbody"></div>`;

  const markDirty = (on = true) => { setupDirty = on; $("#dirty").classList.toggle("hidden", !on); };
  const grow = (root = main) => root.querySelectorAll("textarea.grow").forEach((t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; });
  const setPath = (obj, path, v) => { const k = path.split("."); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[k[i]]; o[k.at(-1)] = v; };

  const tabHelp = () => {
    const t = draft.thresholds;
    const tiers = Object.fromEntries((t.tiers || []).map((x) => [x.size, x]));
    const order = ["L", "M", "XS", "S"].filter((k) => tiers[k]);
    const b = t.bundle || DEFAULT_BUNDLE;
    const price = (k) => money(draft.defaultPrices?.[k] ?? 0);
    const dimName = (id) => draft.dimensions.find((d) => d.id === id)?.name || id;
    const crit = (id) => draft.criteria.find((c) => c.id === id);

    // Regneeksempel – regnes med de aktuelle regler
    const ex = [
      { id: "C07", level: "LOW", why: "ét nyt felt på debitortabellen" },
      { id: "C02", level: "LOW", why: "feltet vises på debitorkortet" },
      { id: "C03", level: "MID", why: "feltet skal også stå på fakturaen" },
      { id: "C25", level: "MID", why: "standard BC har ikke feltet – vi udvider" },
      { id: "C30", level: "LOW", why: "afhænger ikke af andet" },
    ].filter((e) => crit(e.id));
    const dl = Object.fromEntries(draft.dimensions.map((d) => [d.id, "LOW"]));
    for (const e of ex) { const d = crit(e.id).dimension; if (d in dl && LVL[e.level] > LVL[dl[d]]) dl[d] = e.level; }
    const exHigh = Object.values(dl).filter((v) => v === "HIGH").length;
    const exMid = Object.values(dl).filter((v) => v === "MID").length;
    const exRes = evalTiers(t, exHigh, exMid, "Tilpasning");
    const lv = (l) => `<i class="lvl ${l}">${LVL_DA[l]}</i>`;

    return `
    <div class="help">
      <div class="card help-intro">
        <h2>Sådan beregnes størrelse og pris</h2>
        <p>Modellen er bygget, så kunde, konsulent og sælger kan nå frem til <b>samme størrelse og pris ud fra samme kravtekst</b>. AI'en bruges til at læse og vurdere teksten, men selve størrelsen og prisen beregnes af faste, gennemsigtige regler – ikke af AI'en og ikke ud fra timeestimater.</p>
        <div class="flow">
          <div><span>1</span>Kravteksten deles op i afgrænsede user stories</div>
          <div><span>2</span>Hver story vurderes på faste BC-kriterier: Lav, Mellem eller Høj</div>
          <div><span>3</span>Kriterierne samles i ${draft.dimensions.length} dimensioner, og antallet af Høj og Mellem tælles</div>
          <div><span>4</span>Faste regler giver størrelsen XS, S, M eller L</div>
          <div><span>5</span>Størrelse × projektets pris = pris pr. story. Summen er prisen</div>
        </div>
      </div>

      <div class="card"><h2><span class="hnum">1</span> Fra kravtekst til user stories</h2>
        <p>Et afsnit fra en analyse eller kravspecifikation deles op i user stories – afgrænsede leverancer, der hver kan bygges, testes og godkendes for sig.</p>
        <p>For hver story angives <b>hvad standard Business Central dækker</b>, og <b>hvad der eventuelt mangler (gap)</b> og skal udvikles. Jo mere der kan løses med standard og opsætning, jo mindre bliver storyen.</p>
      </div>

      <div class="card"><h2><span class="hnum">2</span> Vurdering på ${draft.criteria.filter((c) => c.active !== false).length} BC-kriterier i ${draft.dimensions.length} dimensioner</h2>
        <p>Hver story vurderes på konkrete, observerbare kriterier – fx antal sider og rapporter, nye felter og tabeller, indgreb i bogføring, integrationer og hvor meget standard BC dækker. Hvert kriterie får niveauet <b>Lav, Mellem eller Høj</b> ud fra faste beskrivelser.</p>
        <p>Kriterierne er grupperet i ${draft.dimensions.length} dimensioner:</p>
        <div class="help-dims">${draft.dimensions.map((d) => `<div><b>${esc(d.name)}</b><span class="muted xs">${draft.criteria.filter((c) => c.dimension === d.id && c.active !== false).length} kriterier</span></div>`).join("")}</div>
        <p class="tip"><b>En dimension får det højeste niveau blandt sine kriterier.</b> Hvis ét kriterie under Data er Høj, er Data Høj – selvom de øvrige er Lav. Det mest krævende element afgør omfanget.</p>
        <p class="muted xs">Dimensioner uden relevante kriterier tæller som Lav. Kravklarhed indgår ikke i størrelsen, men giver en advarsel, hvis kravet bør afklares, før størrelsen låses.</p>
      </div>

      <div class="card"><h2><span class="hnum">3</span> Optælling</h2>
        <p>Der tælles, <b>hvor mange af de ${draft.dimensions.length} dimensioner der står på Høj</b>, og <b>hvor mange der står på Mellem</b>. Lav tæller ikke. Kun disse to tal bruges til at bestemme størrelsen.</p>
      </div>

      <div class="card"><h2><span class="hnum">4</span> Regler for størrelse</h2>
        <p>Reglerne tjekkes i denne rækkefølge, og den første, der passer, bestemmer størrelsen:</p>
        <ol class="help-rules">${order.map((k) => `<li><span class="size ${k}">${k}</span> <b>${esc(tiers[k].label)}</b> – ${esc(condText(tiers[k]))}${tiers[k].stdOnly ? " <i>og storyen er ren standard/opsætning uden kode</i>" : ""}</li>`).join("")}</ol>
        <p class="muted xs">Hvis ingen regel passer, bliver storyen ${esc(t.fallback || "L")}.</p>
        <p class="tip"><b>Det højeste niveau afgør – ikke et gennemsnit.</b> Én dimension på Høj betyder, at storyen indeholder et reelt komplekst element, og det opvejes ikke af, at resten er simpelt.</p>
        ${t.split?.high?.on ? `<p class="tip warn"><b>Opdeling:</b> Har en story ${esc(condText(t.split))}, markeres den med en anbefaling om at dele den op i mindre stories før udvikling.</p>` : ""}
      </div>

      <div class="card"><h2>Konfigurationspakke for små opsætninger</h2>
        <p>Mindre opsætningsopgaver i standard BC – fx betalingsbetingelser, rykkere eller varekategorier – samles i én konfigurationspakke pr. afsnit i stedet for at blive prissat hver for sig. Pakkens størrelse afhænger af <b>antallet af standardfunktioner, der skal opsættes</b>:</p>
        <div class="bundle-rules help-b">
          <div><span class="size XS">XS</span> 1–${b.xsMax} standardfunktioner</div>
          <div><span class="size S">S</span> ${b.xsMax + 1}–${b.sMax} standardfunktioner</div>
          <div><span class="size M">M</span> ${b.sMax + 1} eller flere</div>
        </div>
        <p class="muted xs">Hver standardfunktion fremgår stadig af pakkens leveranceplan, så det er tydeligt, hvad der leveres.</p>
      </div>

      <div class="card"><h2><span class="hnum">5</span> Pris</h2>
        <p>Hver størrelse har en fast pris pr. projekt. Standardpriserne for nye projekter er:</p>
        <div class="help-prices">${SIZES.map((k) => `<div><span class="size big ${k}">${k}</span><b>${price(k)}</b></div>`).join("")}</div>
        <p>Prisen for et afsnit er <b>antal stories pr. størrelse × prisen</b>. Eksempel: 2 × S og 1 × M = 2 × ${price("S")} + ${price("M")} = ${money(2 * (draft.defaultPrices?.S ?? 0) + (draft.defaultPrices?.M ?? 0))}</p>
        <p class="muted xs">Priserne kan tilpasses pr. projekt. En konsulent kan overstyre størrelsen på en story; det vises tydeligt, at størrelsen er sat manuelt, og hvad den beregnede størrelse var.</p>
      </div>

      <div class="card example"><h2>Eksempel</h2>
        <p><b>Krav:</b> “Der skal være et nyt felt ‘Kontaktperson’ på debitorkortet, og det skal også fremgå af salgsfakturaen.”</p>
        <table class="crit"><thead><tr><th>Kriterie</th><th>Dimension</th><th>Niveau</th><th>Begrundelse</th></tr></thead>
          <tbody>${ex.map((e) => `<tr><td><b>${esc(e.id)}</b> ${esc(crit(e.id).name)}</td><td>${esc(dimName(crit(e.id).dimension))}</td><td>${lv(e.level)}</td><td class="muted">${esc(e.why)}</td></tr>`).join("")}</tbody></table>
        <p class="mt"><b>Niveau pr. dimension</b> (højeste kriterie):</p>
        <div class="help-dimres">${draft.dimensions.map((d) => `<span>${esc(d.name)} ${lv(dl[d.id])}</span>`).join("")}</div>
        <p class="mt"><b>Optælling:</b> ${exHigh} Høj og ${exMid} Mellem.</p>
        <p><b>Regel:</b> ${esc(exRes.rule)}</p>
        <p class="ex-result">Resultat: <span class="size big ${exRes.size}">${exRes.size}</span> = <b>${price(exRes.size)}</b></p>
      </div>

      <div class="card"><h2><span>Hvad indgår ikke i størrelsen</span></h2>
        <ul>
          <li><b>Timer og estimater.</b> Størrelsen afspejler, hvad der skal bygges og verificeres – ikke hvor lang tid det forventes at tage.</li>
          <li><b>Hvem der udfører opgaven.</b> Fordelingen mellem AI-agenter og konsulenter ændrer ikke størrelsen. Leveranceplanen er til planlægning, ikke prissætning.</li>
          <li><b>AI'ens egen vurdering af størrelse.</b> AI'en angiver kun niveauer på kriterierne med begrundelse. Størrelsen beregnes af reglerne.</li>
        </ul>
        <p class="tip"><b>Gennemsigtighed:</b> Hver størrelse kan føres tilbage til konkrete kriterier og begrundelser. Er der uenighed om en story, drøfter man det enkelte kriterie – ikke prisen som helhed.</p>
      </div>
    </div>`;
  };

  const tabMeta = () => `
    <div class="card">
      <h2>Metaprompt</h2>
      <p class="muted">Det overordnede opdrag til AI'en. Projektets eget opdrag og metadata lægges oven i. Principperne for størrelse, dimensionerne, kriterierne og JSON-formatet tilføjes automatisk og kan ses under "Vis den fulde prompt" på et afsnit.</p>
      <textarea class="grow mono" data-f="metaprompt" rows="16">${esc(draft.metaprompt)}</textarea>
    </div>`;

  const tabDims = () => `
    <div class="card">
      <h2>De 7 observerbare dimensioner</h2>
      <p class="muted">Størrelse defineres af observerbart scope, aldrig af timer. En dimensions niveau er det højeste niveau blandt dens BC-kriterier.</p>
      <table class="rubric">
        <thead><tr><th>Dimension</th><th class="h-LOW">Lav</th><th class="h-MID">Mellem</th><th class="h-HIGH">Høj</th></tr></thead>
        <tbody>${draft.dimensions.map((d, i) => {
          const cs = draft.criteria.filter((c) => c.dimension === d.id);
          return `<tr>
            <td class="rd-name"><input class="plain strong" data-f="dimensions.${i}.name" value="${esc(d.name)}">
              <div class="muted xs">${esc(d.id)} · ${cs.length} kriterier</div>
              <div class="mini-chips">${cs.map((c) => `<span>${esc(c.id)}</span>`).join("")}</div></td>
            ${LV3.map(([k]) => `<td class="c-${k}"><textarea class="grow plain" rows="2" data-f="dimensions.${i}.${k}">${esc(d[k])}</textarea></td>`).join("")}
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>`;

  const condCells = (base, r) => {
    const cell = (k, title) => {
      const c = r[k];
      return `<td class="cond ${c.on ? "" : "off"}">
        <div class="cond-in">
          <label class="switch sm" title="Brug betingelsen"><input type="checkbox" data-f="${base}.${k}.on" data-rerender ${c.on ? "checked" : ""}><span></span></label>
          <input type="number" min="0" max="7" class="rng" data-f="${base}.${k}.min" data-num data-rerender value="${c.min ?? 0}" ${c.on ? "" : "disabled"}>
          <span class="dash">–</span>
          <input type="number" min="0" max="7" class="rng" placeholder="maks" data-f="${base}.${k}.max" data-numnull data-rerender value="${c.max ?? ""}" ${c.on ? "" : "disabled"}>
        </div>
        <div class="muted xs">${c.on ? esc(rangeText(c, title)) : "ignoreres"}</div>
      </td>`;
    };
    return `${cell("high", "Høj")}
      <td class="opcell"><select data-f="${base}.op" data-rerender class="op ${r.op}"><option value="AND" ${r.op !== "OR" ? "selected" : ""}>OG</option><option value="OR" ${r.op === "OR" ? "selected" : ""}>ELLER</option></select></td>
      ${cell("mid", "Mellem")}`;
  };

  const heatmap = () => {
    const n = draft.dimensions.length;
    let rows = "";
    for (let h = n; h >= 0; h--) {
      rows += `<tr><th>${h}</th>`;
      for (let m = 0; m <= n; m++) {
        if (h + m > n) { rows += `<td class="hm-na"></td>`; continue; }
        const r = evalTiers(draft.thresholds, h, m);
        const fb = !(draft.thresholds.tiers || []).some((t) => condMatch(t, h, m));
        rows += `<td class="hm ${r.size}${r.split ? " hm-split" : ""}${fb ? " hm-fb" : ""}" title="${h} Høj, ${m} Mellem giver ${r.size}${r.split ? " · opdel" : ""}${fb ? " · fallback" : ""}">${r.size}${r.split ? "<i></i>" : ""}</td>`;
      }
      rows += `</tr>`;
    }
    rows += `<tr><th></th>${Array.from({ length: n + 1 }, (_, m) => `<th>${m}</th>`).join("")}</tr>`;
    return rows;
  };

  const tabRules = () => {
    const t = draft.thresholds;
    const gaps = [];
    const n = draft.dimensions.length;
    for (let h = 0; h <= n; h++) for (let m = 0; m + h <= n; m++) if (!(t.tiers || []).some((x) => condMatch(x, h, m))) gaps.push(`${h}H/${m}M`);
    return `
    <div class="card">
      <div class="head"><div><h2>Tier-matrix</h2><p class="muted" style="margin:0">Antal af de ${n} dimensioner på <b>Høj</b> og <b>Mellem</b>. Reglerne tjekkes i rækkefølgen L, M, XS, S – første match vinder.</p></div></div>
      <table class="tiermx">
        <thead><tr><th class="tm-size">Størrelse</th><th>Antal <span class="lvl HIGH">Høj</span></th><th class="opcell"></th><th>Antal <span class="lvl MID">Mellem</span></th></tr></thead>
        <tbody>
          ${(t.tiers || []).map((r, i) => `
          <tr class="tm-row tm-${r.size}">
            <td class="tm-size">
              <div class="tm-head"><span class="size big ${r.size}">${r.size}</span>
                <div class="tm-names"><input class="plain strong" data-f="thresholds.tiers.${i}.label" value="${esc(r.label)}">
                <input class="plain scope" data-f="thresholds.tiers.${i}.scope" value="${esc(r.scope)}"></div></div>
              <textarea class="grow plain xs-text" rows="1" data-f="thresholds.tiers.${i}.note">${esc(r.note)}</textarea>
              <div class="tm-rule">Regel: <b>${esc(condText(r))}</b>${r.stdOnly ? " · kun Standard/Konfiguration" : ""}</div>
              <label class="check xs tm-std"><input type="checkbox" data-f="thresholds.tiers.${i}.stdOnly" data-rerender ${r.stdOnly ? "checked" : ""}> Gælder kun stories der er Standard/Konfiguration</label>
            </td>
            ${condCells(`thresholds.tiers.${i}`, r)}
          </tr>`).join("")}
          <tr class="tm-row tm-split">
            <td class="tm-size">
              <div class="tm-head"><span class="size big split">Del</span>
                <div class="tm-names"><input class="plain strong" data-f="thresholds.split.label" value="${esc(t.split.label)}">
                <input class="plain scope" data-f="thresholds.split.note" value="${esc(t.split.note)}"></div></div>
              <div class="tm-rule">Advarsel ved: <b>${esc(condText(t.split))}</b></div>
            </td>
            ${condCells("thresholds.split", t.split)}
          </tr>
        </tbody>
      </table>
      <div class="tm-foot">
        <label class="inline">Hvis ingen regel matcher, brug
          <select data-f="thresholds.fallback" data-rerender>${SIZES.map((k) => `<option ${t.fallback === k ? "selected" : ""}>${k}</option>`).join("")}</select></label>
        ${gaps.length ? `<span class="warnpill">${gaps.length} kombination(er) rammer ingen regel og bliver ${esc(t.fallback)}: ${esc(gaps.slice(0, 6).join(", "))}${gaps.length > 6 ? " …" : ""}</span>` : `<span class="okpill">Alle kombinationer er dækket</span>`}
      </div>
    </div>

    <div class="card bundlecard">
      <h2>Konfigurationspakke</h2>
      <p class="muted">Små opsætningsopgaver i et afsnit samles af AI'en i én pakke-story. Pakken sizes efter antal standardfunktioner, der skal opsættes – det kan tælles, og det er ikke timer.</p>
      <div class="bundle-rules">
        <div><span class="size big XS">XS</span> 1 – <input type="number" min="1" class="xsinput" data-f="thresholds.bundle.xsMax" data-num data-rerender value="${t.bundle?.xsMax ?? 2}"> standardfunktioner</div>
        <div><span class="size big S">S</span> ${(t.bundle?.xsMax ?? 2) + 1} – <input type="number" min="1" class="xsinput" data-f="thresholds.bundle.sMax" data-num data-rerender value="${t.bundle?.sMax ?? 5}"> standardfunktioner</div>
        <div><span class="size big M">M</span> ${(t.bundle?.sMax ?? 5) + 1}+ standardfunktioner</div>
      </div>
    </div>

    <div class="grid2">
      <div class="card">
        <h2>Resultat – alle kombinationer</h2>
        <p class="muted">Rækker = antal dimensioner på Høj, kolonner = antal på Mellem. Vist for stories med udvikling – XS gælder kun Standard/Konfiguration (0/0).</p>
        <table class="heat">${heatmap()}</table>
        <div class="heat-legend"><span><i class="hm XS"></i>XS</span><span><i class="hm S"></i>S</span><span><i class="hm M"></i>M</span><span><i class="hm L"></i>L</span><span><i class="hm hm-split"></i>opdel</span><span><i class="hm hm-fb"></i>fallback</span></div>
      </div>
      <div class="card">
        <h2>Standardpriser for nye projekter</h2>
        <p class="muted">Hvert projekt har sine egne priser, som du sætter på projektsiden.</p>
        <div class="pricecards">${SIZES.map((k) => `
          <label class="pricecard"><span class="size big ${k}">${k}</span><span class="pc-name">${esc((t.tiers || []).find((x) => x.size === k)?.label || k)}</span><span class="pc-in"><input inputmode="numeric" data-f="defaultPrices.${k}" data-num value="${draft.defaultPrices[k]}"> kr.</span></label>`).join("")}
        </div>
      </div>
    </div>`;
  };

  const critRowHtml = (c, i) => `
    <div class="crit-row ${c.active === false ? "off" : ""}" data-row="${i}" data-search="${esc([c.id, c.name, c.LOW, c.MID, c.HIGH].join(" ").toLowerCase())}">
      <div class="cr-top">
        <input class="cr-id" data-f="criteria.${i}.id" value="${esc(c.id)}">
        <input class="cr-name plain strong" data-f="criteria.${i}.name" value="${esc(c.name)}" placeholder="Navn på kriterie">
        <select class="cr-dim" data-f="criteria.${i}.dimension" data-rerender title="Flyt til dimension">
          ${groups().map((g) => `<option value="${g.id}" ${c.dimension === g.id ? "selected" : ""}>${esc(g.id === "INFO" ? "Info" : g.name)}</option>`).join("")}
        </select>
        <label class="switch" title="Aktiv"><input type="checkbox" data-f="criteria.${i}.active" ${c.active !== false ? "checked" : ""}><span></span></label>
        <button class="icon" data-delc="${i}" title="Slet kriterie">Slet</button>
      </div>
      <div class="cr-levels">${LV3.map(([k, n]) => `
        <label class="lvbox l-${k}"><span>${n}</span><textarea class="grow plain" rows="1" data-f="criteria.${i}.${k}">${esc(c[k])}</textarea></label>`).join("")}
      </div>
    </div>`;

  const tabCrit = () => {
    const active = draft.criteria.filter((c) => c.active !== false).length;
    return `
    <div class="crit-toolbar">
      <input id="cfilter" placeholder="Søg i kriterier – fx bogføring, API, rapport…" value="${esc(filter)}">
      <span class="muted xs">${active} aktive af ${draft.criteria.length}</span>
      <button class="ghost sm" id="expandall">Fold alle ud</button>
      <button class="ghost sm" id="collapseall">Fold alle ind</button>
    </div>
    <div class="jump">${groups().map((g) => `<a href="javascript:void 0" data-jump="${g.id}">${esc(g.id === "INFO" ? "Info" : g.name)} <b>${draft.criteria.filter((c) => c.dimension === g.id).length}</b></a>`).join("")}</div>
    ${groups().map((g) => {
      const rows = draft.criteria.map((c, i) => [c, i]).filter(([c]) => c.dimension === g.id);
      const dim = draft.dimensions.find((d) => d.id === g.id);
      return `
      <section class="cgroup ${collapsed.has(g.id) ? "collapsed" : ""}" id="g-${g.id}">
        <header data-toggle="${g.id}">
          <span class="chev"></span>
          <div class="cg-title"><b>${esc(g.name)}</b>${dim ? `<div class="cg-scale"><span class="lvl LOW">Lav</span> ${esc(dim.LOW)} <span class="lvl MID">Mellem</span> ${esc(dim.MID)} <span class="lvl HIGH">Høj</span> ${esc(dim.HIGH)}</div>` : ""}</div>
          <span class="count">${rows.length}</span>
          <button class="ghost sm" data-addc="${g.id}">+ Kriterie</button>
        </header>
        <div class="cg-body">${rows.length ? rows.map(([c, i]) => critRowHtml(c, i)).join("") : `<p class="muted xs pad">Ingen kriterier i denne dimension.</p>`}</div>
      </section>`;
    }).join("")}`;
  };

  const applyFilter = () => {
    const q = filter.trim().toLowerCase();
    main.querySelectorAll(".crit-row").forEach((r) => r.classList.toggle("hidden", !!q && !r.dataset.search.includes(q)));
    main.querySelectorAll(".cgroup").forEach((g) => {
      const any = [...g.querySelectorAll(".crit-row")].some((r) => !r.classList.contains("hidden"));
      g.classList.toggle("hidden", !!q && !any);
      if (q) g.classList.remove("collapsed");
    });
  };

  const renderTab = () => {
    main.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === setupTab));
    const body = $("#tabbody");
    body.innerHTML = { help: tabHelp, meta: tabMeta, dims: tabDims, rules: tabRules, crit: tabCrit }[setupTab]();
    grow(body);
    if (setupTab === "crit") {
      applyFilter();
      $("#cfilter").oninput = (e) => { filter = e.target.value; applyFilter(); };
    }
  };

  main.oninput = (e) => {
    const el = e.target, f = el.dataset?.f;
    if (!f) return;
    const v = el.type === "checkbox" ? el.checked
      : el.dataset.numnull !== undefined ? (el.value === "" ? null : Math.max(0, num(el.value)))
      : el.dataset.num !== undefined ? Math.max(0, num(el.value)) : el.value;
    setPath(draft, f, v);
    markDirty();
    if (el.tagName === "TEXTAREA") { el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px"; }
    if (el.type === "checkbox") el.closest(".crit-row")?.classList.toggle("off", !el.checked);
  };
  main.onchange = (e) => {
    if (e.target.dataset?.rerender !== undefined) { const y = scrollY; renderTab(); scrollTo(0, y); }

  };
  main.onclick = (e) => {
    const t = e.target.closest("button, a, header[data-toggle]");
    if (!t) return;
    if (t.dataset.tab) { setupTab = t.dataset.tab; renderTab(); return; }
    if (t.dataset.jump) { collapsed.delete(t.dataset.jump); $(`#g-${t.dataset.jump}`).classList.remove("collapsed"); $(`#g-${t.dataset.jump}`).scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (t.dataset.addc !== undefined) {
      e.stopPropagation();
      const n = Math.max(0, ...draft.criteria.map((c) => Number(String(c.id).replace(/\D/g, "")) || 0)) + 1;
      draft.criteria.push({ id: `C${String(n).padStart(2, "0")}`, dimension: t.dataset.addc, name: "", LOW: "", MID: "", HIGH: "", active: true });
      collapsed.delete(t.dataset.addc);
      markDirty(); const y = scrollY; renderTab(); scrollTo(0, y);
      main.querySelector(`[data-row="${draft.criteria.length - 1}"] .cr-name`)?.focus();
      return;
    }
    if (t.dataset.delc !== undefined) {
      const c = draft.criteria[+t.dataset.delc];
      if (!confirm(`Slet kriterie ${c.id} ${c.name}?`)) return;
      draft.criteria.splice(+t.dataset.delc, 1);
      markDirty(); const y = scrollY; renderTab(); scrollTo(0, y);
      return;
    }
    if (t.dataset.toggle) {
      const g = t.dataset.toggle;
      collapsed.has(g) ? collapsed.delete(g) : collapsed.add(g);
      $(`#g-${g}`).classList.toggle("collapsed", collapsed.has(g));
      return;
    }
    if (t.id === "expandall") { collapsed.clear(); main.querySelectorAll(".cgroup").forEach((g) => g.classList.remove("collapsed")); grow(); return; }
    if (t.id === "collapseall") { groups().forEach((g) => collapsed.add(g.id)); main.querySelectorAll(".cgroup").forEach((g) => g.classList.add("collapsed")); return; }
  };

  $("#saveset").onclick = async (e) => {
    e.stopPropagation();
    draft.criteria = draft.criteria.filter((c) => String(c.id).trim());
    const ids = draft.criteria.map((c) => String(c.id).trim());
    if (new Set(ids).size !== ids.length) return toast("Kriterie-id'er skal være unikke", "err");
    settings = structuredClone(draft);
    await saveSettings();
    markDirty(false);
    toast("Opsætning gemt");
  };
  $("#reset").onclick = (e) => {
    e.stopPropagation();
    if (!confirm("Indlæs standardmodellen i formularen? Den gemmes først, når du trykker Gem.")) return;
    Object.assign(draft, { metaprompt: DEFAULT_METAPROMPT, dimensions: structuredClone(DEFAULT_DIMENSIONS), criteria: structuredClone(DEFAULT_CRITERIA), thresholds: structuredClone(DEFAULT_THRESHOLDS), defaultPrices: { ...DEFAULT_PRICES } });
    markDirty(); renderTab();
  };
  $("#resetall").onclick = async (e) => {
    e.stopPropagation();
    if (!confirm("Nulstil AL opsætning til den nye twoday-model?\n\nMetaprompt, de 7 dimensioner, de 30 BC-kriterier, tier-regler og standardpriser erstattes og gemmes med det samme. Dine projekter og afsnit røres ikke.")) return;
    settings = { version: SETTINGS_VERSION, metaprompt: DEFAULT_METAPROMPT, dimensions: structuredClone(DEFAULT_DIMENSIONS), criteria: structuredClone(DEFAULT_CRITERIA), thresholds: structuredClone(DEFAULT_THRESHOLDS), defaultPrices: { ...DEFAULT_PRICES } };
    await saveSettings();
    toast("Opsætningen er nulstillet og gemt");
    viewSetup();
  };

  renderTab();
}

// ---------- router ----------
async function route() {
  renderNav();
  if (!user) return viewLogin();
  const h = location.hash || "#/";
  if (setupDirty && h !== "#/setup") {
    if (!confirm("Du har ikke gemte ændringer i Opsætning. Forlad siden alligevel?")) { history.replaceState(null, "", "#/setup"); renderNav(); return; }
    setupDirty = false;
  }
  main.oninput = main.onchange = main.onclick = null;
  try {
    if (!settings) await loadSettings();
    let m;
    if (h === "#/setup") viewSetup();
    else if ((m = h.match(/^#\/p\/([^/]+)\/new$/))) await viewSection(m[1], null);
    else if ((m = h.match(/^#\/p\/([^/]+)\/s\/([^/]+)$/))) await viewSection(m[1], m[2]);
    else if ((m = h.match(/^#\/p\/([^/]+)$/))) await viewProject(m[1]);
    else await viewProjects();
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="card err">Fejl: ${esc(e.message)}${e.code === "permission-denied" ? "<br>Firestore afviser din bruger (${esc(user.email)}). Tjek at præcis denne e-mail står i Firestore-reglerne, og at de er publiceret." : ""}</div>`;
  }
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", route);
onAuthStateChanged(auth, (u) => { user = u; settings = u ? settings : null; route(); });
