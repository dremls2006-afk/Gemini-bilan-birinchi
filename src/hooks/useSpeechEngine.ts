import { useCallback, useEffect, useRef, useState } from 'react';
import { VocabularyItem } from '../data/vocabulary';
import { mergeWavBuffers } from '../utils/wavUtils';

interface UseSpeechEngineOptions {
  speechRate: number;
  includeUzbek: boolean;
  pauseMs?: number;
}

export interface DownloadProgress {
  completedWords: number;
  totalWords: number;
}

export function useSpeechEngine({
  speechRate,
  includeUzbek,
  pauseMs = 1000,
}: UseSpeechEngineOptions) {
  const [activeWordId, setActiveWordId] = useState<string | null>(null);
  const [loadingWordId, setLoadingWordId] = useState<string | null>(null);
  const [isPlayingAll, setIsPlayingAll] = useState(false);
  const [playAllIndex, setPlayAllIndex] = useState<number>(0);
  const [playAllTotal, setPlayAllTotal] = useState<number>(0);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const [isCompilingAudio, setIsCompilingAudio] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const [compiledAudioUrl, setCompiledAudioUrl] = useState<string | null>(null);
  const [compiledAudioFilename, setCompiledAudioFilename] = useState<string>('lexiuz-vocabulary.wav');
  const [compiledWordCount, setCompiledWordCount] = useState<number>(0);

  const [isSpeechSupported] = useState<boolean>(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window
  );

  const selectedVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const playbackTokenRef = useRef<number>(0);
  const pauseTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const clipCacheRef = useRef<Map<string, ArrayBuffer>>(new Map());
  const inflightFetchRef = useRef<Map<string, Promise<ArrayBuffer>>>(new Map());
  const downloadAbortRef = useRef<AbortController | null>(null);

  const speechRateRef = useRef<number>(speechRate);
  const includeUzbekRef = useRef<boolean>(includeUzbek);

  useEffect(() => {
    speechRateRef.current = speechRate;
    if (activeAudioRef.current) {
      activeAudioRef.current.playbackRate = speechRate;
    }
  }, [speechRate]);

  useEffect(() => {
    includeUzbekRef.current = includeUzbek;
  }, [includeUzbek]);

  useEffect(() => {
    if (!isSpeechSupported) return;

    const pickPreferredVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return;

      const enUsVoices = voices.filter(
        (v) => v.lang.toLowerCase() === 'en-us' || v.lang.toLowerCase().startsWith('en_us')
      );

      const preferred =
        enUsVoices.find((v) => /google us english|samantha|aria|jenny|guy|natural/i.test(v.name)) ||
        enUsVoices[0] ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));

      if (preferred) {
        selectedVoiceRef.current = preferred;
      }
    };

    pickPreferredVoice();
    window.speechSynthesis.addEventListener?.('voiceschanged', pickPreferredVoice);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', pickPreferredVoice);
    };
  }, [isSpeechSupported]);

  const clearTimers = useCallback(() => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const stopActiveAudioElement = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.onended = null;
      activeAudioRef.current.onerror = null;
      activeAudioRef.current.pause();
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
    }
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    playbackTokenRef.current += 1;
    clearTimers();
    stopActiveAudioElement();
    if (isSpeechSupported) {
      window.speechSynthesis.cancel();
    }
    setIsPlayingAll(false);
    setActiveWordId(null);
    setLoadingWordId(null);
    setPlayAllIndex(0);
    setPlayAllTotal(0);
  }, [clearTimers, isSpeechSupported, stopActiveAudioElement]);

  useEffect(() => {
    return () => {
      playbackTokenRef.current += 1;
      clearTimers();
      stopActiveAudioElement();
      downloadAbortRef.current?.abort();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [clearTimers, stopActiveAudioElement]);

  useEffect(() => {
    return () => {
      if (compiledAudioUrl) {
        URL.revokeObjectURL(compiledAudioUrl);
      }
    };
  }, [compiledAudioUrl]);

  const fetchSingleWordWav = useCallback(async (word: VocabularyItem, withUzbek: boolean): Promise<ArrayBuffer> => {
    const cacheKey = `${word.english}::${withUzbek ? word.uzbek : ''}::${withUzbek}`;
    const cached = clipCacheRef.current.get(cacheKey);
    if (cached) return cached;

    const inflight = inflightFetchRef.current.get(cacheKey);
    if (inflight) return inflight;

    const promise = (async () => {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ english: word.english, uzbek: word.uzbek }],
          includeUzbek: withUzbek,
        }),
      });

      if (!response.ok) {
        let errMessage = `Audio service error (${response.status})`;
        try {
          const errJson = await response.json();
          if (errJson?.error) errMessage = errJson.error;
        } catch {
          // keep generic message
        }
        throw new Error(errMessage);
      }

      const buffer = await response.arrayBuffer();
      clipCacheRef.current.set(cacheKey, buffer);
      return buffer;
    })();

    inflightFetchRef.current.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      inflightFetchRef.current.delete(cacheKey);
    }
  }, []);

  const speakWithBrowserFallback = useCallback(
    (text: string, token: number, onFinish: () => void) => {
      if (!isSpeechSupported) {
        safetyTimerRef.current = window.setTimeout(() => {
          if (playbackTokenRef.current === token) onFinish();
        }, 900);
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = speechRateRef.current;
      utterance.pitch = 1;
      if (selectedVoiceRef.current) {
        utterance.voice = selectedVoiceRef.current;
      }

      let finished = false;
      const done = () => {
        if (finished || playbackTokenRef.current !== token) return;
        finished = true;
        if (safetyTimerRef.current !== null) {
          window.clearTimeout(safetyTimerRef.current);
          safetyTimerRef.current = null;
        }
        onFinish();
      };

      utterance.onend = done;
      utterance.onerror = done;
      safetyTimerRef.current = window.setTimeout(done, 4500);
      window.speechSynthesis.speak(utterance);
    },
    [isSpeechSupported]
  );

  const playWavBuffer = useCallback(
    (buffer: ArrayBuffer, token: number, onFinish: () => void) => {
      if (playbackTokenRef.current !== token) return;
      stopActiveAudioElement();

      const blob = new Blob([buffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      activeObjectUrlRef.current = url;

      const audio = new Audio(url);
      audio.playbackRate = speechRateRef.current;
      activeAudioRef.current = audio;

      let finished = false;
      const done = () => {
        if (finished || playbackTokenRef.current !== token) return;
        finished = true;
        if (safetyTimerRef.current !== null) {
          window.clearTimeout(safetyTimerRef.current);
          safetyTimerRef.current = null;
        }
        stopActiveAudioElement();
        onFinish();
      };

      audio.onended = done;
      audio.onerror = done;
      safetyTimerRef.current = window.setTimeout(done, 12000);

      audio.play().catch(() => {
        done();
      });
    },
    [stopActiveAudioElement]
  );

  const speakSingle = useCallback(
    async (word: VocabularyItem) => {
      playbackTokenRef.current += 1;
      const token = playbackTokenRef.current;
      clearTimers();
      stopActiveAudioElement();
      if (isSpeechSupported) {
        window.speechSynthesis.cancel();
      }

      setIsPlayingAll(false);
      setPlayAllIndex(0);
      setPlayAllTotal(0);
      setTtsError(null);

      if (!includeUzbekRef.current) {
        setLoadingWordId(null);
        setActiveWordId(word.id);
        speakWithBrowserFallback(word.english, token, () => {
          if (playbackTokenRef.current === token) {
            setActiveWordId(null);
          }
        });
        return;
      }

      setLoadingWordId(word.id);
      setActiveWordId(word.id);

      try {
        const buffer = await fetchSingleWordWav(word, true);
        if (playbackTokenRef.current !== token) return;
        setLoadingWordId(null);
        playWavBuffer(buffer, token, () => {
          if (playbackTokenRef.current === token) {
            setActiveWordId(null);
          }
        });
      } catch (err) {
        if (playbackTokenRef.current !== token) return;
        setLoadingWordId(null);
        setTtsError(
          err instanceof Error
            ? `${err.message} Playing English via browser voice.`
            : 'Bilingual audio unavailable. Playing English via browser voice.'
        );
        speakWithBrowserFallback(word.english, token, () => {
          if (playbackTokenRef.current === token) {
            setActiveWordId(null);
          }
        });
      }
    },
    [
      clearTimers,
      fetchSingleWordWav,
      isSpeechSupported,
      playWavBuffer,
      speakWithBrowserFallback,
      stopActiveAudioElement,
    ]
  );

  const playAll = useCallback(
    (words: VocabularyItem[]) => {
      if (words.length === 0) return;

      playbackTokenRef.current += 1;
      const token = playbackTokenRef.current;
      clearTimers();
      stopActiveAudioElement();
      if (isSpeechSupported) {
        window.speechSynthesis.cancel();
      }

      setTtsError(null);
      setIsPlayingAll(true);
      setPlayAllTotal(words.length);

      const speakAt = async (idx: number) => {
        if (playbackTokenRef.current !== token) return;
        if (idx >= words.length) {
          setIsPlayingAll(false);
          setActiveWordId(null);
          setLoadingWordId(null);
          setPlayAllIndex(0);
          setPlayAllTotal(0);
          return;
        }

        const word = words[idx];
        setActiveWordId(word.id);
        setPlayAllIndex(idx + 1);

        const advanceAfterPause = () => {
          if (playbackTokenRef.current !== token) return;
          pauseTimerRef.current = window.setTimeout(() => {
            speakAt(idx + 1);
          }, pauseMs);
        };

        if (!includeUzbekRef.current) {
          setLoadingWordId(null);
          speakWithBrowserFallback(word.english, token, advanceAfterPause);
          return;
        }

        // Prefetch the next word while the current one is loaded/played
        if (idx + 1 < words.length) {
          fetchSingleWordWav(words[idx + 1], true).catch(() => {});
        }

        setLoadingWordId(word.id);
        try {
          const buffer = await fetchSingleWordWav(word, true);
          if (playbackTokenRef.current !== token) return;
          setLoadingWordId(null);
          playWavBuffer(buffer, token, advanceAfterPause);
        } catch (err) {
          if (playbackTokenRef.current !== token) return;
          setLoadingWordId(null);
          setTtsError(
            err instanceof Error
              ? `${err.message} Falling back to English browser voice.`
              : 'Bilingual audio unavailable. Falling back to English browser voice.'
          );
          speakWithBrowserFallback(word.english, token, advanceAfterPause);
        }
      };

      speakAt(0);
    },
    [
      clearTimers,
      fetchSingleWordWav,
      isSpeechSupported,
      pauseMs,
      playWavBuffer,
      speakWithBrowserFallback,
      stopActiveAudioElement,
    ]
  );

  const cancelDownload = useCallback(() => {
    downloadAbortRef.current?.abort();
    downloadAbortRef.current = null;
    setIsCompilingAudio(false);
    setDownloadProgress(null);
  }, []);

  const compileAndDownloadAudio = useCallback(
    async (words: VocabularyItem[], withUzbek = true) => {
      if (words.length === 0 || isCompilingAudio) return;

      downloadAbortRef.current?.abort();
      const abortController = new AbortController();
      downloadAbortRef.current = abortController;

      setTtsError(null);
      setIsCompilingAudio(true);
      setDownloadProgress({ completedWords: 0, totalWords: words.length });

      const BATCH_SIZE = 8;
      const chunkBuffers: ArrayBuffer[] = [];

      try {
        for (let start = 0; start < words.length; start += BATCH_SIZE) {
          if (abortController.signal.aborted) {
            throw new DOMException('Cancelled', 'AbortError');
          }

          const batch = words.slice(start, start + BATCH_SIZE);
          const response = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortController.signal,
            body: JSON.stringify({
              items: batch.map((w) => ({ english: w.english, uzbek: w.uzbek })),
              includeUzbek: withUzbek,
            }),
          });

          if (!response.ok) {
            let errMessage = `Failed to compile audio (${response.status})`;
            try {
              const errJson = await response.json();
              if (errJson?.error) errMessage = errJson.error;
            } catch {
              // ignore json parse error
            }
            throw new Error(errMessage);
          }

          const buffer = await response.arrayBuffer();
          chunkBuffers.push(buffer);

          setDownloadProgress({
            completedWords: Math.min(start + batch.length, words.length),
            totalWords: words.length,
          });
        }

        const mergedBlob = mergeWavBuffers(chunkBuffers, 900);
        const filename = `lexiuz-all-${words.length}-words.wav`;
        const nextUrl = URL.createObjectURL(mergedBlob);

        setCompiledAudioUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
        setCompiledAudioFilename(filename);
        setCompiledWordCount(words.length);

        const link = document.createElement('a');
        link.href = nextUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setTtsError(
            err instanceof Error
              ? err.message
              : 'Could not compile the full vocabulary audio file.'
          );
        }
      } finally {
        downloadAbortRef.current = null;
        setIsCompilingAudio(false);
        setDownloadProgress(null);
      }
    },
    [isCompilingAudio]
  );

  return {
    activeWordId,
    loadingWordId,
    isPlayingAll,
    playAllIndex,
    playAllTotal,
    isSpeechSupported,
    ttsError,
    clearTtsError: () => setTtsError(null),
    isCompilingAudio,
    downloadProgress,
    compiledAudioUrl,
    compiledAudioFilename,
    compiledWordCount,
    speakSingle,
    playAll,
    stop,
    compileAndDownloadAudio,
    cancelDownload,
  };
}
