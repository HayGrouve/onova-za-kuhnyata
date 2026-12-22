import { ConvexError } from "convex/values";

// Single place to change the Gemini model used across the app.
export const GEMINI_MODEL = "gemini-3.8-flash";
// Give up on a stuck request well before the action's own time limit
const GEMINI_TIMEOUT_MS = 60_000;

export type GeminiOptions = {
  timeoutMs?: number;
  /** "low" for simple sorting: several times faster than the model's default */
  thinking?: "low" | "medium" | "high";
};

/**
 * User-written text for a prompt: a JSON literal, so quotes and new lines in a
 * recipe's title can't end the data and start an instruction. Say next to it
 * that it is data.
 */
export function asData(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

async function callGemini(
  apiKey: string,
  parts: GeminiPart[],
  { timeoutMs = GEMINI_TIMEOUT_MS, thinking }: GeminiOptions = {}
) {
  let response: Response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: "application/json",
            ...(thinking && { thinkingConfig: { thinkingLevel: thinking } }),
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
  } catch (error) {
    console.error("Gemini request failed:", error);
    throw new ConvexError("AI не отговори. Опитай пак след минута.");
  }
  if (!response.ok) {
    // The body can include quota or project details: log it, don't show it
    console.error("Gemini API Error:", response.status, await response.text());
    throw new ConvexError("AI не работи в момента. Опитай пак след минута.");
  }
  const data = await response.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text;
}

/**
 * Calls Gemini asking for a JSON response and returns the parsed value.
 * Only usable from actions (it performs a network request).
 */
export async function generateJson<T = unknown>(prompt: string, options?: GeminiOptions): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new ConvexError(
      "GEMINI_API_KEY environment variable not set. Please add it to your Convex dashboard."
    );
  }

  const text = await callGemini(apiKey, [{ text: prompt }], options);
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    console.error("Failed to parse Gemini response:", text, error);
    throw new ConvexError("Отговорът на AI не се прочете. Опитай пак.");
  }
}

export type GeminiPart =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } };

/**
 * Like `generateJson`, but accepts several parts so an image
 * can be sent alongside the prompt.
 */
export async function generateJsonFromParts<T = unknown>(
  parts: GeminiPart[]
): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new ConvexError("GEMINI_API_KEY environment variable not set.");
  }

  const text = await callGemini(apiKey, parts);
  try {
    return JSON.parse(text) as T;
  } catch {
    console.error("Failed to parse Gemini response:", text);
    throw new ConvexError("Отговорът на AI не се прочете. Опитай пак.");
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
