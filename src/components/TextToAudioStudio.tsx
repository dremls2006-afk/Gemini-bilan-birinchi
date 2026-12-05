import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileAudio,
  Loader2,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { mergeWavBuffers } from '../utils/wavUtils';

const VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] as const;
type VoiceName = (typeof VOICES)[number];

function splitTextIntoChunks(rawText: string, maxCharsPerChunk = 480): string[] {
  const lines = rawText
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  // Also break very long single paragraphs into sentences
  const units: string[] = [];
  for (const line of lines) {
    if (line.length <= maxCharsPerChunk) {
      units.push(line);
    } else {
      const sentences = line.match(/[^.!?]+[.!?]*/g) || [line];
      for (const s of sentences) {
        const trimmed = s.trim();
        if (trimmed) units.push(trimmed);
      }
    }
  }

  const chunks: string[] = [];
  let current = '';

  for (const unit of units) {
    if (unit.length > maxCharsPerChunk) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // Hard-split extremely long single sentence by words
      const words = unit.split(/\s+/);
      let piece = '';
      for (const w of words) {
        if ((piece + ' ' + w).trim().length > maxCharsPerChunk && piece) {
          chunks.push(piece.trim());
          piece = w;
        } else {
          piece = (piece + ' ' + w).trim();
        }
      }
      if (piece) chunks.push(piece);
      continue;
    }

    const candidate = current ? `${current}\n${unit}` : unit;
    if (candidate.length > maxCharsPerChunk && current) {
      chunks.push(current);
      current = unit;
    } else {
      current = candidate;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

export function TextToAudioStudio() {
  const [text, setText] = useState('');
  const [voice, setVoice] = useState<VoiceName>('Kore');
  const [translateToUzbek, setTranslateToUzbek] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; stage: string } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [lastConvertedSignature, setLastConvertedSignature] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  const stats = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed) return { lines: 0, words: 0 };
    const lines = trimmed.split(/\r?\n+/).filter((l) => l.trim().length > 0).length;
    const words = trimmed.split(/\s+/).filter(Boolean).length;
    return { lines, words };
  }, [text]);

  const currentSignature = `${text.trim()}::${voice}::${translateToUzbek}`;

  const triggerDownload = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lexiuz-text-audio.wav';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleConvert = async (autoDownload = false) => {
    const trimmed = text.trim();
    if (!trimmed || isConverting) return;

    if (autoDownload && audioUrl && lastConvertedSignature === currentSignature) {
      triggerDownload(audioUrl);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setIsConverting(true);

    try {
      let chunkTexts: string[] = [];

      if (translateToUzbek) {
        const lines = trimmed
          .split(/\r?\n+/)
          .map((l) => l.trim())
          .filter(Boolean);

        setProgress({ done: 0, total: lines.length, stage: 'Translating lines to Uzbek...' });

        // Translate in batches of up to 30 lines
        const translatedAll: string[] = [];
        const TRANS_BATCH = 30;
        for (let i = 0; i < lines.length; i += TRANS_BATCH) {
          const slice = lines.slice(i, i + TRANS_BATCH);
          const transRes = await fetch('/api/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({ texts: slice }),
          });
          if (!transRes.ok) {
            let msg = `Translation failed (${transRes.status})`;
            try {
              const j = await transRes.json();
              if (j?.error) msg = j.error;
            } catch {
              // ignore
            }
            throw new Error(msg);
          }
          const data = (await transRes.json()) as { translations?: string[] };
          const translations = data.translations ?? [];
          for (let k = 0; k < slice.length; k += 1) {
            const uz = translations[k] || '';
            translatedAll.push(uz ? `${slice[k]}. ... ${uz}.` : slice[k]);
          }
        }

        // Group translated pairs into ~4-item TTS chunks
        for (let i = 0; i < translatedAll.length; i += 4) {
          chunkTexts.push(translatedAll.slice(i, i + 4).join('\n\n'));
        }
      } else {
        chunkTexts = splitTextIntoChunks(trimmed, 480);
      }

      if (chunkTexts.length === 0) {
        throw new Error('Enter at least one sentence to convert.');
      }

      const wavBuffers: ArrayBuffer[] = [];
      setProgress({
        done: 0,
        total: chunkTexts.length,
        stage: 'Generating audio...',
      });

      for (let i = 0; i < chunkTexts.length; i += 1) {
        if (controller.signal.aborted) {
          throw new DOMException('Cancelled', 'AbortError');
        }

        const res = await fetch('/api/tts-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: chunkTexts[i],
            voiceName: voice,
          }),
        });

        if (!res.ok) {
          let msg = `Audio conversion failed (${res.status})`;
          try {
            const j = await res.json();
            if (j?.error) msg = j.error;
          } catch {
            // ignore
          }
          throw new Error(msg);
        }

        const buffer = await res.arrayBuffer();
        wavBuffers.push(buffer);

        setProgress({
          done: i + 1,
          total: chunkTexts.length,
          stage: `Converting segment ${i + 1} of ${chunkTexts.length}...`,
        });
      }

      const combinedBlob = mergeWavBuffers(wavBuffers, 450);
      const nextUrl = URL.createObjectURL(combinedBlob);

      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setLastConvertedSignature(currentSignature);

      if (autoDownload) {
        triggerDownload(nextUrl);
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Failed to convert text to audio.');
      }
    } finally {
      abortRef.current = null;
      setIsConverting(false);
      setProgress(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsConverting(false);
    setProgress(null);
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.round((progress.done / progress.total) * 100)
      : 0;

  return (
    <section
      id="text-to-audio"
      aria-label="Text to Audio Converter"
      className="mt-12 rounded-xl border border-slate-800 bg-[#11192B] p-6 sm:p-7"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-50">
            Text-to-Audio Converter
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Enter 10 or more sentences or lines of text and convert the entire passage into a single playable and downloadable audio file.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 shrink-0">
          <span className="font-mono-tabular text-slate-200 font-medium">
            {stats.lines}
          </span>
          <span>{stats.lines === 1 ? 'line' : 'lines'}</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="font-mono-tabular text-slate-200 font-medium">
            {stats.words}
          </span>
          <span>{stats.words === 1 ? 'word' : 'words'}</span>
        </div>
      </div>

      <div className="mt-5">
        <label htmlFor="long-text-input" className="sr-only">
          Enter text to convert into audio
        </label>
        <textarea
          id="long-text-input"
          rows={7}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          placeholder={
            'Paste or type 10+ sentences or lines here (English, Uzbek, or both)...\n1. Actually, I want to improve my English.\n2. For instance, listening every day helps a lot.\n3. Definitely keep practicing...'
          }
          className="w-full rounded-xl border border-slate-700/90 bg-[#0B1120] p-4 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/25 resize-y"
        />
      </div>

      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="tts-voice-select" className="text-xs font-medium text-slate-400">
              Voice
            </label>
            <select
              id="tts-voice-select"
              value={voice}
              onChange={(e) => setVoice(e.target.value as VoiceName)}
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/25"
            >
              {VOICES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-700">
            <input
              type="checkbox"
              checked={translateToUzbek}
              onChange={(e) => setTranslateToUzbek(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-400"
            />
            <span>Include Uzbek translation per line</span>
          </label>

          {text.length > 0 && !isConverting && (
            <button
              type="button"
              onClick={() => setText('')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isConverting ? (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-2 text-sm font-semibold text-rose-200 transition-colors hover:bg-rose-500/20 whitespace-nowrap"
            >
              <X className="h-4 w-4" />
              <span>Cancel</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleConvert(false)}
                disabled={!text.trim()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#11192B]"
              >
                <FileAudio className="h-4 w-4" />
                <span>Convert to Audio</span>
              </button>

              <button
                type="button"
                onClick={() => handleConvert(true)}
                disabled={!text.trim()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-4 py-2 text-sm font-semibold text-emerald-200 transition-colors hover:border-emerald-400/70 hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Download className="h-4 w-4 text-emerald-300" />
                <span>Download Audio (.wav)</span>
              </button>
            </>
          )}
        </div>
      </div>

      {isConverting && progress && (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="inline-flex items-center gap-2 font-medium">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              {progress.stage}
            </span>
            <span className="font-mono-tabular text-sky-300">
              {progress.done} / {progress.total} ({progressPct}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-sky-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-950/35 px-4 py-3 text-sm text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-rose-300 hover:bg-rose-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {audioUrl && !isConverting && (
        <div className="mt-5 flex flex-col gap-3 rounded-lg border border-sky-500/30 bg-[#0B1120] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 mb-2">
              <Volume2 className="h-3.5 w-3.5" />
              <span>Converted audio ready ({stats.lines} lines · {stats.words} words)</span>
            </p>
            <audio controls src={audioUrl} className="w-full h-10" />
          </div>
          <a
            href={audioUrl}
            download="lexiuz-text-audio.wav"
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-700 bg-[#131C2E] px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-sky-400/60 hover:text-sky-200 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" />
            <span>Download .WAV</span>
          </a>
        </div>
      )}
    </section>
  );
}
