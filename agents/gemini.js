import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
// Back-up model with its own (separate) free quota. Used for a minute after the main model says "rate limit".
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
// Free plan allows only a few requests per minute, so we space requests out a little.
const RPM = Number(process.env.GEMINI_RPM) || 12;
let ai = null;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- simple pacer: at most RPM requests start per minute ---
let nextSlot = 0;
async function takeSlot() {
  const gap = Math.ceil(60000 / RPM);
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + gap;
  if (at > now) await wait(at - now);
}

let mainBusyUntil = 0;     // while in the future, use the back-up model
let fallbackBroken = false; // back-up model missing / not allowed: stop trying it

function pickModel() {
  return (!fallbackBroken && FALLBACK_MODEL && Date.now() < mainBusyUntil) ? FALLBACK_MODEL : MODEL;
}

// Google often says how long to wait ("retry in 23.4s" or retryDelay "23s").
function suggestedWaitSeconds(error) {
  const text = `${error?.message || ''}`;
  const m = text.match(/retry in ([\d.]+)s/i) || text.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
  return m ? Math.min(60, Math.ceil(Number(m[1])) + 1) : null;
}

function isNotFound(error) {
  const text = `${error?.status || ''} ${error?.message || ''}`;
  return /404|NOT_FOUND|not found|not supported|PERMISSION_DENIED|403/i.test(text);
}

function isRateLimit(error) {
  const text = `${error?.status || ''} ${error?.code || ''} ${error?.message || ''}`;
  return /429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(text);
}

function isTemporary(error) {
  const text = `${error?.status || ''} ${error?.message || ''}`;
  return /500|502|503|504|UNAVAILABLE|overloaded|timeout|ECONNRESET|fetch failed/i.test(text);
}

/**
 * Ask Gemini for structured JSON (responseSchema).
 * - Spaces requests out so the free plan's per-minute limit is not hit as often.
 * - On a rate limit, switches to a back-up model straight away; if that is busy too, waits as long as Google asks.
 * - Retries when Gemini is briefly unavailable (5xx) or the reply is not valid JSON.
 * - onRetry(message) lets the caller show "waiting…" messages in the agent activity log.
 * Images are objects with { mimeType, data } (data = base64).
 */
export async function askGemini({ prompt, images = [], schema, onRetry = () => {} }) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  if (!ai) ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const parts = [{ text: prompt }];
  for (const image of images) {
    if (image?.data) parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
  }

  const maxAttempts = 6;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const model = pickModel();
    try {
      await takeSlot();
      const response = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
          ...(schema ? { responseSchema: schema } : {}),
        },
      });
      const text = response.text?.trim();
      if (!text) throw new Error('Empty Gemini response');
      return JSON.parse(text);
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) break;
      if (model === FALLBACK_MODEL && model !== MODEL && (isNotFound(error) || (!isRateLimit(error) && !isTemporary(error) && !(error instanceof SyntaxError)))) {
        fallbackBroken = true; // back-up model not available on this key: go back to the main one
        continue;
      }
      if (isRateLimit(error)) {
        if (model === MODEL && !fallbackBroken && FALLBACK_MODEL && FALLBACK_MODEL !== MODEL) {
          mainBusyUntil = Date.now() + 60000;
          onRetry('Gemini\'s free plan is busy. Switching to the back-up model (Flash-Lite) and carrying on…');
          continue;
        }
        const seconds = suggestedWaitSeconds(error) || Math.min(60, 15 * attempt);
        onRetry(`Gemini's free plan allows only a few requests per minute. Waiting ${seconds} seconds, then carrying on…`);
        await wait(seconds * 1000);
      } else if (isTemporary(error)) {
        onRetry('Gemini did not answer properly. Trying again…');
        await wait(2000 * attempt);
      } else if (error instanceof SyntaxError || /Empty Gemini response/.test(error.message)) {
        onRetry('The answer came back messy. Asking again…');
      } else {
        break; // e.g. wrong API key: no point retrying
      }
    }
  }
  throw new Error(`Gemini failed: ${lastError?.message || 'unknown error'}`);
}
