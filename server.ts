import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const REQUEST_TIMEOUT_MS = 45000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

type Provider = "gemini" | "openai";
type ReasoningEffort = "low" | "medium" | "high";
type DomainScope =
  | "code_review"
  | "gerrit_guide"
  | "raw_materials"
  | "industrial_supply_chain";

interface ValidatedReview {
  summary: string;
  score: number;
  comments: Array<{
    file: string;
    line: number;
    comment: string;
    severity: "info" | "warning" | "error";
  }>;
}

interface ValidatedSupplyChainResponse {
  material: string;
  region: string;
  summary: string;
  equations: Array<{
    name: string;
    formula: string;
    units: string;
    notes: string;
  }>;
  supplyChainStages: Array<{
    stage: string;
    inputs: string;
    outputs: string;
    verificationMethod: string;
  }>;
  requiredOracleInputs: string[];
  risksAndGaps: string[];
}

const MODEL_REGISTRY: Record<string, { provider: Provider; supportsReasoningEffort?: boolean }> = {
  "gemini-2.5-flash": { provider: "gemini" },
  "gemini-2.5-pro": { provider: "gemini" },
  "gpt-6-luna": { provider: "openai", supportsReasoningEffort: true },
  "gpt-6.2-sol": { provider: "openai", supportsReasoningEffort: true },
  "gpt-6.3-astra": { provider: "openai", supportsReasoningEffort: true },
};

const VALID_REASONING_EFFORTS = new Set<ReasoningEffort>(["low", "medium", "high"]);

function resolveOpenAIBaseUrl(): { url: string; isCustom: boolean } {
  const raw = (process.env.OPENAI_BASE_URL || "").trim().replace(/\/+$/, "");
  if (!raw) {
    return { url: "https://api.openai.com/v1", isCustom: false };
  }
  try {
    const parsed = new URL(raw);
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1");
    if (!isHttps && !isLocalHttp) {
      return { url: "https://api.openai.com/v1", isCustom: false };
    }
    return { url: parsed.toString().replace(/\/+$/, ""), isCustom: true };
  } catch {
    return { url: "https://api.openai.com/v1", isCustom: false };
  }
}

