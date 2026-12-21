// Netlify Edge Function: /api/analyze
// Tjekker Firebase-login og streamer svaret fra sprogmodellen tilbage som ren tekst.
// Edge functions må køre længe, så længe de streamer – derfor ingen timeout ved lange analyser.
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const env = (k, d = "") => Netlify.env.get(k) ?? d;

// Fast skema for svaret (bruges når modellen kaldes med værktøj), så JSON altid følger samme struktur.
const STR = { type: "string" };
const STRS = { type: "array", items: STR };
const SCHEMA = {
  type: "object",
  required: ["summary", "stories", "openQuestions"],
  properties: {
    summary: STR,
    stories: {
      type: "array",
      items: {
        type: "object",
        required: ["title", "bundle", "bundleItems", "asA", "iWant", "soThat", "acceptanceCriteria", "bcFit", "standardFeatures", "bcStandard", "bcGap", "objects", "criteria", "reason", "assumptions", "tasks"],
        properties: {
          title: STR, bundle: { type: "boolean" }, bundleItems: { type: "array", items: { type: "object", required: ["feature", "setup"], properties: { feature: STR, setup: STR } } }, asA: STR, iWant: STR, soThat: STR,
          acceptanceCriteria: STRS,
          bcFit: { type: "string", enum: ["Standard", "Konfiguration", "Tilpasning", "Ny udvikling"] },
          standardFeatures: STRS,
          bcStandard: STR,
          bcGap: STR,
          objects: STRS,
          criteria: {
            type: "array",
            items: { type: "object", required: ["id", "level", "note"], properties: { id: STR, level: { type: "string", enum: ["LOW", "MID", "HIGH"] }, note: STR } },
          },
          reason: STR,
          assumptions: STRS,
          tasks: {
            type: "array",
            items: { type: "object", required: ["task", "type", "who", "humanInLoop"], properties: {
              task: STR, type: { type: "string", enum: ["Opsætning", "Udvikling", "Data", "Test", "Dokumentation", "Afklaring"] },
              who: { type: "string", enum: ["Agent", "Agent + review", "Menneske"] }, humanInLoop: STR } },
          },
        },
      },
    },
    openQuestions: STRS,
  },
};

export default async (req) => {
  try {
    return await handle(req);
  } catch (e) {
    return new Response(`Serverfejl i analyze: ${e?.message || e}`, { status: 500 });
  }
};

