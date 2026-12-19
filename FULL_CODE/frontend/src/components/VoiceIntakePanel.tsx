import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Bot, Check, Edit3, KeyRound, Languages, Loader2, Mic, MicOff, RotateCcw,
  Send, Sparkles, UserRound, Volume2, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { cn } from '../lib/format';
import { INTAKE_FIELD_LABELS } from '../lib/intake';
import type {
  ExtractIntakeResponse, VoiceLanguage, VoiceStatusResponse, VoiceTranscribeResponse,
} from '../lib/types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

const SARVAM_SESSION_KEY = 'triage_ai_sarvam_key';

const LANGUAGE_OPTIONS: { value: VoiceLanguage; label: string; speechLang: string }[] = [
  { value: 'auto', label: 'Auto', speechLang: 'en-IN' },
  { value: 'english', label: 'English', speechLang: 'en-IN' },
  { value: 'hindi', label: 'Hindi', speechLang: 'hi-IN' },
  { value: 'hinglish', label: 'Hinglish', speechLang: 'en-IN' },
];

const QUICK_SAMPLES: { label: string; lang: VoiceLanguage; text: string }[] = [
  {
    label: 'Hinglish chest pain + 102°F',
    lang: 'hinglish',
    text: '58 saal male hai, BP 140 by 90, oxygen 88 hai, pulse 110, bukhar 102 degree, chhati mein dard aur pasina aa raha hai, sugar hai, taking metformin 500',
  },
  {
    label: 'Hindi fever (mild)',
    lang: 'hinglish',
    text: '24 saal female, not pregnant, walk-in, BP 112/72, pulse 82, temp 38.1, spo2 98, 3 din se bukhar hai aur badan dard, taking paracetamol',
  },
  {
    label: 'Impossible vitals + ABSTAIN',
    lang: 'english',
    text: '24 female, brought by family, BP 0, spo2 999, patient not able to explain',
  },
];

interface ChatBubble {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  language?: VoiceLanguage;
  sttSource?: string;
  extractedKeys?: string[];
  warnings?: { field: string; severity: 'amber' | 'red'; message: string }[];
  latencyMs?: number;
  critical?: boolean;
  abstain?: boolean;
}

const WELCOME_BUBBLE: ChatBubble = {
  id: 'welcome',
  role: 'assistant',
  text: 'Tap Start Listening and speak naturally in English, Hindi, or Hinglish (or Telugu/Tamil/Marathi mix). Connect your Sarvam AI key above for high-accuracy Indian multilingual voice transcription, or type below.',
};

export interface VoiceIntakePanelProps {
  onExtracted: (res: ExtractIntakeResponse) => void;
  onResetForm?: () => void;
  compact?: boolean;
}