function isRetryableError(status: number, message: string): boolean {
  return (
    status === 503 ||
    status === 429 ||
    status === 504 ||
    message.includes("503") ||
    message.toLowerCase().includes("demand") ||
    message.toLowerCase().includes("rate limit") ||
    message.toLowerCase().includes("overloaded") ||
    message.toLowerCase().includes("timeout")
  );
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          const err: any = new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`);
          err.status = 504;
          err.code = "REQUEST_TIMEOUT";
          reject(err);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withRetry<T>(label: string, fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  let delay = 1000;
  let lastError: any = null;

  while (attempt < maxRetries) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const status = typeof err?.status === "number" ? err.status : 500;
      const message = String(err?.message || "");

      if (isRetryableError(status, message)) {
        attempt++;
        if (attempt < maxRetries) {
          console.warn(`${label} returned retryable status/error. Retrying in ${delay}ms... (Attempt ${attempt}/${maxRetries})`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          delay *= 2;
          continue;
        }
      }
      break;
    }
  }

  throw lastError;
}

function extractOpenAIOutputText(payload: any): string {
  if (typeof payload?.output_text === "string" && payload.output_text.length > 0) {
    return payload.output_text;
  }

  if (Array.isArray(payload?.output)) {
    const chunks: string[] = [];
    for (const item of payload.output) {
      if (Array.isArray(item?.content)) {
        for (const part of item.content) {
          if (typeof part?.text === "string") {
            chunks.push(part.text);
          }
        }
      }
    }
    if (chunks.length > 0) {
      return chunks.join("\n");
    }
  }

  return "";
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

function parseJsonObject(rawText: string, label: string): Record<string, any> {
  const cleaned = stripJsonFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const err: any = new Error(`Model returned malformed JSON for ${label}. Please retry or switch models.`);
    err.status = 502;
    err.code = "INVALID_MODEL_JSON";
    throw err;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    const err: any = new Error(`Model output for ${label} was not a JSON object.`);
    err.status = 502;
    err.code = "INVALID_MODEL_SCHEMA";
    throw err;
  }
  return parsed as Record<string, any>;
}

function parseAndValidateReview(rawText: string): ValidatedReview {
  const parsed = parseJsonObject(rawText, "code review");
  const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "No summary provided.";
  const rawScore = Number(parsed.score);
  const clampedScore = Number.isFinite(rawScore) ? Math.max(-2, Math.min(2, Math.round(rawScore))) : 0;

  const comments = Array.isArray(parsed.comments)
    ? parsed.comments
        .filter((item: any) => item && typeof item === "object")
        .map((item: any) => {
          const sev = String(item.severity || "info").toLowerCase();
          const normalizedSeverity: "info" | "warning" | "error" =
            sev === "error" || sev === "warning" ? sev : "info";
          const lineNum = Number(item.line);
          return {
            file: typeof item.file === "string" && item.file.trim() ? item.file.trim() : "unknown",
            line: Number.isFinite(lineNum) && lineNum >= 0 ? Math.round(lineNum) : 0,
            comment: typeof item.comment === "string" ? item.comment.trim() : "",
            severity: normalizedSeverity,
          };
        })
        .filter((c: { comment: string }) => c.comment.length > 0)
    : [];

  return { summary, score: clampedScore, comments };
}

function parseAndValidateSupplyChain(
  rawText: string,
  fallbackMaterial: string,
  fallbackRegion: string
): ValidatedSupplyChainResponse {
  const parsed = parseJsonObject(rawText, "supply chain query");
  const equations = Array.isArray(parsed.equations)
    ? parsed.equations
        .filter((e: any) => e && typeof e === "object")
        .map((e: any) => ({
          name: typeof e.name === "string" ? e.name.trim() : "Equation",
          formula: typeof e.formula === "string" ? e.formula.trim() : "",
          units: typeof e.units === "string" ? e.units.trim() : "SI / unspecified",
          notes: typeof e.notes === "string" ? e.notes.trim() : "",
        }))
        .filter((e: { formula: string }) => e.formula.length > 0)
    : [];

  const supplyChainStages = Array.isArray(parsed.supplyChainStages)
    ? parsed.supplyChainStages
        .filter((s: any) => s && typeof s === "object")
        .map((s: any) => ({
          stage: typeof s.stage === "string" ? s.stage.trim() : "Stage",
          inputs: typeof s.inputs === "string" ? s.inputs.trim() : "",
          outputs: typeof s.outputs === "string" ? s.outputs.trim() : "",
          verificationMethod: typeof s.verificationMethod === "string" ? s.verificationMethod.trim() : "",
        }))
    : [];

  const requiredOracleInputs = Array.isArray(parsed.requiredOracleInputs)
    ? parsed.requiredOracleInputs.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0)
    : [];

  const risksAndGaps = Array.isArray(parsed.risksAndGaps)
    ? parsed.risksAndGaps.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0)
    : [];

  return {
    material: typeof parsed.material === "string" && parsed.material.trim() ? parsed.material.trim() : fallbackMaterial,
    region: typeof parsed.region === "string" && parsed.region.trim() ? parsed.region.trim() : fallbackRegion,
    summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "No summary provided.",
    equations,
    supplyChainStages,
    requiredOracleInputs,
    risksAndGaps,
  };
}

async function callModel(params: {
  model: string;
  prompt: string;
  domain: DomainScope;
  jsonMode?: boolean;
  reasoningEffort?: ReasoningEffort;
  label: string;
}): Promise<{ text: string; provider: Provider; model: string; domain: DomainScope }> {
  const entry = MODEL_REGISTRY[params.model];
  if (!entry) {
    const error: any = new Error(`Unsupported model: ${params.model}`);
    error.status = 400;
    throw error;
  }

  if (entry.provider === "gemini") {
    if (!process.env.GEMINI_API_KEY) {
      const error: any = new Error("GEMINI_API_KEY is not configured in Secrets.");
      error.status = 400;
      error.code = "MISSING_API_KEY";
      throw error;
    }

    const text = await withRetry(`Gemini API (${params.label})`, async () => {
      const response = await withTimeout(
        ai.models.generateContent({
          model: params.model,
          contents: params.prompt,
          config: params.jsonMode ? { responseMimeType: "application/json" } : undefined,
        }),
        REQUEST_TIMEOUT_MS,
        `Gemini API (${params.label})`
      );
      return response.text || "";
    });

    if (!text.trim()) {
      const err: any = new Error("Gemini returned an empty response.");
      err.status = 502;
      err.code = "EMPTY_RESPONSE";
      throw err;
    }

    return { text, provider: "gemini", model: params.model, domain: params.domain };
  }

  const openaiKey = process.env.OPENAI_API_KEY;
  if (!openaiKey) {
    const error: any = new Error(
      "OPENAI_API_KEY is not configured. Add OPENAI_API_KEY in Secrets to use OpenAI GPT-6 models, or switch back to Gemini."
    );
    error.status = 400;
    error.code = "MISSING_OPENAI_KEY";
    throw error;
  }

  const effort: ReasoningEffort =
    params.reasoningEffort && VALID_REASONING_EFFORTS.has(params.reasoningEffort)
      ? params.reasoningEffort
      : "medium";

  const body: Record<string, any> = {
    model: params.model,
    input: params.prompt,
  };

  if (entry.supportsReasoningEffort) {
    body.reasoning = { effort };
  }

  if (params.jsonMode) {
    body.text = { format: { type: "json_object" } };
  }

  const { url: baseUrl } = resolveOpenAIBaseUrl();

  const text = await withRetry(`OpenAI Responses API (${params.label})`, async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${baseUrl}/responses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      let data: any = {};
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        data = await response.json();
      } else {
        const raw = await response.text();
        if (!response.ok) {
          const err: any = new Error(`OpenAI API returned HTTP ${response.status}: ${raw.slice(0, 200)}`);
          err.status = response.status;
          throw err;
        }
      }

      if (!response.ok) {
        const message = data?.error?.message || `OpenAI API returned HTTP ${response.status}`;
        const err: any = new Error(message);
        err.status = response.status;
        err.code = data?.error?.code;
        throw err;
      }

      return extractOpenAIOutputText(data);
    } catch (err: any) {
      if (err?.name === "AbortError") {
        const timeoutErr: any = new Error(
          `OpenAI API (${params.label}) timed out after ${Math.round(REQUEST_TIMEOUT_MS / 1000)}s.`
        );
        timeoutErr.status = 504;
        timeoutErr.code = "REQUEST_TIMEOUT";
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  });

  if (!text.trim()) {
    const err: any = new Error("OpenAI returned an empty response.");
    err.status = 502;
    err.code = "EMPTY_RESPONSE";
    throw err;
  }

  return { text, provider: "openai", model: params.model, domain: params.domain };
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: "2mb" }));

  // Report provider availability and supported isolated domains without exposing secrets
  app.get("/api/providers", (_req, res) => {
    const { isCustom } = resolveOpenAIBaseUrl();
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
      openaiBaseUrlCustom: isCustom,
      domains: ["code_review", "gerrit_guide", "raw_materials", "industrial_supply_chain"],
    });
  });

  // Honest integration status matrix (boolean presence only — never exposes secret values)
  app.get("/api/integrations", (_req, res) => {
    res.json({
      providers: [
        { id: "gemini", label: "Google Gemini API", domain: "ai_models", configured: Boolean(process.env.GEMINI_API_KEY) },
        { id: "openai", label: "OpenAI GPT-6 (Responses API)", domain: "ai_models", configured: Boolean(process.env.OPENAI_API_KEY) },
        { id: "cesium_ion", label: "Cesium ion", domain: "geospatial", configured: Boolean(process.env.CESIUM_ION_TOKEN) },
        { id: "coinmarketcap", label: "CoinMarketCap API", domain: "market_data", configured: Boolean(process.env.CMC_API_KEY) },
      ],
      externalNotConnected: [
        { id: "github_gitlab", label: "GitHub / GitLab Pipelines", domain: "source_control" },
        { id: "solana_dex", label: "Solana / Raydium / DexScreener / Solscan", domain: "blockchain_markets" },
        { id: "cloudflare_workers", label: "Cloudflare Workers Agents", domain: "edge_runtime" },
        { id: "zkp_zerotrust", label: "ZKP Verifier & Keys / Zero Trust", domain: "security_crypto" },
      ],
    });
  });

  // Server-side Cesium ion token verification endpoint (uses env secret only — never hardcoded)
  app.get("/api/cesium/assets", async (_req, res) => {
    const token = (process.env.CESIUM_ION_TOKEN || "").trim();
    if (!token) {
      return res.status(400).json({
        error: "CESIUM_ION_TOKEN is not configured in Secrets. Store your token there (never in source code).",
        code: "MISSING_CESIUM_TOKEN",
      });
    }

    try {
      const response = await withTimeout(
        fetch("https://api.cesium.com/v1/assets", {
          headers: { Authorization: `Bearer ${token}` },
        }),
        15000,
        "Cesium ion API"
      );

      if (!response.ok) {
        return res.status(response.status).json({
          error: `Cesium ion API returned HTTP ${response.status}. Verify or rotate CESIUM_ION_TOKEN.`,
          status: response.status,
        });
      }

      const data: any = await response.json();
      const items = Array.isArray(data?.items)
        ? data.items.map((item: any) => ({
            id: item.id,
            name: item.name,
            type: item.type,
            status: item.status,
            dateAdded: item.dateAdded,
          }))
        : [];

      return res.json({
        domain: "geospatial_cesium",
        count: items.length,
        items,
      });
    } catch (err: any) {
      const status = typeof err?.status === "number" ? err.status : 502;
      return res.status(status).json({
        error: err?.message || "Failed to contact Cesium ion API.",
      });
    }
  });

  // Isolated server-side CoinMarketCap proxy (never exposes CMC_API_KEY to browser)
  app.get("/api/market/quote", async (req, res) => {
    const apiKey = (process.env.CMC_API_KEY || "").trim();
    if (!apiKey) {
      return res.status(400).json({
        error: "CMC_API_KEY is not configured in Secrets. Add it there (never hardcode keys in source code).",
        code: "MISSING_CMC_API_KEY",
      });
    }

    const rawSymbol = typeof req.query.symbol === "string" ? req.query.symbol.trim().toUpperCase() : "SOL";
    if (!/^[A-Z0-9]{1,12}$/.test(rawSymbol)) {
      return res.status(400).json({
        error: "Invalid symbol format. Use 1–12 alphanumeric characters (e.g., SOL, ETH, BTC).",
      });
    }

    try {
      const url = new URL("https://pro-api.coinmarketcap.com/v2/cryptocurrency/quotes/latest");
      url.searchParams.set("symbol", rawSymbol);
      url.searchParams.set("convert", "USD");

      const response = await withTimeout(
        fetch(url.toString(), {
          headers: {
            "X-CMC_PRO_API_KEY": apiKey,
            Accept: "application/json",
          },
        }),
        15000,
        "CoinMarketCap API"
      );

      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        return res.status(response.status).json({
          error: data?.status?.error_message || `CoinMarketCap API returned HTTP ${response.status}.`,
          status: response.status,
        });
      }

      const entries = Array.isArray(data?.data?.[rawSymbol]) ? data.data[rawSymbol] : [];
      const first = entries[0];
      if (!first) {
        return res.status(404).json({
          error: `No market quote returned for symbol "${rawSymbol}".`,
        });
      }

      const usd = first?.quote?.USD || {};
      return res.json({
        domain: "market_data",
        provider: "coinmarketcap",
        symbol: rawSymbol,
        name: first.name,
        priceUsd: typeof usd.price === "number" ? usd.price : null,
        percentChange24h: typeof usd.percent_change_24h === "number" ? usd.percent_change_24h : null,
        volume24h: typeof usd.volume_24h === "number" ? usd.volume_24h : null,
        marketCapUsd: typeof usd.market_cap === "number" ? usd.market_cap : null,
        lastUpdated: usd.last_updated || null,
      });
    } catch (err: any) {
      const status = typeof err?.status === "number" ? err.status : 502;
      return res.status(status).json({
        error: err?.message || "Failed to contact CoinMarketCap API.",
      });
    }
  });

  app.post("/api/review", async (req, res) => {
    const { diffText, model, reasoningEffort } = req.body || {};

    if (typeof diffText !== "string" || !diffText.trim()) {
      return res.status(400).json({ error: "diffText is required" });
    }

    const modelToUse = typeof model === "string" && model ? model : "gemini-2.5-flash";

    try {
      const prompt = `Analyze the following code diff strictly as a Gerrit code review.
Do not mix in unrelated domains or invent files not present in the diff.
Return strictly a valid JSON object with:
- "summary": A brief overview of the changes and overall quality.
- "score": An integer from -2 (reject) to +2 (approve).
- "comments": An array of objects with "file" (string), "line" (number), "comment" (string), and "severity" ("info", "warning", or "error").

Diff:
${diffText}`;

      const result = await callModel({
        model: modelToUse,
        prompt,
        domain: "code_review",
        jsonMode: true,
        reasoningEffort,
        label: "review",
      });

      const validatedReview = parseAndValidateReview(result.text);

      return res.json({
        domain: result.domain,
        provider: result.provider,
        model: result.model,
        text: JSON.stringify(validatedReview),
        review: validatedReview,
      });
    } catch (err: any) {
      console.error("AI API Error during review:", err);
      const status = typeof err?.status === "number" ? err.status : 500;
      return res.status(status).json({
        error: err?.message || "An error occurred while running the code review.",
        status,
        code: err?.code,
      });
    }
  });

  app.post("/api/explain", async (req, res) => {
    const { topic, model, reasoningEffort } = req.body || {};

    if (typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({ error: "topic is required" });
    }

    const modelToUse = typeof model === "string" && model ? model : "gemini-2.5-flash";

    try {
      const prompt = `You are an expert Gerrit and Git system administrator. Explain the following Gerrit concept/workflow in a highly educational, clear, and action-oriented manner:

Topic: ${topic}

Please structure your response with:
- A clear, conceptual explanation of "why" it exists and "how" it differs from standard raw Git.
- Exact step-by-step terminal commands (e.g., git push, git commit --amend) wrapped in clean markdown code blocks.
- Professional best practices to avoid common review bottlenecks or merge conflicts in Gerrit.

Maintain a concise, polished tone with nice formatting. Use headings, lists, and code snippets.`;

      const result = await callModel({
        model: modelToUse,
        prompt,
        domain: "gerrit_guide",
        jsonMode: false,
        reasoningEffort,
        label: "explain",
      });

      return res.json(result);
    } catch (err: any) {
      console.error("AI API Error during explanation:", err);
      const status = typeof err?.status === "number" ? err.status : 500;
      return res.status(status).json({
        error: err?.message || "An error occurred while generating the explanation.",
        status,
        code: err?.code,
      });
    }
  });

  // Strictly isolated industrial raw-materials & equations narrative endpoint
  app.post("/api/materials", async (req, res) => {
    const { query, materialContext, model, reasoningEffort } = req.body || {};

    if (typeof query !== "string" || !query.trim()) {
      return res.status(400).json({ error: "query is required" });
    }

    const modelToUse = typeof model === "string" && model ? model : "gemini-2.5-flash";
    const contextText = typeof materialContext === "string" ? materialContext.trim().slice(0, 8000) : "";

    try {
      const prompt = `You are an industrial raw materials, metallurgy, chemistry, and process engineering research analyst.
Scope isolation rules:
- Focus exclusively on raw materials, physical/chemical properties, stoichiometry, process equations, balance calculations, and investigative verification methods.
- Do NOT mix in blockchain token prices, Solana/DEX trading data, software diffs, or hardware inventory records.
- Respond in the same language as the user's question.
- Never fabricate laboratory assay certificates, supplier signatures, or verified experimental measurements. Label any illustrative numbers explicitly as illustrative assumptions.

Material / Lab Context (user-provided, unverified):
${contextText || "None provided."}

Research Question:
${query.trim()}

Structure your response clearly with:
1. Direct Technical Answer & Material Classification
2. Governing Equations & Unit Definitions (write formulas clearly in code/plain math blocks with SI or industrial units)
3. Step-by-Step Calculation or Verification Method
4. Assumptions, Tolerances & Required Lab Evidence (e.g., XRF, ICP-MS, XRD, ASTM/ISO test methods)`;

      const result = await callModel({
        model: modelToUse,
        prompt,
        domain: "raw_materials",
        jsonMode: false,
        reasoningEffort,
        label: "materials",
      });

      return res.json({
        ...result,
        verificationStatus: "unverified_ai_draft",
      });
    } catch (err: any) {
      console.error("AI API Error during raw materials analysis:", err);
      const status = typeof err?.status === "number" ? err.status : 500;
      return res.status(status).json({
        error: err?.message || "An error occurred while analyzing the raw materials query.",
        status,
        code: err?.code,
      });
    }
  });

  // Model-agnostic structured API for raw material equations + industrial supply chain data
  app.post("/api/supply-chain", async (req, res) => {
    const { material, region, query, model, reasoningEffort } = req.body || {};

    if (typeof material !== "string" || !material.trim()) {
      return res.status(400).json({ error: "material is required" });
    }

    const cleanMaterial = material.trim().slice(0, 200);
    const cleanRegion = typeof region === "string" && region.trim() ? region.trim().slice(0, 200) : "Global / unspecified";
    const cleanQuery = typeof query === "string" ? query.trim().slice(0, 4000) : "";
    const modelToUse = typeof model === "string" && model ? model : "gemini-2.5-flash";

    try {
      const prompt = `You are an industrial raw materials and supply-chain engineering analyst.
Strict domain isolation:
- Return ONLY structured technical supply-chain stages, governing process equations, required external oracle/lab inputs, and verifiable risk gaps.
- Do NOT mix in cryptocurrency/DEX/Solana trading metrics, Gerrit diffs, or fabricated supplier certificates.
- Never fabricate live prices, assay certificates, or verified shipment IDs.

Material: ${cleanMaterial}
Target Region / Corridor: ${cleanRegion}
Specific Question: ${cleanQuery || "Provide key governing equations, industrial supply-chain stages, and verification requirements."}

Return strictly a valid JSON object matching this exact schema:
{
  "material": "string",
  "region": "string",
  "summary": "string",
  "equations": [
    { "name": "string", "formula": "string", "units": "string", "notes": "string" }
  ],
  "supplyChainStages": [
    { "stage": "string", "inputs": "string", "outputs": "string", "verificationMethod": "string" }
  ],
  "requiredOracleInputs": ["string"],
  "risksAndGaps": ["string"]
}`;

      const result = await callModel({
        model: modelToUse,
        prompt,
        domain: "industrial_supply_chain",
        jsonMode: true,
        reasoningEffort,
        label: "supply-chain",
      });

      const validated = parseAndValidateSupplyChain(result.text, cleanMaterial, cleanRegion);

      return res.json({
        domain: result.domain,
        provider: result.provider,
        model: result.model,
        verificationStatus: "unverified_ai_draft",
        data: validated,
      });
    } catch (err: any) {
      console.error("AI API Error during supply chain query:", err);
      const status = typeof err?.status === "number" ? err.status : 500;
      return res.status(status).json({
        error: err?.message || "An error occurred while querying industrial supply chain data.",
        status,
        code: err?.code,
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