async function handle(req) {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  // 1) Login-tjek
  const fbProject = env("FIREBASE_PROJECT_ID", "new-price-model");
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let email = "";
  try {
    const { payload } = await jwtVerify(token, JWKS, { issuer: `https://securetoken.google.com/${fbProject}`, audience: fbProject });
    email = String(payload.email || "").toLowerCase();
  } catch {
    return new Response("Ikke logget ind", { status: 401 });
  }
  const allowed = env("ALLOWED_EMAILS").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(email)) return new Response("Brugeren har ikke adgang", { status: 403 });

  // 2) Kald sprogmodellen
  const { system, user } = await req.json();
  if (!system || !user) return new Response("Mangler prompt", { status: 400 });

  // Vælg den udbyder, der faktisk har en nøgle. LLM_PROVIDER bruges kun, hvis dens nøgle findes.
  const keys = { anthropic: env("ANTHROPIC_API_KEY"), azure: env("AZURE_OPENAI_API_KEY"), openai: env("OPENAI_API_KEY") };
  let provider = env("LLM_PROVIDER", "anthropic").toLowerCase();
  if (!keys[provider]) provider = ["anthropic", "azure", "openai"].find((p) => keys[p]) || provider;
  const maxTokens = Number(env("LLM_MAX_TOKENS", "32000"));
  const temp = env("LLM_TEMPERATURE");
  let url, headers, body, model, kind;

  if (provider === "anthropic") {
    kind = "anthropic";
    model = env("ANTHROPIC_MODEL", "claude-sonnet-5-5");
    url = "https://api.anthropic.com/v1/messages";
    headers = { "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01", "content-type": "application/json" };
    const useTools = env("ANTHROPIC_USE_TOOLS") === "1";
    body = { model, max_tokens: maxTokens, stream: true, system, messages: [{ role: "user", content: user }] };
    if (useTools) {
      body.system = `${system}\n\nAFLEVERING: Kald værktøjet submit_breakdown præcis én gang med hele resultatet.`;
      body.tools = [{ name: "submit_breakdown", description: "Returnér nedbrydningen af afsnittet i user stories.", input_schema: SCHEMA }];
      body.tool_choice = { type: "auto" };
    }
    if (temp) body.temperature = Number(temp);
  } else {
    kind = "openai";
    const messages = [{ role: "system", content: system }, { role: "user", content: user }];
    if (provider === "openai") {
      model = env("OPENAI_MODEL", "gpt-4.1");
      url = "https://api.openai.com/v1/chat/completions";
      headers = { Authorization: `Bearer ${env("OPENAI_API_KEY")}`, "content-type": "application/json" };
      body = { model, messages, stream: true, max_completion_tokens: maxTokens, response_format: { type: "json_object" } };
    } else {
      model = env("AZURE_OPENAI_DEPLOYMENT");
      const ep = env("AZURE_OPENAI_ENDPOINT").replace(/\/+$/, "");
      url = `${ep}/openai/deployments/${model}/chat/completions?api-version=${env("AZURE_OPENAI_API_VERSION", "2024-10-21")}`;
      headers = { "api-key": env("AZURE_OPENAI_API_KEY"), "content-type": "application/json" };
      body = { messages, stream: true, max_completion_tokens: maxTokens, response_format: { type: "json_object" } };
    }
    if (temp) body.temperature = Number(temp);
  }

  const missing = [];
  if (provider === "anthropic" && !env("ANTHROPIC_API_KEY")) missing.push("ANTHROPIC_API_KEY");
  if (provider === "openai" && !env("OPENAI_API_KEY")) missing.push("OPENAI_API_KEY");
  if (provider === "azure") {
    if (!env("AZURE_OPENAI_API_KEY")) missing.push("AZURE_OPENAI_API_KEY");
    if (!/^https:\/\/[^/]+/.test(env("AZURE_OPENAI_ENDPOINT")) || env("AZURE_OPENAI_ENDPOINT").includes("DIT-RESSOURCENAVN")) missing.push("AZURE_OPENAI_ENDPOINT");
    if (!env("AZURE_OPENAI_DEPLOYMENT")) missing.push("AZURE_OPENAI_DEPLOYMENT");
  }
  if (!["azure", "openai", "anthropic"].includes(provider)) missing.push(`LLM_PROVIDER (ukendt værdi "${provider}")`);
  if (missing.length) return new Response(`LLM_PROVIDER=${provider}, men disse variabler mangler eller er ugyldige i Netlify: ${missing.join(", ")}`, { status: 500 });

  let upstream;
  try {
    upstream = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  } catch (e) {
    return new Response(`Kunne ikke kontakte ${provider} (${url.split("?")[0]}): ${e.message}`, { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    return new Response(`Fejl fra ${provider}: ${upstream.status} ${await upstream.text()}`, { status: 502 });
  }

  // 3) Oversæt SSE-strømmen til ren tekst.
  //    \u0002 = modellen tænker (ét tegn pr. tænke-bid), \u0003 = heartbeat. Klienten fjerner begge før parsing.
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const THINK = enc.encode("\u0002"), BEAT = enc.encode("\u0003");
  let buf = "";
  const handleLine = (line, push) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let j; try { j = JSON.parse(data); } catch { return; }
    if (kind === "anthropic") {
      const d = j.delta || {};
      if (j.type === "content_block_delta" && d.partial_json) push(enc.encode(d.partial_json));
      else if (j.type === "content_block_delta" && d.text) push(enc.encode(d.text));
      else if (j.type === "content_block_delta" && (d.thinking || d.type === "thinking_delta" || d.type === "signature_delta")) push(THINK);
      else if (j.type === "content_block_start" && j.content_block?.type?.includes("thinking")) push(THINK);
      else if (j.type === "message_delta" && d.stop_reason === "max_tokens") push(enc.encode("\n[[TRUNCATED]]"));
      else if (j.type === "error") push(enc.encode(`\n[[ERROR]]${j.error?.message || "ukendt fejl"}`));
    } else {
      const t = j.choices?.[0]?.delta?.content;
      if (t) push(enc.encode(t));
      else if (j.choices?.[0]?.delta?.reasoning_content) push(THINK);
      if (j.choices?.[0]?.finish_reason === "length") push(enc.encode("\n[[TRUNCATED]]"));
      if (j.error) push(enc.encode(`\n[[ERROR]]${j.error.message || "ukendt fejl"}`));
    }
  };

  const reader = upstream.body.getReader();
  let beat;
  const stream = new ReadableStream({
    start(ctrl) {
      const push = (b) => { try { ctrl.enqueue(b); } catch { /* lukket */ } };
      push(BEAT);
      beat = setInterval(() => push(BEAT), 5000); // holder forbindelsen i live, mens modellen tænker
      (async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop();
            for (const line of lines) handleLine(line, push);
          }
          if (buf) handleLine(buf, push);
        } catch (e) {
          push(enc.encode(`\n[[ERROR]]Forbindelsen til ${provider} blev afbrudt: ${e.message}`));
        } finally {
          clearInterval(beat);
          try { ctrl.close(); } catch { /* allerede lukket */ }
        }
      })();
    },
    cancel() { clearInterval(beat); reader.cancel().catch(() => {}); },
  });

  return new Response(stream, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-llm-model": `${provider}:${model}` },
  });
};

export const config = { path: "/api/analyze" };
