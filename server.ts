import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const PORT = 3000;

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

const MODEL_REGISTRY: Record<string, { provider: Provider; supportsReasoningEffort?: boolean }> = {
  "gemini-2.5-flash": { provider: "gemini" },
  "gemini-2.5-pro": { provider: "gemini" },
  "gpt-6-luna": { provider: "openai", supportsReasoningEffort: true },
  "gpt-6.2-sol": { provider: "openai", supportsReasoningEffort: true },
  "gpt-6.3-astra": { provider: "openai", supportsReasoningEffort: true },
};

const VALID_REASONING_EFFORTS = new Set<ReasoningEffort>(["low", "medium", "high"]);

function isRetryableError(status: number, message: string): boolean {
  return (
    status === 503 ||
    status === 429 ||
    message.includes("503") ||
    message.toLowerCase().includes("demand") ||
    message.toLowerCase().includes("rate limit") ||
    message.toLowerCase().includes("overloaded")
  );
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
      const status = err.status || 500;
      const message = String(err.message || "");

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

async function callModel(params: {
  model: string;
  prompt: string;
  jsonMode?: boolean;
  reasoningEffort?: ReasoningEffort;
  label: string;
}): Promise<{ text: string; provider: Provider; model: string }> {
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
      const response = await ai.models.generateContent({
        model: params.model,
        contents: params.prompt,
        config: params.jsonMode ? { responseMimeType: "application/json" } : undefined,
      });
      return response.text || "";
    });

    return { text, provider: "gemini", model: params.model };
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

  const text = await withRetry(`OpenAI Responses API (${params.label})`, async () => {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${openaiKey}`,
      },
      body: JSON.stringify(body),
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
  });

  return { text, provider: "openai", model: params.model };
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: "2mb" }));

  // Report provider availability without exposing secrets
  app.get("/api/providers", (_req, res) => {
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
    });
  });

  app.post("/api/review", async (req, res) => {
    const { diffText, model, reasoningEffort } = req.body || {};

    if (typeof diffText !== "string" || !diffText.trim()) {
      return res.status(400).json({ error: "diffText is required" });
    }

    const modelToUse = typeof model === "string" && model ? model : "gemini-2.5-flash";

    try {
      const prompt = `Analyze the following code diff and provide a code review strictly in JSON format.
The JSON object must have:
- "summary": A brief overview of the changes and overall quality.
- "score": A number from -2 (reject) to +2 (approve).
- "comments": An array of objects with "file" (string), "line" (number), "comment" (string), and "severity" ("info", "warning", or "error").

Diff:
${diffText}`;

      const result = await callModel({
        model: modelToUse,
        prompt,
        jsonMode: true,
        reasoningEffort,
        label: "review",
      });

      return res.json(result);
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
