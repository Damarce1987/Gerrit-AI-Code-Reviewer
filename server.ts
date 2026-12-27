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
      'User-Agent': 'aistudio-build',
    }
  }
});

async function startServer() {
  const app = express();

  app.use(express.json());

  // API routes FIRST
  app.post("/api/review", async (req, res) => {
    const { diffText, model } = req.body;

    if (!diffText) {
      return res.status(400).json({ error: "diffText is required" });
    }

    const modelToUse = model || "gemini-2.5-flash";

    const maxRetries = 3;
    let attempt = 0;
    let delay = 1000; // ms
    let lastError: any = null;

    while (attempt < maxRetries) {
      try {
        const response = await ai.models.generateContent({
          model: modelToUse,
          contents: `Analyze the following code diff and provide a code review in JSON format. 
          The JSON should have:
          - "summary": A brief overview of the changes and overall quality.
          - "score": A number from -2 (reject) to +2 (approve).
          - "comments": An array of objects with "file", "line", "comment", and "severity" (info, warning, error).

          Diff:
          ${diffText}`,
          config: {
            responseMimeType: "application/json",
          }
        });

        const text = response.text;
        return res.json({ text });
      } catch (err: any) {
        lastError = err;
        const status = err.status || 500;
        
        // If it is 503 (Unavailable) or 429 (Rate limit), retry with exponential backoff
        if (status === 503 || status === 429 || (err.message && (err.message.includes('503') || err.message.toLowerCase().includes('demand')))) {
          attempt++;
          if (attempt < maxRetries) {
            console.warn(`Gemini API returned retryable status/error. Retrying in ${delay}ms... (Attempt ${attempt}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, delay));
            delay *= 2; // exponential backoff
            continue;
          }
        }
        break;
      }
    }

    console.error("Gemini API Error after retries:", lastError);
    res.status(lastError.status || 500).json({ 
      error: lastError.message || "An error occurred while calling the Gemini API",
      status: lastError.status,
      code: lastError.code
    });
  });

  app.post("/api/explain", async (req, res) => {
    const { topic, model } = req.body;

    if (!topic) {
      return res.status(400).json({ error: "topic is required" });
    }

    const modelToUse = model || "gemini-2.5-flash";

    const maxRetries = 3;
    let attempt = 0;
    let delay = 1000;
    let lastError: any = null;

    while (attempt < maxRetries) {
      try {
        const response = await ai.models.generateContent({
          model: modelToUse,
          contents: `You are an expert Gerrit and Git system administrator. Explain the following Gerrit concept/workflow in a highly educational, clear, and action-oriented manner:
          
          Topic: ${topic}

          Please structure your response with:
          - A clear, conceptual explanation of "why" it exists and "how" it differs from standard raw Git.
          - Exact step-by-step terminal commands (e.g., git push, git commit --amend) wrapped in clean markdown code blocks.
          - Professional best practices to avoid common review bottlenecks or merge conflicts in Gerrit.
          
          Maintain a concise, polished tone with nice formatting. Use headings, lists, and code snippets.`,
        });

        const text = response.text;
        return res.json({ text });
      } catch (err: any) {
        lastError = err;
        const status = err.status || 500;
        
        if (status === 503 || status === 429 || (err.message && (err.message.includes('503') || err.message.toLowerCase().includes('demand')))) {
          attempt++;
          if (attempt < maxRetries) {
            console.warn(`Gemini API returned retryable status/error on explanation. Retrying in ${delay}ms... (Attempt ${attempt}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, delay));
            delay *= 2;
            continue;
          }
        }
        break;
      }
    }

    console.error("Gemini API Error for explanation after retries:", lastError);
    res.status(lastError.status || 500).json({ 
      error: lastError.message || "An error occurred while calling the Gemini API",
      status: lastError.status,
      code: lastError.code
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
