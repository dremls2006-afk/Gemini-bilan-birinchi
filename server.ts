import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

interface TtsItemInput {
  english: string;
  uzbek?: string;
}

interface TtsRequestBody {
  items?: TtsItemInput[];
  includeUzbek?: boolean;
  voiceName?: string;
}

interface TtsTextRequestBody {
  text?: string;
  voiceName?: string;
}

interface TranslateRequestBody {
  text?: string;
  texts?: string[];
}

const ALLOWED_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeText(value: unknown, maxLength = 250): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

async function generateTtsAudio(
  ai: GoogleGenAI,
  scriptText: string,
  styleInstruction: string,
  voiceName: string,
  maxRetries = 2
): Promise<Buffer> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: scriptText,
                speechMetadata: {
                  style: styleInstruction,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        throw new Error('Speech synthesis returned an empty audio payload.');
      }

      return Buffer.from(base64Audio, 'base64');
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const isRetryable =
        /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED/i.test(
          message
        );
      if (!isRetryable || attempt === maxRetries) {
        throw error;
      }
      const delayMs = 700 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}

function mapGeminiErrorStatus(message: string): number {
  if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(message)) return 403;
  if (/429|RESOURCE_EXHAUSTED/i.test(message)) return 429;
  if (/400|INVALID_ARGUMENT/i.test(message)) return 400;
  return 502;
}

async function generateTextWithRetry(
  ai: GoogleGenAI,
  contents: string,
  config: Record<string, unknown>
): Promise<string> {
  const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: unknown;

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const modelConfig =
          model === 'gemini-3.1-flash-lite'
            ? { ...config, thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
            : config;
        const response = await ai.models.generateContent({
          model,
          contents,
          config: modelConfig,
        });
        return (response.text ?? '').trim();
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        const isTransient = /429|500|502|503|504|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(
          message
        );
        if (!isTransient) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Translate English word(s) or sentences to natural Uzbek
  app.post('/api/translate', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as TranslateRequestBody;

    // Support either single string { text } or array { texts }
    if (Array.isArray(body.texts)) {
      const cleaned = body.texts
        .map((t) => sanitizeText(t, 600))
        .filter((t) => t.length > 0)
        .slice(0, 60);

      if (cleaned.length === 0) {
        res.status(400).json({ error: 'Provide at least one non-empty text to translate.' });
        return;
      }

      try {
        const rawText = await generateTextWithRetry(
          ai,
          `Translate each English item in this JSON array into clear, natural Uzbek (Latin script). Return ONLY a JSON array of Uzbek strings in the exact same order and length.\n\nInput:\n${JSON.stringify(cleaned)}`,
          {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          }
        );

        const parsed = JSON.parse(rawText || '[]');
        if (!Array.isArray(parsed)) {
          throw new Error('Translation response was not an array.');
        }
        res.json({ translations: parsed.map((s) => String(s ?? '').trim()) });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to translate texts.';
        res.status(mapGeminiErrorStatus(message)).json({ error: message });
      }
      return;
    }

    const text = sanitizeText(body.text, 500);
    if (!text) {
      res.status(400).json({ error: 'English text is required for translation.' });
      return;
    }

    try {
      const rawText = await generateTextWithRetry(
        ai,
        `Translate the following English word, phrase, or sentence into concise, natural Uzbek (Latin script). Return ONLY the Uzbek translation text with no quotes, explanations, or extra punctuation.\n\nEnglish: ${text}`,
        {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        }
      );

      const translation = rawText.replace(/^["']|["']$/g, '');
      if (!translation) {
        throw new Error('Empty translation returned.');
      }

      res.json({ translation });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to translate to Uzbek.';
      res.status(mapGeminiErrorStatus(message)).json({ error: message });
    }
  });

  // Bilingual (English + Uzbek) or English-only vocabulary TTS
  app.post('/api/tts', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets to generate Uzbek & downloadable audio.',
      });
      return;
    }

    const body = (req.body || {}) as TtsRequestBody;
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const includeUzbek = body.includeUzbek !== false;
    const requestedVoice = typeof body.voiceName === 'string' ? body.voiceName : 'Kore';
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

    if (rawItems.length === 0 || rawItems.length > 15) {
      res.status(400).json({
        error: 'Request must contain between 1 and 15 vocabulary items per batch.',
      });
      return;
    }

    const sanitizedItems = rawItems
      .map((item) => ({
        english: sanitizeText(item?.english, 200),
        uzbek: sanitizeText(item?.uzbek, 250),
      }))
      .filter((item) => item.english.length > 0);

    if (sanitizedItems.length === 0) {
      res.status(400).json({
        error: 'At least one valid English word is required.',
      });
      return;
    }

    const lines = sanitizedItems.map((item) => {
      if (includeUzbek && item.uzbek) {
        return `${item.english}. ... ${item.uzbek}.`;
      }
      return `${item.english}.`;
    });

    const scriptText = lines.join('\n\n');
    const styleInstruction = includeUzbek
      ? 'Clear bilingual English and Uzbek vocabulary teacher. Speak the first phrase in natural American English, pause briefly, then speak the second phrase in natural Uzbek pronunciation, pausing cleanly before the next pair.'
      : 'Clear American English pronunciation instructor. Speak each English word or phrase distinctly with a natural pause between items.';

    try {
      const wavBuffer = await generateTtsAudio(
        ai,
        scriptText,
        styleInstruction,
        voiceName
      );
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'no-store');
      res.send(wavBuffer);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to generate speech audio.';
      res.status(mapGeminiErrorStatus(message)).json({ error: message });
    }
  });

  // General long-text TTS chunk endpoint (for 10+ sentence Text-to-Audio converter)
  app.post('/api/tts-text', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as TtsTextRequestBody;
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 2500) : '';
    const requestedVoice = typeof body.voiceName === 'string' ? body.voiceName : 'Kore';
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

    if (!text) {
      res.status(400).json({ error: 'Text content is required.' });
      return;
    }

    const styleInstruction =
      'Clear, natural, expressive narrator. Read the provided text accurately in its written language (English or Uzbek, or alternating English and Uzbek when paired) with natural pacing and punctuation pauses.';

    try {
      const wavBuffer = await generateTtsAudio(
        ai,
        text,
        styleInstruction,
        voiceName
      );
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'no-store');
      res.send(wavBuffer);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to convert text to audio.';
      res.status(mapGeminiErrorStatus(message)).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LexiUz server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