export function VoiceIntakePanel({ onExtracted, onResetForm, compact = false }: VoiceIntakePanelProps) {
  const speechSupported = Boolean(getSpeechCtor());
  const recorderSupported = typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  const [language, setLanguage] = useState<VoiceLanguage>('auto');
  const [serverSarvam, setServerSarvam] = useState(false);
  const [sarvamModel, setSarvamModel] = useState('saaras:v4');
  const [sarvamKeyInput, setSarvamKeyInput] = useState(() => sessionStorage.getItem(SARVAM_SESSION_KEY) || '');
  const [savedSessionKey, setSavedSessionKey] = useState(() => sessionStorage.getItem(SARVAM_SESSION_KEY) || '');
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [preferBrowserStt, setPreferBrowserStt] = useState(false);

  const sarvamReady = serverSarvam || Boolean(savedSessionKey);
  const useSarvam = sarvamReady && !preferBrowserStt && recorderSupported;

  const [listening, setListening] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [micBlocked, setMicBlocked] = useState(!useSarvam && !speechSupported);
  const [micStatus, setMicStatus] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [interimText, setInterimText] = useState('');
  const [finalLiveText, setFinalLiveText] = useState('');
  const [inputText, setInputText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [messages, setMessages] = useState<ChatBubble[]>([WELCOME_BUBBLE]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const listeningRef = useRef(false);
  const finalBufferRef = useRef('');
  const interimBufferRef = useRef('');
  const autoExtractOnStopRef = useRef(false);
  const restartCountRef = useRef(0);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioNodesRef = useRef<{ source: MediaStreamAudioSourceNode; analyser: AnalyserNode; gain: GainNode } | null>(null);
  const meterTimerRef = useRef<number | null>(null);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api<VoiceStatusResponse>('/api/voice/status')
      .then((res) => {
        setServerSarvam(res.sarvam_configured);
        if (res.stt_model) setSarvamModel(res.stt_model);
      })
      .catch(() => {
        // ignore status check errors
      });
  }, []);

  useEffect(() => {
    if (useSarvam) {
      setMicBlocked(false);
    } else if (!speechSupported) {
      setMicBlocked(true);
    }
  }, [useSarvam, speechSupported]);

  const stopAudioMeter = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (audioNodesRef.current) {
      try {
        audioNodesRef.current.source.disconnect();
        audioNodesRef.current.analyser.disconnect();
        audioNodesRef.current.gain.disconnect();
      } catch {
        // ignore disconnect error
      }
      audioNodesRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
    setRecSeconds(0);
  }, []);

  const startAudioStream = useCallback(async () => {
    stopAudioMeter();
    if (!navigator.mediaDevices?.getUserMedia) return null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedMicId
          ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true },
      });
      mediaStreamRef.current = stream;

      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        setMicDevices(all.filter((d) => d.kind === 'audioinput'));
      } catch {
        // ignore enumerate error
      }

      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        // Connect through a zero-gain node to destination so Chromium keeps pulling audio samples.
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(analyser);
        analyser.connect(gain);
        gain.connect(ctx.destination);
        audioNodesRef.current = { source, analyser, gain };

        const data = new Uint8Array(analyser.frequencyBinCount);
        meterTimerRef.current = window.setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i += 1) {
            const norm = (data[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const pct = Math.min(100, Math.round(rms * 650));
          setMicLevel(pct);
        }, 100);
      }
      return stream;
    } catch {
      setMicBlocked(true);
      setMicStatus('Microphone access denied or no microphone found. Check Windows/browser mic permissions or type below.');
      inputRef.current?.focus();
      return null;
    }
  }, [selectedMicId, stopAudioMeter]);

  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices()
        .then((all) => setMicDevices(all.filter((d) => d.kind === 'audioinput')))
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, interimText, finalLiveText, transcribing]);

  useEffect(() => {
    return () => {
      listeningRef.current = false;
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore cleanup error
      }
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore cleanup error
      }
      stopAudioMeter();
    };
  }, [stopAudioMeter]);

  const sarvamHeaders = useCallback((): Record<string, string> => {
    const k = savedSessionKey.trim();
    return k ? { 'X-Sarvam-Api-Key': k } : {};
  }, [savedSessionKey]);

  const runExtraction = useCallback(
    async (transcript: string, lang: VoiceLanguage, replaceBubbleId?: string, sttSource?: string) => {
      const clean = transcript.trim();
      if (!clean) {
        setMicStatus('No speech or text detected. Speak clearly or type below.');
        return;
      }
      setMicStatus('');
      const userBubbleId = replaceBubbleId || `u-${Date.now()}`;
      if (!replaceBubbleId) {
        setMessages((prev) => [...prev, { id: userBubbleId, role: 'user', text: clean, language: lang, sttSource }]);
      } else {
        setMessages((prev) => prev.map((m) => (m.id === replaceBubbleId ? { ...m, text: clean, language: lang } : m)));
      }
      setExtracting(true);
      const t0 = performance.now();
      try {
        const res = await api<ExtractIntakeResponse>('/api/extract-intake', {
          method: 'POST',
          headers: sarvamHeaders(),
          body: JSON.stringify({ transcript: clean, language: lang }),
        });
        const latencyMs = Math.round(performance.now() - t0);
        onExtracted(res);
        const botBubble: ChatBubble = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.assistant_message,
          extractedKeys: res.extracted_keys,
          warnings: res.vital_warnings,
          latencyMs,
          critical: res.safety.critical_override,
          abstain: res.safety.abstain,
        };
        setMessages((prev) => [...prev, botBubble]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not parse transcript.';
        setMessages((prev) => [
          ...prev,
          { id: `err-${Date.now()}`, role: 'assistant', text: `Extraction failed: ${msg}. You can still edit the form manually.` },
        ]);
      } finally {
        setExtracting(false);
      }
    },
    [onExtracted, sarvamHeaders],
  );

  const transcribeWithSarvam = useCallback(
    async (blob: Blob, lang: VoiceLanguage) => {
      if (blob.size < 400) {
        setMicStatus('Recording was too short. Hold and speak for at least 1–2 seconds.');
        return;
      }
      setTranscribing(true);
      setMicStatus('');
      try {
        const fd = new FormData();
        const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
        fd.append('audio', blob, `voice_intake.${ext}`);
        fd.append('language', lang);
        const res = await api<VoiceTranscribeResponse>('/api/voice/transcribe', {
          method: 'POST',
          headers: sarvamHeaders(),
          body: fd,
        });
        if (!res.transcript) {
          setMicStatus('Sarvam AI returned an empty transcript. Check your microphone volume or try speaking closer.');
          return;
        }
        await runExtraction(res.transcript, lang, undefined, `Sarvam ${res.model} (${res.language_code})`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sarvam AI transcription failed.';
        setMicStatus(msg);
      } finally {
        setTranscribing(false);
      }
    },
    [runExtraction, sarvamHeaders],
  );

  const stopListening = useCallback(
    (shouldExtract = true) => {
      listeningRef.current = false;
      autoExtractOnStopRef.current = shouldExtract;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        stopAudioMeter();
      }
      try {
        recognitionRef.current?.stop();
      } catch {
        setListening(false);
      }
    },
    [stopAudioMeter],
  );

  const launchBrowserRecognition = useCallback(
    (lang: VoiceLanguage) => {
      const Ctor = getSpeechCtor();
      if (!Ctor) return;
      const rec = new Ctor();
      const langMeta = LANGUAGE_OPTIONS.find((l) => l.value === lang) || LANGUAGE_OPTIONS[0];
      rec.lang = langMeta.speechLang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (ev) => {
        let interim = '';
        let addedFinal = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const res = ev.results[i];
          const piece = res[0]?.transcript || '';
          if (res.isFinal) addedFinal += `${piece} `;
          else interim += piece;
        }
        if (addedFinal) {
          finalBufferRef.current = `${finalBufferRef.current} ${addedFinal}`.replace(/\s+/g, ' ').trim();
          setFinalLiveText(finalBufferRef.current);
        }
        interimBufferRef.current = interim.trim();
        setInterimText(interimBufferRef.current);
        restartCountRef.current = 0;
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'audio-capture') {
          listeningRef.current = false;
          autoExtractOnStopRef.current = false;
          setMicBlocked(true);
          setMicStatus('Microphone access denied or unavailable. Connect Sarvam AI above or type below.');
          setListening(false);
          inputRef.current?.focus();
        } else if (ev.error === 'network') {
          listeningRef.current = false;
          autoExtractOnStopRef.current = false;
          setMicStatus('Browser Web Speech network error. Connect your Sarvam AI key above or type below.');
          setListening(false);
          inputRef.current?.focus();
        } else if (ev.error === 'no-speech') {
          const alreadyCaptured = `${finalBufferRef.current} ${interimBufferRef.current}`.trim();
          if (alreadyCaptured) return;
          if (restartCountRef.current >= 1) {
            listeningRef.current = false;
            autoExtractOnStopRef.current = false;
            setListening(false);
            setMicStatus(
              'Browser Web Speech API heard no words (common in Edge/Brave/embedded views or if another mic is Windows default). Click "Connect Sarvam AI" above to record directly, or type / Win+H below.',
            );
            inputRef.current?.focus();
          }
        } else if (ev.error !== 'aborted') {
          listeningRef.current = false;
          autoExtractOnStopRef.current = false;
          setListening(false);
          setMicStatus(`Speech recognition error (${ev.error}). Connect Sarvam AI or type below.`);
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (listeningRef.current && restartCountRef.current < 1) {
          restartCountRef.current += 1;
          launchBrowserRecognition(lang);
          return;
        }
        listeningRef.current = false;
        setListening(false);
        const captured = `${finalBufferRef.current} ${interimBufferRef.current}`.replace(/\s+/g, ' ').trim();
        interimBufferRef.current = '';
        setInterimText('');
        setFinalLiveText('');
        if (autoExtractOnStopRef.current && captured) {
          void runExtraction(captured, lang, undefined, 'Web Speech API');
        }
      };

      recognitionRef.current = rec;
      rec.start();
    },
    [runExtraction],
  );

  const startListening = useCallback(async () => {
    setMicStatus('');
    finalBufferRef.current = '';
    interimBufferRef.current = '';
    restartCountRef.current = 0;
    setFinalLiveText('');
    setInterimText('');
    autoExtractOnStopRef.current = true;

    if (useSarvam) {
      const stream = await startAudioStream();
      if (!stream) return;
      audioChunksRef.current = [];
      const mimeType = pickRecorderMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        setListening(false);
        stopAudioMeter();
        if (autoExtractOnStopRef.current && chunks.length > 0) {
          const baseMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0].trim();
          const blob = new Blob(chunks, { type: baseMime });
          void transcribeWithSarvam(blob, language);
        }
      };
      mediaRecorderRef.current = recorder;
      listeningRef.current = true;
      setListening(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
      recorder.start(250);
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setMicBlocked(true);
      setMicStatus('Browser speech recognition is unavailable. Connect Sarvam AI above or type below.');
      inputRef.current?.focus();
      return;
    }
    // Do not hold a concurrent getUserMedia stream during Web Speech API to avoid Windows WASAPI mic locks.
    listeningRef.current = true;
    setListening(true);
    try {
      launchBrowserRecognition(language);
    } catch {
      listeningRef.current = false;
      setListening(false);
      setMicBlocked(true);
      setMicStatus('Could not start speech recognition. Connect Sarvam AI above or type below.');
      inputRef.current?.focus();
    }
  }, [language, launchBrowserRecognition, startAudioStream, stopAudioMeter, transcribeWithSarvam, useSarvam]);

  const handleSaveSarvamKey = () => {
    const k = sarvamKeyInput.trim();
    if (k) {
      sessionStorage.setItem(SARVAM_SESSION_KEY, k);
      setSavedSessionKey(k);
      setPreferBrowserStt(false);
      setMicStatus('');
      setMicBlocked(false);
    } else {
      sessionStorage.removeItem(SARVAM_SESSION_KEY);
      setSavedSessionKey('');
    }
    setShowKeyBox(false);
  };

  const handleManualSubmit = () => {
    if (!inputText.trim() || extracting || transcribing) return;
    const text = inputText;
    setInputText('');
    void runExtraction(text, language);
  };

  const handleSaveEdit = (id: string) => {
    const edited = editingText.trim();
    setEditingId(null);
    if (!edited) return;
    void runExtraction(edited, language, id);
  };

  const handleReset = () => {
    if (listening) stopListening(false);
    setMessages([WELCOME_BUBBLE]);
    setInputText('');
    setInterimText('');
    setFinalLiveText('');
    setMicStatus('');
    onResetForm?.();
  };

  const liveTranscriptPreview = `${finalLiveText} ${interimText}`.replace(/\s+/g, ' ').trim();
  const fmtTimer = `${String(Math.floor(recSeconds / 60)).padStart(2, '0')}:${String(recSeconds % 60).padStart(2, '0')}`;

  return (
    <div className="flex h-full flex-col rounded-panel border border-slate-200 bg-slate-50/70">
      {/* Chatbot Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3 rounded-t-panel">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-control bg-navy-950 text-teal-300">
            <Bot className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-display text-sm font-semibold text-navy-950">AI Voice Intake</p>
              {sarvamReady ? (
                <button
                  type="button"
                  onClick={() => setShowKeyBox((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100"
                  title="Sarvam AI active — click to manage key or switch STT engine"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Sarvam AI · {sarvamModel}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowKeyBox((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2.5 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <KeyRound className="h-2.5 w-2.5" aria-hidden="true" /> Connect Sarvam AI
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">EN · HI · Hinglish · Telugu/Tamil/Marathi mixed</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="btn-ghost !px-2.5 !py-1.5 text-[11px]"
          title="Clear conversation and draft"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Reset
        </button>
      </div>

      {/* Sarvam API Key & Engine Config Drawer */}
      {showKeyBox && (
        <div className="border-b border-slate-200 bg-teal-50/50 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-navy-950">Sarvam AI Voice Configuration</p>
            <button type="button" onClick={() => setShowKeyBox(false)} className="text-slate-400 hover:text-slate-600" aria-label="Close">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {serverSarvam ? (
            <p className="text-[11px] text-emerald-800">Server `SARVAM_API_KEY` is configured. You can optionally override it for this session below.</p>
          ) : (
            <p className="text-[11px] text-slate-600">
              Enter your Sarvam AI subscription key (kept only in this browser tab&apos;s session) to record directly from your mic via <code className="font-mono">saaras:v4</code>.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={sarvamKeyInput}
              onChange={(e) => setSarvamKeyInput(e.target.value)}
              placeholder="Paste Sarvam API subscription key…"
              className="input flex-1 !py-1.5 text-xs"
            />
            <button type="button" onClick={handleSaveSarvamKey} className="btn-primary !px-3 !py-1.5 text-xs">
              Save Key
            </button>
            {savedSessionKey && (
              <button
                type="button"
                onClick={() => {
                  setSarvamKeyInput('');
                  sessionStorage.removeItem(SARVAM_SESSION_KEY);
                  setSavedSessionKey('');
                }}
                className="btn-secondary !px-2.5 !py-1.5 text-xs"
              >
                Clear
              </button>
            )}
          </div>
          {sarvamReady && speechSupported && (
            <div className="flex items-center gap-2 pt-1 text-[11px]">
              <span className="text-slate-500">Mic engine:</span>
              <button
                type="button"
                onClick={() => setPreferBrowserStt(false)}
                className={cn('rounded px-2 py-0.5 font-semibold', !preferBrowserStt ? 'bg-navy-950 text-white' : 'bg-white text-slate-600 border border-slate-200')}
              >
                Sarvam AI ({sarvamModel})
              </button>
              <button
                type="button"
                onClick={() => setPreferBrowserStt(true)}
                className={cn('rounded px-2 py-0.5 font-semibold', preferBrowserStt ? 'bg-navy-950 text-white' : 'bg-white text-slate-600 border border-slate-200')}
              >
                Browser Web Speech
              </button>
            </div>
          )}
        </div>
      )}

      {/* Controls: Language Selector, Mic Selector & Mic Button */}
      <div className="border-b border-slate-200 bg-white px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-control border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Speech language">
            <Languages className="ml-1.5 mr-0.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLanguage(opt.value)}
                disabled={listening || transcribing}
                className={cn(
                  'rounded-[5px] px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  language === opt.value ? 'bg-navy-950 text-white' : 'text-slate-600 hover:bg-white',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => (listening ? stopListening(true) : void startListening())}
            disabled={extracting || transcribing}
            className={cn(
              'btn !py-2 !px-3.5 text-xs shadow-sm',
              listening
                ? 'bg-red-600 text-white hover:bg-red-700 ring-4 ring-red-500/20'
                : 'bg-teal-600 text-white hover:bg-teal-700',
            )}
          >
            {listening ? (
              <>
                <MicOff className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Stop &amp; Extract
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Start Listening
              </>
            )}
          </button>
        </div>

        {useSarvam && micDevices.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="vi-mic-select" className="text-[11px] font-medium text-slate-500 shrink-0">
              Microphone:
            </label>
            <select
              id="vi-mic-select"
              value={selectedMicId}
              disabled={listening}
              onChange={(e) => setSelectedMicId(e.target.value)}
              className="input !py-1 !px-2 text-[11px] flex-1"
            >
              <option value="">System default microphone</option>
              {micDevices.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Microphone ${idx + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Visual listening indicator */}
        {listening && (
          <div className="space-y-1.5 rounded-control border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-800">
            <div className="flex items-center gap-3">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
              </span>
              <span className="flex-1 truncate font-medium">
                {useSarvam
                  ? `Recording for Sarvam AI (${fmtTimer})… click Stop & Extract when done`
                  : liveTranscriptPreview || `Listening (${LANGUAGE_OPTIONS.find((l) => l.value === language)?.label})… speak naturally`}
              </span>
              {useSarvam && (
                <div className="flex items-center gap-1.5 shrink-0" title={`Microphone input level: ${micLevel}%`}>
                  <Volume2 className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                  <div className="h-1.5 w-14 overflow-hidden rounded-full bg-red-200">
                    <div
                      className="h-full rounded-full bg-teal-600 transition-[width] duration-75"
                      style={{ width: `${Math.max(4, micLevel)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {(micBlocked || micStatus) && (
          <div className="flex items-start justify-between gap-2 rounded-control border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{micStatus || 'Browser Web Speech unavailable here. Connect Sarvam AI or type below.'}</span>
            </div>
            {!sarvamReady && (
              <button
                type="button"
                onClick={() => setShowKeyBox(true)}
                className="shrink-0 rounded border border-teal-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-50"
              >
                Use Sarvam AI
              </button>
            )}
          </div>
        )}
      </div>

      {/* Chat-style bubble thread */}
      <div
        ref={scrollRef}
        className={cn('flex-1 space-y-3 overflow-y-auto p-4', compact ? 'max-h-[300px]' : 'min-h-[260px] max-h-[390px]')}
      >
        {messages.map((m) => {
          const isUser = m.role === 'user';
          return (
            <div key={m.id} className={cn('flex gap-2.5', isUser ? 'justify-end' : 'justify-start')}>
              {!isUser && (
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-950 text-teal-300">
                  <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              )}
              <div
                className={cn(
                  'max-w-[88%] rounded-panel px-3.5 py-2.5 text-xs leading-relaxed',
                  isUser
                    ? 'bg-navy-950 text-white'
                    : m.critical
                      ? 'border border-red-200 bg-red-50 text-red-900'
                      : m.abstain
                        ? 'border border-violet-200 bg-violet-50 text-violet-900'
                        : 'border border-slate-200 bg-white text-slate-700',
                )}
              >
                {editingId === m.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      className="w-full rounded-control border border-white/25 bg-navy-900 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-teal-400"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button type="button" onClick={() => setEditingId(null)} className="rounded px-2 py-1 text-[11px] text-white/70 hover:text-white">
                        Cancel
                      </button>
                      <button type="button" onClick={() => handleSaveEdit(m.id)} className="inline-flex items-center gap-1 rounded bg-teal-400 px-2.5 py-1 text-[11px] font-semibold text-navy-950 hover:bg-teal-300">
                        <Check className="h-3 w-3" /> Re-extract
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="whitespace-pre-wrap">{m.text}</p>
                    {isUser && (
                      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-1 text-[10px] text-white/60">
                        {m.sttSource && <span className="text-teal-200/90">{m.sttSource}</span>}
                        {m.language && <span className="uppercase">{m.language}</span>}
                        <button
                          type="button"
                          onClick={() => { setEditingId(m.id); setEditingText(m.text); }}
                          className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200"
                        >
                          <Edit3 className="h-2.5 w-2.5" /> Edit &amp; re-extract
                        </button>
                      </div>
                    )}
                    {!isUser && m.extractedKeys && m.extractedKeys.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {m.extractedKeys.map((k) => (
                          <span key={k} className="inline-flex items-center rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                            {INTAKE_FIELD_LABELS[k] || k}
                          </span>
                        ))}
                      </div>
                    )}
                    {!isUser && m.warnings && m.warnings.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {m.warnings.map((w, idx) => (
                          <li key={idx} className={cn('flex items-start gap-1 text-[11px] font-medium', w.severity === 'red' ? 'text-red-700' : 'text-amber-700')}>
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{w.message}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {!isUser && m.latencyMs !== undefined && (
                      <p className="mt-1.5 text-[10px] text-slate-400 tabular">Extracted in {m.latencyMs} ms</p>
                    )}
                  </>
                )}
              </div>
              {isUser && (
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white">
                  <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              )}
            </div>
          );
        })}

        {transcribing && (
          <div className="flex items-center gap-2 text-xs text-teal-700 font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" aria-hidden="true" />
            <span>Transcribing speech with Sarvam AI ({sarvamModel})…</span>
          </div>
        )}

        {extracting && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" aria-hidden="true" />
            <span>Extracting clinical fields &amp; running safety checks…</span>
          </div>
        )}
      </div>

      {/* Quick sample chips & fallback / editable input box */}
      <div className="border-t border-slate-200 bg-white p-3 rounded-b-panel space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Try sample:</span>
          {QUICK_SAMPLES.map((s) => (
            <button
              key={s.label}
              type="button"
              disabled={extracting || listening || transcribing}
              onClick={() => { setLanguage(s.lang); void runExtraction(s.text, s.lang); }}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-50"
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleManualSubmit();
              }
            }}
            placeholder={micBlocked ? 'Fallback input: type, paste, or use Win+H voice typing…' : 'Or type/dictate (Win+H) speech here and press Enter to extract…'}
            className="input min-h-[54px] flex-1 resize-none py-2 text-xs leading-relaxed"
          />
          <button
            type="button"
            onClick={handleManualSubmit}
            disabled={!inputText.trim() || extracting || transcribing}
            className="btn-navy !px-3.5 !py-2.5 text-xs shrink-0"
          >
            <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Extract</span>
          </button>
        </div>
      </div>
    </div>
  );
}
