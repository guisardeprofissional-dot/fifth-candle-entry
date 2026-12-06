// @ts-nocheck -- imported verbatim from the original project
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  Camera,
  ClipboardPaste,
  Download,
  ExternalLink,
  Monitor,
  MonitorOff,
  Puzzle,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from "lucide-react";
import { CandleTimer } from "./components/CandleTimer";
import { HistoryLedger } from "./components/HistoryLedger";
import { SignalCard } from "./components/SignalCard";
import type {
  AnalyzeChartResponse,
  AutoCaptureMode,
  CurrencyCode,
  MarketClassification,
  OperationalMode,
  PreviousCandleSummary,
  QuickSignalResponse,
  SignalDirection,
  StrategyReport,
  Timeframe,
  TradeResult,
  TradeSignal,
  VerifyCandleResultResponse,
} from "./types/trading";
import { playSignalSound } from "./utils/sound";
import {
  createCycleAnchor,
  getCycleSnapshot,
  getTimeframeMinutes,
  type CycleAnchor,
} from "./utils/trading-cycle";

const HISTORY_STORAGE_KEY = "orbit_trade_history_v1";
const BANKROLL_STORAGE_KEY = "orbit_bankroll_v1";
const CLOCK_ADJUST_STORAGE_KEY = "orbit_clock_adjust_s_v1";

interface BankrollConfig {
  bankroll: number;
  riskPercent: number;
  currency: CurrencyCode;
}

interface TargetCandleMeta {
  horarioEntrada: string;
  horarioVencimento: string;
  candleKey: string;
  slotIndex: number;
  executeAtMs: number;
  expirationAtMs: number;
  cycleCandleIndex: number;
  m1SecondsRemaining: number;
  secondsUntilEntry: number;
}

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

let cycleAnchor: CycleAnchor | null = null;

export function startCycleAnchor(
  timeframe: Timeframe,
  totalClockOffsetMs = 0
) {
  cycleAnchor = createCycleAnchor(
    timeframe,
    Date.now() + totalClockOffsetMs
  );
}

export function stopCycleAnchor() {
  cycleAnchor = null;
}

function getCycleState(
  timeframe: Timeframe,
  totalClockOffsetMs = 0
): TargetCandleMeta {
  if (!cycleAnchor || cycleAnchor.timeframe !== timeframe) {
    return {
      horarioEntrada: "--:--:--",
      horarioVencimento: "--:--:--",
      candleKey: `CICLO-${timeframe}-PARADO`,
      slotIndex: -1,
      executeAtMs: 0,
      expirationAtMs: 0,
      cycleCandleIndex: 0,
      m1SecondsRemaining: 0,
      secondsUntilEntry: 0,
    };
  }

  const syncedNowMs = Date.now() + totalClockOffsetMs;
  const snapshot = getCycleSnapshot(cycleAnchor, syncedNowMs);
  const intervalMs = cycleAnchor.intervalMs;
  const targetEntrySyncedMs = snapshot.targetEntrySyncedMs;
  const executeAtMs = targetEntrySyncedMs - totalClockOffsetMs;
  const slotIndex = Math.floor(targetEntrySyncedMs / intervalMs);

  return {
    horarioEntrada: formatClock(targetEntrySyncedMs),
    horarioVencimento: formatClock(snapshot.expirationSyncedMs),
    candleKey: `CICLO-${timeframe}-${slotIndex}`,
    slotIndex,
    executeAtMs,
    expirationAtMs: snapshot.expirationSyncedMs - totalClockOffsetMs,
    cycleCandleIndex: snapshot.cycleCandleIndex,
    m1SecondsRemaining: snapshot.candleSecondsRemaining,
    secondsUntilEntry: snapshot.secondsUntilEntry,
  };
}

function getTargetMeta(
  timeframe: Timeframe,
  autoMode: AutoCaptureMode,
  totalClockOffsetMs = 0
): TargetCandleMeta {
  if (autoMode === "CICLO_5M_V4_V5") {
    return getCycleState(timeframe, totalClockOffsetMs);
  }

  const intervalMin = getTimeframeMinutes(timeframe);
  const syncedNowMs = Date.now() + totalClockOffsetMs;
  const syncedNow = new Date(syncedNowMs);
  const next = new Date(syncedNow);
  const currentMin = syncedNow.getMinutes();
  const nextBoundaryMin =
    Math.floor(currentMin / intervalMin) * intervalMin + intervalMin;
  next.setMinutes(nextBoundaryMin, 0, 0);

  const targetSyncedMs = next.getTime();
  const slotIndex = Math.floor(targetSyncedMs / (intervalMin * 60 * 1000));
  const executeAtMs = targetSyncedMs - totalClockOffsetMs;
  const expirationAtMs = executeAtMs + intervalMin * 60 * 1000;
  return {
    horarioEntrada: formatClock(targetSyncedMs),
    horarioVencimento: formatClock(targetSyncedMs + intervalMin * 60 * 1000),
    candleKey: `${timeframe}-${slotIndex}`,
    slotIndex,
    executeAtMs,
    expirationAtMs,
    cycleCandleIndex: (currentMin % 5) + 1,
    m1SecondsRemaining: 59 - syncedNow.getSeconds(),
    secondsUntilEntry: Math.max(
      0,
      Math.floor((targetSyncedMs - syncedNowMs) / 1000)
    ),
  };
}

function computePriceDeltaInfo(
  refStr?: string,
  finalStr?: string
): {
  diferencaPreco?: string;
  direcaoMovimento?: "ALTA" | "BAIXA" | "EMPATE";
} {
  const refNum = parseFloat(String(refStr ?? "").replace(/[^\d.-]/g, ""));
  const finalNum = parseFloat(String(finalStr ?? "").replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(refNum) || !Number.isFinite(finalNum) || refNum <= 0 || finalNum <= 0) {
    return {};
  }
  const diff = finalNum - refNum;
  const diferencaPreco = `${diff >= 0 ? "+" : ""}${diff
    .toFixed(6)
    .replace(/\.?0+$/, (m) => (m.startsWith(".") ? "" : m))}`;
  const direcaoMovimento =
    Math.abs(diff) < 1e-8 ? "EMPATE" : diff > 0 ? "ALTA" : "BAIXA";
  return { diferencaPreco, direcaoMovimento };
}

async function compressDataUrl(rawDataUrl: string): Promise<string> {
  if (rawDataUrl.startsWith("data:image/jpeg") && rawDataUrl.length < 320_000) {
    return rawDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxWidth = 1280;
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

async function fetchJsonWithTimeout<T>(
  url: string,
  body: Record<string, unknown>,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await response.json()) as T & { error?: string };
    if (!response.ok) {
      throw new Error(
        data?.error || "Falha na comunicação com o servidor de análise."
      );
    }
    return data;
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Tempo limite excedido ao consultar o motor de análise.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function computeEntryValues(
  chancePositivo: number,
  payoutStr: string,
  bankroll: number,
  riskPercent: number
): { valorEntrada: number; retornoEstimado: number } {
  if (bankroll <= 0) {
    return { valorEntrada: 0, retornoEstimado: 0 };
  }

  const confidenceMultiplier = chancePositivo < 65 ? 0.5 : 1;

  const rawStake = bankroll * (riskPercent / 100) * confidenceMultiplier;
  const minAllowed = bankroll < 1 ? bankroll : 1;
  const valorEntrada = Number(
    Math.min(bankroll, Math.max(minAllowed, rawStake)).toFixed(2)
  );

  const payoutNum = parseFloat(payoutStr.replace(/[^\d.]/g, ""));
  const payoutRate =
    !Number.isNaN(payoutNum) && payoutNum > 0 ? payoutNum / 100 : 0.85;
  const retornoEstimado = Number((valorEntrada * payoutRate).toFixed(2));

  return { valorEntrada, retornoEstimado };
}

export default function App() {
  const [timeframe, setTimeframe] = useState<Timeframe>("M5");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoCapture, setAutoCapture] = useState(true);
  const [autoMode, setAutoMode] = useState<AutoCaptureMode>("CICLO_5M_V4_V5");
  const [isRobotRunning, setIsRobotRunning] = useState(false);
  const [triggerSeconds, setTriggerSeconds] = useState(() => {
    const saved = Number(localStorage.getItem("orbit_trigger_seconds"));
    return Number.isFinite(saved) && saved > 0 ? saved : 7;
  });
  useEffect(() => {
    localStorage.setItem("orbit_trigger_seconds", String(triggerSeconds));
  }, [triggerSeconds]);
  const [nextContinuousIn, setNextContinuousIn] = useState(30);
  const operationalMode: OperationalMode =
    autoMode === "CICLO_5M_V4_V5" ? "OPERACIONAL_V4_V5" : "SELETIVO";

  const [bankrollCfg, setBankrollCfg] = useState<BankrollConfig>(() => {
    try {
      const saved = localStorage.getItem(BANKROLL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<BankrollConfig>;
        return {
          bankroll:
            typeof parsed.bankroll === "number" && parsed.bankroll > 0
              ? parsed.bankroll
              : 100,
          riskPercent:
            typeof parsed.riskPercent === "number" && parsed.riskPercent > 0
              ? parsed.riskPercent
              : 2,
          currency: parsed.currency === "BRL" ? "BRL" : "USD",
        };
      }
    } catch {
      // Ignore storage read errors
    }
    return { bankroll: 100, riskPercent: 2, currency: "USD" };
  });

  const [timeLeftStr, setTimeLeftStr] = useState("00:00");
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [cycleCandleIndex, setCycleCandleIndex] = useState(0);
  const [m1SecondsRemaining, setM1SecondsRemaining] = useState(0);
  const [targetHorarioEntrada, setTargetHorarioEntrada] = useState(
    () => getTargetMeta("M5", "CICLO_5M_V4_V5").horarioEntrada
  );
  const [targetHorarioVencimento, setTargetHorarioVencimento] = useState(
    () => getTargetMeta("M5", "CICLO_5M_V4_V5").horarioVencimento
  );
  const [currentCandleKey, setCurrentCandleKey] = useState<string>(
    () => getTargetMeta("M5", "CICLO_5M_V4_V5").candleKey
  );

  const [isStreamConnected, setIsStreamConnected] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [previewLoadError, setPreviewLoadError] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [showOpenTabAction, setShowOpenTabAction] = useState(false);
  const [displayCaptureBlockedRuntime, setDisplayCaptureBlockedRuntime] =
    useState(false);
  const [currentSignal, setCurrentSignal] = useState<TradeSignal | null>(null);

  const isInsideIframe =
    typeof window !== "undefined" && window.self !== window.top;

  const canDisplayCapture = useMemo(() => {
    if (typeof document === "undefined") return true;
    const docWithPolicy = document as Document & {
      permissionsPolicy?: { allowsFeature: (f: string) => boolean };
      featurePolicy?: { allowsFeature: (f: string) => boolean };
    };
    const policy =
      docWithPolicy.permissionsPolicy || docWithPolicy.featurePolicy;
    if (policy && typeof policy.allowsFeature === "function") {
      try {
        return policy.allowsFeature("display-capture");
      } catch {
        return !isInsideIframe;
      }
    }
    return !isInsideIframe;
  }, [isInsideIframe]);

  const displayCaptureBlocked =
    !canDisplayCapture || displayCaptureBlockedRuntime;

  const [history, setHistory] = useState<TradeSignal[]>(() => {
    try {
      const saved = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved) as Array<
        TradeSignal & { sinal: string }
      >;
      return parsed.filter(
        (item) => item.sinal === "COMPRA" || item.sinal === "VENDA"
      );
    } catch {
      return [];
    }
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastAutoCandleSlotRef = useRef<number>(-1);
  const lastAnalysisSlotRef = useRef<number>(-1);
  const isRobotRunningRef = useRef(isRobotRunning);
  isRobotRunningRef.current = isRobotRunning;
  const timeframeRef = useRef(timeframe);
  timeframeRef.current = timeframe;
  const lastForcedDirectionRef = useRef<"COMPRA" | "VENDA">("COMPRA");
  const lastContinuousScanAtRef = useRef<number>(0);
  const historyRef = useRef<TradeSignal[]>(history);
  historyRef.current = history;
  const currentSignalRef = useRef<TradeSignal | null>(currentSignal);
  currentSignalRef.current = currentSignal;
  const verifiedResultKeysRef = useRef<Set<string>>(new Set());

  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [clockAdjustSeconds, setClockAdjustSeconds] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(CLOCK_ADJUST_STORAGE_KEY);
      const parsed = saved ? Number(saved) : 0;
      return Number.isFinite(parsed)
        ? Math.max(-20, Math.min(20, Math.round(parsed)))
        : 0;
    } catch {
      return 0;
    }
  });
  const totalClockOffsetMs = serverClockOffsetMs + clockAdjustSeconds * 1000;
  const totalClockOffsetRef = useRef(totalClockOffsetMs);
  totalClockOffsetRef.current = totalClockOffsetMs;
  const serverClockOffsetRef = useRef(serverClockOffsetMs);
  serverClockOffsetRef.current = serverClockOffsetMs;

  const [extensionConnected, setExtensionConnected] = useState(false);
  const [extensionVersion, setExtensionVersion] = useState("");
  const [extensionStatusText, setExtensionStatusText] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore storage quota issues
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(BANKROLL_STORAGE_KEY, JSON.stringify(bankrollCfg));
    } catch {
      // Ignore storage quota issues
    }
  }, [bankrollCfg]);

  useEffect(() => {
    try {
      localStorage.setItem(
        CLOCK_ADJUST_STORAGE_KEY,
        String(clockAdjustSeconds)
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [clockAdjustSeconds]);

  // Sync with Cloud Run NTP server time to neutralize Windows/local PC clock drift
  useEffect(() => {
    let cancelled = false;
    const syncClock = async () => {
      try {
        const t0 = Date.now();
        const res = await fetch("/api/server-time", { cache: "no-store" });
        const t1 = Date.now();
        if (!res.ok) return;
        const data = (await res.json()) as { serverNowMs?: number };
        if (!cancelled && typeof data.serverNowMs === "number") {
          const clientMidMs = (t0 + t1) / 2;
          setServerClockOffsetMs(Math.round(data.serverNowMs - clientMidMs));
        }
      } catch {
        // Ignore network errors
      }
    };
    syncClock();
    const id = window.setInterval(syncClock, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  const ensureSignalInHistory = useCallback((sig: TradeSignal) => {
    if (sig.sinal !== "COMPRA" && sig.sinal !== "VENDA") return;
    setHistory((prev) => {
      const existing = prev.find((item) => item.candleKey === sig.candleKey);
      if (existing) {
        return prev.map((item) =>
          item.candleKey === sig.candleKey
            ? {
                ...sig,
                resultado: item.resultado,
                precoEfetivoEntrada:
                  item.precoEfetivoEntrada || sig.precoEfetivoEntrada,
                atrasoExecucaoMs:
                  item.atrasoExecucaoMs ?? sig.atrasoExecucaoMs,
              }
            : item
        );
      }
      return [sig, ...prev];
    });
  }, []);

  const applyAutoTradeResult = useCallback(
    (
      candleKey: string,
      resultado: TradeResult,
      closedCandleColor?: "VERDE" | "VERMELHA" | "DOJI",
      validationExtra?: {
        precoFinal?: string;
        diferencaPreco?: string;
        direcaoMovimento?: "ALTA" | "BAIXA" | "EMPATE";
      }
    ) => {
      if (resultado !== "WIN" && resultado !== "LOSS" && resultado !== "EMPATE") {
        return;
      }
      verifiedResultKeysRef.current.add(candleKey);

      const enrichItem = (item: TradeSignal): TradeSignal => {
        const refPrice =
          item.precoEfetivoEntrada || item.precoReferencia || item.precoAtual;
        const precoFinal = validationExtra?.precoFinal || item.precoFinal;
        const computedDelta =
          precoFinal && !validationExtra?.diferencaPreco
            ? computePriceDeltaInfo(refPrice, precoFinal)
            : {};

        return {
          ...item,
          resultado,
          ...(closedCandleColor ? { closedCandleColor } : {}),
          ...(precoFinal ? { precoFinal } : {}),
          ...(validationExtra?.diferencaPreco || computedDelta.diferencaPreco
            ? {
                diferencaPreco:
                  validationExtra?.diferencaPreco || computedDelta.diferencaPreco,
              }
            : {}),
          ...(validationExtra?.direcaoMovimento || computedDelta.direcaoMovimento
            ? {
                direcaoMovimento:
                  validationExtra?.direcaoMovimento ||
                  computedDelta.direcaoMovimento,
              }
            : {}),
        };
      };

      setHistory((prev) =>
        prev.map((item) =>
          item.candleKey === candleKey && item.resultado === "PENDENTE"
            ? enrichItem(item)
            : item
        )
      );
      setCurrentSignal((prev) =>
        prev && prev.candleKey === candleKey && prev.resultado === "PENDENTE"
          ? enrichItem(prev)
          : prev
      );
    },
    []
  );

  useEffect(() => {
    const pingExtension = () => {
      window.postMessage(
        { source: "ORBIT_TRADER_APP", type: "PING_EXTENSION" },
        window.location.origin
      );
    };

    const handleExtensionMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) {
        return;
      }
      const data = event.data as {
        source?: string;
        type?: string;
        version?: string;
        payload?: {
          lastStatusText?: string;
          statusText?: string;
          candleKey?: string;
          atrasoExecucaoMs?: number;
          precoEfetivoEntrada?: string;
          precoFinal?: string;
          resultado?: TradeResult;
          candleColor?: "VERDE" | "VERMELHA" | "DOJI";
        };
      };
      if (!data || data.source !== "ORBIT_TRADER_EXTENSION") return;

      if (data.version) {
        setExtensionVersion(data.version);
      }

      if (data.type === "EXTENSION_READY" || data.type === "EXTENSION_STATE") {
        setExtensionConnected(true);
        if (data.payload?.lastStatusText) {
          setExtensionStatusText(data.payload.lastStatusText);
        }
      } else if (data.type === "EXTENSION_STATUS" && data.payload?.statusText) {
        setExtensionConnected(true);
        setExtensionStatusText(data.payload.statusText);
      } else if (
        data.type === "EXTENSION_TRADE_EXECUTED" &&
        data.payload?.candleKey
      ) {
        const execDelay = data.payload.atrasoExecucaoMs;
        const execPrice = data.payload.precoEfetivoEntrada;
        const targetKey = data.payload.candleKey;

        const patchExecutionMeta = (item: TradeSignal): TradeSignal => {
          const notes: string[] = item.ocorrenciaSincronizacao
            ? [item.ocorrenciaSincronizacao]
            : [];
          if (typeof execDelay === "number" && execDelay > 400) {
            notes.push(`Atraso clique: ${execDelay}ms`);
          }
          if (
            execPrice &&
            item.precoReferencia &&
            item.precoReferencia !== "Não visível" &&
            execPrice !== item.precoReferencia
          ) {
            notes.push(
              `Preço dif. ref (${item.precoReferencia} → ${execPrice})`
            );
          }
          return {
            ...item,
            ...(typeof execDelay === "number" ? { atrasoExecucaoMs: execDelay } : {}),
            ...(execPrice ? { precoEfetivoEntrada: execPrice } : {}),
            ...(notes.length > 0
              ? { ocorrenciaSincronizacao: notes.join(" · ") }
              : {}),
          };
        };

        setCurrentSignal((prev) =>
          prev && prev.candleKey === targetKey ? patchExecutionMeta(prev) : prev
        );
        setHistory((prev) => {
          const exists = prev.some((i) => i.candleKey === targetKey);
          if (exists) {
            return prev.map((i) =>
              i.candleKey === targetKey ? patchExecutionMeta(i) : i
            );
          }
          const cur = currentSignalRef.current;
          if (cur && cur.candleKey === targetKey) {
            return [patchExecutionMeta(cur), ...prev];
          }
          return prev;
        });
      } else if (
        data.type === "EXTENSION_TRADE_RESULT" &&
        data.payload?.candleKey &&
        data.payload?.resultado
      ) {
        applyAutoTradeResult(
          data.payload.candleKey,
          data.payload.resultado,
          data.payload.candleColor,
          { precoFinal: data.payload.precoFinal }
        );
      }
    };

    window.addEventListener("message", handleExtensionMessage);
    window.addEventListener("focus", pingExtension);
    pingExtension();
    const retryId = window.setInterval(() => {
      if (!extensionConnected) {
        pingExtension();
      }
    }, 2000);

    return () => {
      window.removeEventListener("message", handleExtensionMessage);
      window.removeEventListener("focus", pingExtension);
      window.clearInterval(retryId);
    };
  }, [extensionConnected, applyAutoTradeResult]);

  const isExtensionOutdated =
    extensionConnected && extensionVersion !== "1.3.3";

  const testExtensionClick = useCallback((testDirection: "COMPRA" | "VENDA" = "COMPRA") => {
    if (!extensionConnected) {
      setExtensionStatusText(
        "Extensão ainda não detectada nesta aba. Baixe o ZIP atualizado, extraia e recarregue a extensão em chrome://extensions (depois dê F5 aqui)."
      );
      return;
    }
    setExtensionStatusText(`Enviando clique de teste de ${testDirection} (QT Demo) para a Pocket Option...`);
    window.postMessage(
      {
        source: "ORBIT_TRADER_APP",
        type: "TEST_EXTENSION_CLICK",
        direction: testDirection,
      },
      window.location.origin
    );
  }, [extensionConnected]);

  const downloadExtension = useCallback(async () => {
    try {
      const response = await fetch("/api/extension.zip");
      if (!response.ok) throw new Error("Não foi possível baixar a extensão.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "orbit-trader-extensao-v1.3.3.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExtensionStatusText("Falha no download da extensão. Tente novamente.");
    }
  }, []);

  const broadcastSignalToExtension = useCallback(
    (
      signal: TradeSignal,
      executeAtMs: number,
      expirationAtMs: number,
      confirmedByUser = false
    ) => {
      if (signal.sinal !== "COMPRA" && signal.sinal !== "VENDA") return;
      if (!signal.isSimulation) {
        if (!isRobotRunningRef.current || signal.timeframe !== timeframeRef.current) {
          return;
        }
        if (executeAtMs < Date.now() - 250) return;
      }
      window.postMessage(
        {
          source: "ORBIT_TRADER_APP",
          type: "ORBIT_IDEAL_SIGNAL_V2",
          payload: {
            candleKey: signal.candleKey,
            sinal: signal.sinal,
            horarioEntrada: signal.horarioEntrada,
            timeframe: signal.timeframe,
            valorEntrada: signal.valorEntrada,
            ativo: signal.ativo,
            payout: signal.payout,
            isSimulation: Boolean(signal.isSimulation),
            confirmedByUser,
            executeAtMs,
            expirationAtMs,
          },
        },
        window.location.origin
      );
    },
    []
  );

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const analyzeBase64Image = useCallback(
    async (base64DataUrl: string) => {
      // Lock the target upcoming candle at capture time before async network roundtrips
      const captureStartedAtMs = Date.now();
      const targetMeta = getTargetMeta(
        timeframe,
        autoMode,
        totalClockOffsetRef.current
      );
      const effectiveTimeframe: Timeframe =
        timeframe;
      const signalId = captureStartedAtMs;
      const nextCandleNumber =
        historyRef.current.reduce(
          (max, item) => Math.max(max, item.candleNumero || 0),
          0
        ) + 1;

      const previousCandles: PreviousCandleSummary[] = historyRef.current
        .slice(0, 6)
        .map((item) => ({
          candleNumero: item.candleNumero || 0,
          horarioEntrada: item.horarioEntrada || item.hora,
          sinal: item.sinal,
          classificacaoFinal:
            item.relatorio?.classificacaoFinal || "AGUARDAR",
          retRevNivel: item.relatorio?.retRevNivel || "",
          feGatilho: item.relatorio?.feGatilho || "",
        }));

      const buildSyncNotes = (procDelayMs: number): string | undefined => {
        const notes: string[] = [];
        if (procDelayMs > 2500) {
          notes.push(`Atraso proc.: ${procDelayMs}ms`);
        }
        if (Math.abs(serverClockOffsetRef.current) >= 1000) {
          const secDrift = Math.round(serverClockOffsetRef.current / 1000);
          notes.push(`Ajuste NTP relógio PC (${secDrift > 0 ? "+" : ""}${secDrift}s)`);
        }
        return notes.length > 0 ? notes.join(" · ") : undefined;
      };

      setIsAnalyzing(true);
      setErrorMsg("");
      setPreviewImage(base64DataUrl);
      setPreviewLoadError(false);

      let emittedQuickSignal: TradeSignal | null = null;

      try {
        const optimizedImage = await compressDataUrl(base64DataUrl);

        // Stage 1: Fast evaluation (~1-3s)
        try {
          let quick: QuickSignalResponse;
          try {
            quick = await fetchJsonWithTimeout<QuickSignalResponse>(
              "/api/quick-signal",
              {
                imageDataUrl: optimizedImage,
                timeframe: effectiveTimeframe,
                operationalMode,
              },
              15000
            );
          } catch (quickErr) {
            if (autoMode !== "CICLO_5M_V4_V5") throw quickErr;
            // Cycle mode always enters on the 5th candle, even when the analysis is unavailable.
            quick = {
              sinal: lastForcedDirectionRef.current,
              setupIdeal: false,
              retRevStatus: "NEUTRO",
              feStatus: "NEUTRO",
              chancePositivo: 55,
              confianca: "55%",
              zona: "Não visível",
              motivo: "Entrada obrigatória da 5ª vela (análise indisponível no momento).",
              ativo: "Não identificado",
              precoAtual: "Não visível",
              taxaEntrada: "Não visível",
              payout: "Não visível",
            } as QuickSignalResponse;
          }
          if (autoMode === "CICLO_5M_V4_V5" && quick.sinal !== "COMPRA" && quick.sinal !== "VENDA") {
            quick = {
              ...quick,
              sinal:
                quick.feStatus === "VENDA" || quick.retRevStatus === "VENDA"
                  ? "VENDA"
                  : quick.feStatus === "COMPRA" || quick.retRevStatus === "COMPRA"
                  ? "COMPRA"
                  : lastForcedDirectionRef.current,
            };
          }
          if (quick.sinal === "COMPRA" || quick.sinal === "VENDA") {
            lastForcedDirectionRef.current = quick.sinal;
          }

          const atrasoProcessamentoMs = Date.now() - captureStartedAtMs;
          const sinal: SignalDirection =
            quick.sinal === "COMPRA" || quick.sinal === "VENDA"
              ? quick.sinal
              : "AGUARDAR";
          const isActionable = sinal === "COMPRA" || sinal === "VENDA";
          const chancePositivo =
            typeof quick.chancePositivo === "number" && quick.chancePositivo > 0
              ? quick.chancePositivo
              : isActionable
              ? 70
              : 45;
          const confianca = quick.confianca || `${chancePositivo}%`;
          const payout = quick.payout || "Não visível";
          const precoReferencia =
            quick.precoAtual && quick.precoAtual !== "Não visível"
              ? quick.precoAtual
              : undefined;
          const { valorEntrada, retornoEstimado } = computeEntryValues(
            chancePositivo,
            payout,
            bankrollCfg.bankroll,
            bankrollCfg.riskPercent
          );

          const classificacaoFinal: MarketClassification =
            sinal === "COMPRA"
              ? "SINAL IDEAL COMPRA"
              : sinal === "VENDA"
              ? "SINAL IDEAL VENDA"
              : "AGUARDAR";

          emittedQuickSignal = {
            id: signalId,
            candleNumero: nextCandleNumber,
            candleKey: targetMeta.candleKey,
            hora: new Date().toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            }),
            horarioEntrada: targetMeta.horarioEntrada,
            horarioVencimento: targetMeta.horarioVencimento,
            timeframe: effectiveTimeframe,
            operationalMode,
            sinal,
            setupIdeal: Boolean(quick.setupIdeal && isActionable),
            chancePositivo,
            confianca,
            zona: quick.zona || "Monitoramento RET e REV + FE",
            motivo:
              quick.motivo ||
              (isActionable
                ? "Hipótese técnica registrada com RET e REV + FE."
                : "Sem alinhamento simultâneo entre RET e REV e FE."),
            ativo: quick.ativo || "Não identificado",
            precoAtual: quick.precoAtual || "Não visível",
            precoReferencia,
            taxaEntrada: quick.taxaEntrada || "Abertura da 5ª vela",
            payout,
            valorEntrada,
            retornoEstimado,
            moeda: bankrollCfg.currency,
            resultado: "PENDENTE",
            reportPending: true,
            executeAtMs: targetMeta.executeAtMs,
            expirationAtMs: targetMeta.expirationAtMs,
            atrasoProcessamentoMs,
            ocorrenciaSincronizacao: buildSyncNotes(atrasoProcessamentoMs),
            relatorio: {
              candleNumero: nextCandleNumber,
              retRevStatus: quick.retRevStatus || "NEUTRO",
              retRevNivel:
                quick.retRevStatus === "COMPRA"
                  ? "Extremo Inferior / Suporte (-9 / -10)"
                  : quick.retRevStatus === "VENDA"
                  ? "Extremo Superior / Resistência (+9 / +10)"
                  : "Zona Neutra (leitura por candles M1)",
              retRevLeitura: "Completando leitura detalhada do RET e REV...",
              feStatus: quick.feStatus || "NEUTRO",
              feGatilho:
                quick.feStatus === "COMPRA"
                  ? "Gatilho FE Comprador"
                  : quick.feStatus === "VENDA"
                  ? "Gatilho FE Vendedor"
                  : "Avaliando sequência das 4 velas M1...",
              feLeitura: "Completando leitura detalhada do FE...",
              confluencia: quick.motivo || "Avaliando ciclo 4ª→5ª vela...",
              filtroQualidade: quick.setupIdeal
                ? "Setup ideal confirmado"
                : operationalMode === "OPERACIONAL_V4_V5"
                ? `Modo Operacional ${timeframe} (4ª→5ª vela)`
                : "Filtro seletivo ativo (aguardando ponto ideal)",
              classificacaoFinal,
            },
          };

          setCurrentSignal(emittedQuickSignal);
          setIsAnalyzing(false);

          if (isActionable) {
            broadcastSignalToExtension(
              emittedQuickSignal,
              targetMeta.executeAtMs,
              targetMeta.expirationAtMs
            );
            if (soundEnabled) {
              playSignalSound(sinal);
            }
            ensureSignalInHistory(emittedQuickSignal);
          }
        } catch {
          // If quick-signal fails, Stage 2 below handles the full response + errors
        }

        // Stage 2: Enrich RET e REV + FE technical details (never repaints Stage 1 decision)
        const data = await fetchJsonWithTimeout<AnalyzeChartResponse>(
          "/api/analyze-chart",
          {
            imageDataUrl: optimizedImage,
            timeframe: effectiveTimeframe,
            candleNumero: nextCandleNumber,
            previousCandles,
            lockedSignal: emittedQuickSignal?.sinal,
            operationalMode,
          },
          30000
        );

        if (emittedQuickSignal) {
          const locked = emittedQuickSignal;
          const fullRelatorio: StrategyReport = {
            ...data.relatorio,
            candleNumero: nextCandleNumber,
            classificacaoFinal: locked.relatorio.classificacaoFinal,
          };
          const enriched: TradeSignal = {
            ...locked,
            zona: data.zona || locked.zona,
            motivo: data.motivo || fullRelatorio.confluencia || locked.motivo,
            ativo:
              locked.ativo === "Não identificado" && data.ativo
                ? data.ativo
                : locked.ativo,
            precoAtual:
              locked.precoAtual === "Não visível" && data.precoAtual
                ? data.precoAtual
                : locked.precoAtual,
            precoReferencia:
              locked.precoReferencia ||
              (data.precoAtual && data.precoAtual !== "Não visível"
                ? data.precoAtual
                : undefined),
            taxaEntrada: data.taxaEntrada || locked.taxaEntrada,
            payout:
              locked.payout === "Não visível" && data.payout
                ? data.payout
                : locked.payout,
            reportPending: false,
            relatorio: fullRelatorio,
          };

          setCurrentSignal((prev) =>
            prev && prev.id === locked.id ? enriched : prev
          );
          if (locked.sinal === "COMPRA" || locked.sinal === "VENDA") {
            setHistory((prev) =>
              prev.map((item) =>
                item.id === locked.id
                  ? {
                      ...enriched,
                      resultado: item.resultado,
                      precoEfetivoEntrada: item.precoEfetivoEntrada,
                      atrasoExecucaoMs: item.atrasoExecucaoMs,
                      ocorrenciaSincronizacao:
                        item.ocorrenciaSincronizacao ||
                        enriched.ocorrenciaSincronizacao,
                    }
                  : item
              )
            );
          }
          return;
        }

        const atrasoProcessamentoMs = Date.now() - captureStartedAtMs;
        const sinal: SignalDirection =
          data.sinal === "COMPRA" || data.sinal === "VENDA"
            ? data.sinal
            : "AGUARDAR";
        const isActionable = sinal === "COMPRA" || sinal === "VENDA";
        const chancePositivo =
          typeof data.chancePositivo === "number" && data.chancePositivo > 0
            ? data.chancePositivo
            : isActionable
            ? 70
            : 45;
        const confianca = data.confianca || `${chancePositivo}%`;
        const payout = data.payout || "Não visível";
        const precoReferencia =
          data.precoAtual && data.precoAtual !== "Não visível"
            ? data.precoAtual
            : undefined;
        const { valorEntrada, retornoEstimado } = computeEntryValues(
          chancePositivo,
          payout,
          bankrollCfg.bankroll,
          bankrollCfg.riskPercent
        );

        const rawRelatorio = data.relatorio || {
          retRevStatus: "NEUTRO" as const,
          retRevNivel: "Zona Neutra",
          retRevLeitura: "Sem extremo ±9/±10 confirmado.",
          feStatus: "NEUTRO" as const,
          feGatilho: "Sem gatilho FE ativo",
          feLeitura: "Aguardando cruzamento ou engolfo confirmado.",
          confluencia: data.motivo || "Sem alinhamento simultâneo.",
          filtroQualidade: "Filtro seletivo ativo.",
          classificacaoFinal: "AGUARDAR" as MarketClassification,
        };

        const signalObj: TradeSignal = {
          id: signalId,
          candleNumero: nextCandleNumber,
          candleKey: targetMeta.candleKey,
          hora: new Date().toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
          horarioEntrada: targetMeta.horarioEntrada,
          horarioVencimento: targetMeta.horarioVencimento,
          timeframe: effectiveTimeframe,
          operationalMode,
          sinal,
          setupIdeal: Boolean(data.setupIdeal && isActionable),
          chancePositivo,
          confianca,
          zona: data.zona || "Monitoramento RET e REV + FE",
          motivo:
            data.motivo ||
            rawRelatorio.confluencia ||
            "Avaliação RET e REV + FE.",
          ativo: data.ativo || "Não identificado",
          precoAtual: data.precoAtual || "Não visível",
          precoReferencia,
          taxaEntrada: data.taxaEntrada || "Abertura da próxima vela",
          payout,
          valorEntrada,
          retornoEstimado,
          moeda: bankrollCfg.currency,
          resultado: "PENDENTE",
          reportPending: false,
          executeAtMs: targetMeta.executeAtMs,
          expirationAtMs: targetMeta.expirationAtMs,
          atrasoProcessamentoMs,
          ocorrenciaSincronizacao: buildSyncNotes(atrasoProcessamentoMs),
          relatorio: {
            ...rawRelatorio,
            candleNumero: nextCandleNumber,
          },
        };

        setCurrentSignal(signalObj);
        if (isActionable) {
          broadcastSignalToExtension(
            signalObj,
            targetMeta.executeAtMs,
            targetMeta.expirationAtMs
          );
          if (soundEnabled) {
            playSignalSound(signalObj.sinal);
          }
          ensureSignalInHistory(signalObj);
        }
      } catch (err: unknown) {
        if (emittedQuickSignal) {
          const lockedId = emittedQuickSignal.id;
          setCurrentSignal((prev) =>
            prev && prev.id === lockedId
              ? { ...prev, reportPending: false }
              : prev
          );
          setHistory((prev) =>
            prev.map((item) =>
              item.id === lockedId ? { ...item, reportPending: false } : item
            )
          );
        } else {
          const message =
            err instanceof Error ? err.message : "Erro ao processar análise.";
          setErrorMsg(message);
        }
      } finally {
        setIsAnalyzing(false);
      }
    },
    [
      timeframe,
      autoMode,
      operationalMode,
      soundEnabled,
      bankrollCfg,
      broadcastSignalToExtension,
      ensureSignalInHistory,
    ]
  );

  const captureFromStream = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }

    const maxWidth = 1280;
    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    const canvas = canvasRef.current;
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    lastContinuousScanAtRef.current = Date.now();
    analyzeBase64Image(dataUrl);
  }, [analyzeBase64Image]);

  const disconnectBrokerTab = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsStreamConnected(false);
  }, []);

  const handleToggleRobot = useCallback(() => {
    window.postMessage(
      { source: "ORBIT_TRADER_APP", type: "CANCEL_SCHEDULED_SIGNAL" },
      window.location.origin
    );
    lastAutoCandleSlotRef.current = -1;
    setCurrentSignal(null);
    setErrorMsg("");

    if (isRobotRunning) {
      stopCycleAnchor();
      setIsRobotRunning(false);
      setTimeLeftStr("00:00");
      setSecondsRemaining(0);
      setCycleCandleIndex(0);
      setM1SecondsRemaining(0);
      setTargetHorarioEntrada("--:--:--");
      setTargetHorarioVencimento("--:--:--");
      setCurrentCandleKey(`CICLO-${timeframe}-PARADO`);
      return;
    }

    startCycleAnchor(timeframe, totalClockOffsetRef.current);
    setAutoCapture(true);
    setIsRobotRunning(true);
    if (!extensionConnected) {
      setExtensionStatusText(
        "Robô iniciado. Ative a extensão nesta aba para permitir a entrada automática na Pocket Option."
      );
    }
  }, [isRobotRunning, timeframe, extensionConnected]);

  const handleTimeframeChange = useCallback(
    (nextTimeframe: Timeframe) => {
      if (nextTimeframe === timeframe) return;
      window.postMessage(
        { source: "ORBIT_TRADER_APP", type: "CANCEL_SCHEDULED_SIGNAL" },
        window.location.origin
      );
      lastAutoCandleSlotRef.current = -1;
      setCurrentSignal(null);
      setTimeframe(nextTimeframe);
      if (isRobotRunning) {
        startCycleAnchor(nextTimeframe, totalClockOffsetRef.current);
      }
    },
    [timeframe, isRobotRunning]
  );

  const connectBrokerTab = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setErrorMsg(
          "Captura de tela não disponível neste navegador. Use Ctrl + V ou envie um print manualmente."
        );
        return;
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      lastAutoCandleSlotRef.current = -1;
      setIsStreamConnected(true);
      setAutoCapture(true);
      setErrorMsg("");
      setShowOpenTabAction(false);
      lastContinuousScanAtRef.current = Date.now();

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          streamRef.current = null;
          setIsStreamConnected(false);
        };
      }
    } catch (err: unknown) {
      const domErr = err as { name?: string; message?: string };
      const msg = (domErr?.message || "").toLowerCase();
      const blockedByIframePolicy =
        isInsideIframe &&
        (domErr?.name === "NotAllowedError" ||
          msg.includes("permissions policy") ||
          msg.includes("disallowed"));

      if (blockedByIframePolicy) {
        setDisplayCaptureBlockedRuntime(true);
        setShowOpenTabAction(true);
        setErrorMsg(
          "O espelhamento de tela é bloqueado dentro da janela embutida (iframe) pelo navegador. Abra o painel em uma nova aba para espelhar a Pocket Option ao vivo, ou use Ctrl + V / Enviar Print aqui mesmo."
        );
      } else {
        setShowOpenTabAction(false);
        setErrorMsg(
          "Captura cancelada ou bloqueada pelo navegador. Você pode colar prints diretamente com Ctrl + V."
        );
      }
    }
  }, [isInsideIframe]);

  // Clipboard paste (Ctrl + V)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/")) {
          const file = items[i].getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = (event) => {
            const result = event.target?.result;
            if (typeof result === "string") {
              analyzeBase64Image(result);
            }
          };
          reader.readAsDataURL(file);
          break;
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [analyzeBase64Image]);

  const processFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        setErrorMsg("Selecione um arquivo de imagem válido (PNG, JPG ou WEBP).");
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result;
        if (typeof result === "string") {
          analyzeBase64Image(result);
        }
      };
      reader.readAsDataURL(file);
    },
    [analyzeBase64Image]
  );

  const prepareAutomaticCycleEntry = useCallback(
    (meta: TargetCandleMeta) => {
      const analyzedSignal = currentSignalRef.current;
      if (analyzedSignal?.candleKey === meta.candleKey && !analyzedSignal.isSimulation && (analyzedSignal.sinal === "COMPRA" || analyzedSignal.sinal === "VENDA")) {
        broadcastSignalToExtension(analyzedSignal, meta.executeAtMs, meta.expirationAtMs);
        return;
      }
      const direction = lastForcedDirectionRef.current;
      const nextCandleNumber =
        historyRef.current.reduce(
          (max, item) => Math.max(max, item.candleNumero || 0),
          0
        ) + 1;
      const { valorEntrada, retornoEstimado } = computeEntryValues(
        55,
        "Não visível",
        bankrollCfg.bankroll,
        bankrollCfg.riskPercent
      );
      const automaticSignal: TradeSignal = {
        id: Date.now(),
        candleNumero: nextCandleNumber,
        candleKey: meta.candleKey,
        hora: formatClock(Date.now()),
        horarioEntrada: meta.horarioEntrada,
        horarioVencimento: meta.horarioVencimento,
        timeframe,
        operationalMode,
        sinal: direction,
        setupIdeal: false,
        chancePositivo: 55,
        confianca: "55%",
        zona: "Entrada operacional da 5ª vela",
        motivo:
          "Entrada automática garantida na 5ª vela; a análise da 4ª vela pode atualizar somente a direção.",
        ativo: "Não identificado",
        precoAtual: "Não visível",
        taxaEntrada: "Abertura da 5ª vela",
        payout: "Não visível",
        valorEntrada,
        retornoEstimado,
        moeda: bankrollCfg.currency,
        resultado: "PENDENTE",
        reportPending: false,
        executeAtMs: meta.executeAtMs,
        expirationAtMs: meta.expirationAtMs,
        relatorio: {
          candleNumero: nextCandleNumber,
          retRevStatus: "NEUTRO",
          retRevNivel: "Aguardando leitura da 4ª vela",
          retRevLeitura: "A entrada não depende da disponibilidade da análise.",
          feStatus: "NEUTRO",
          feGatilho: "Aguardando leitura da 4ª vela",
          feLeitura: "A direção será atualizada se a análise responder a tempo.",
          confluencia: "Entrada automática na abertura da 5ª vela.",
          filtroQualidade: `Modo Operacional ${timeframe} (4ª→5ª vela)`,
          classificacaoFinal:
            direction === "COMPRA" ? "SINAL IDEAL COMPRA" : "SINAL IDEAL VENDA",
        },
      };

      setCurrentSignal(automaticSignal);
      ensureSignalInHistory(automaticSignal);
      broadcastSignalToExtension(
        automaticSignal,
        meta.executeAtMs,
        meta.expirationAtMs
      );
      if (soundEnabled) playSignalSound(direction);
    },
    [
      timeframe,
      operationalMode,
      bankrollCfg,
      soundEnabled,
      broadcastSignalToExtension,
      ensureSignalInHistory,
    ]
  );

  // Synchronized clock + automatic entry scheduler in the selected timeframe.
  useEffect(() => {
    const intervalMin = getTimeframeMinutes(timeframe);

    const updateClock = () => {
      const offsetMs = totalClockOffsetRef.current;
      const meta = getTargetMeta(timeframe, autoMode, offsetMs);
      setCycleCandleIndex(meta.cycleCandleIndex);
      setM1SecondsRemaining(meta.m1SecondsRemaining);
      setTargetHorarioEntrada(meta.horarioEntrada);
      setTargetHorarioVencimento(meta.horarioVencimento);
      setCurrentCandleKey(meta.candleKey);

      if (!isRobotRunning) {
        setSecondsRemaining(0);
        setTimeLeftStr("00:00");
        return;
      }

      if (autoMode === "CICLO_5M_V4_V5") {
        const remMin = Math.floor(meta.secondsUntilEntry / 60);
        const remSec = meta.secondsUntilEntry % 60;
        setSecondsRemaining(meta.secondsUntilEntry);
        setTimeLeftStr(
          `${String(remMin).padStart(2, "0")}:${String(remSec).padStart(2, "0")}`
        );

        if (!autoCapture) return;

        // Read the chart ~20s before V4 closes so the AI decides COMPRA/VENDA before V5.
        const ANALYSIS_LEAD_SECONDS = 20;
        if (
          meta.cycleCandleIndex === 4 &&
          meta.m1SecondsRemaining <= ANALYSIS_LEAD_SECONDS &&
          meta.m1SecondsRemaining > triggerSeconds + 1 &&
          lastAnalysisSlotRef.current !== meta.slotIndex &&
          isStreamConnected &&
          !isAnalyzing
        ) {
          lastAnalysisSlotRef.current = meta.slotIndex;
          captureFromStream();
        }

        const shouldPrepareEntry =
          meta.cycleCandleIndex === 4 &&
          meta.m1SecondsRemaining > 0 &&
          lastAutoCandleSlotRef.current !== meta.slotIndex;

        if (shouldPrepareEntry) {
          lastAutoCandleSlotRef.current = meta.slotIndex;
          prepareAutomaticCycleEntry(meta);
        }
        return;
      }

      const now = new Date(Date.now() + offsetMs);
      const min = now.getMinutes();
      const sec = now.getSeconds();
      const remMin = intervalMin - 1 - (min % intervalMin);
      const remSec = 59 - sec;
      const totalRem = remMin * 60 + remSec;

      setSecondsRemaining(totalRem);
      setTimeLeftStr(
        `${String(remMin).padStart(2, "0")}:${String(remSec).padStart(2, "0")}`
      );

      if (!autoCapture || !isStreamConnected || isAnalyzing) return;

      if (autoMode === "VELA") {
        const candleSlot = Math.floor(now.getTime() / (intervalMin * 60 * 1000));
        if (
          totalRem <= triggerSeconds &&
          totalRem > 0 &&
          lastAutoCandleSlotRef.current !== candleSlot
        ) {
          lastAutoCandleSlotRef.current = candleSlot;
          captureFromStream();
        }
      } else {
        const periodMs = autoMode === "30S" ? 30000 : 60000;
        const elapsedMs = Date.now() - lastContinuousScanAtRef.current;
        const remainingSec = Math.max(
          0,
          Math.ceil((periodMs - elapsedMs) / 1000)
        );
        setNextContinuousIn(remainingSec);

        if (elapsedMs >= periodMs) captureFromStream();
      }
    };

    updateClock();
    const timer = setInterval(updateClock, 500);
    return () => clearInterval(timer);
  }, [
    timeframe,
    autoCapture,
    autoMode,
    isRobotRunning,
    isStreamConnected,
    triggerSeconds,
    isAnalyzing,
    captureFromStream,
    prepareAutomaticCycleEntry,
  ]);

  // Automatic visual WIN/LOSS/EMPATE verification at real 5m expiration when screen mirroring is active
  useEffect(() => {
    if (!isStreamConnected) return;

    const checkPendingCandles = async () => {
      if (!videoRef.current || !canvasRef.current) return;
      const video = videoRef.current;
      if (video.videoWidth === 0 || video.videoHeight === 0) return;

      const nowMs = Date.now();
      const dueItem = historyRef.current.find(
        (item) =>
          item.resultado === "PENDENTE" &&
          (item.sinal === "COMPRA" || item.sinal === "VENDA") &&
          typeof item.expirationAtMs === "number" &&
          nowMs >= item.expirationAtMs + 4000 &&
          nowMs <= item.expirationAtMs + 120000 &&
          !verifiedResultKeysRef.current.has(item.candleKey)
      );

      if (!dueItem) return;
      verifiedResultKeysRef.current.add(dueItem.candleKey);

      const maxWidth = 1280;
      const scale =
        video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
      const canvas = canvasRef.current;
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const snapshot = canvas.toDataURL("image/jpeg", 0.8);

      try {
        const result = await fetchJsonWithTimeout<VerifyCandleResultResponse>(
          "/api/verify-candle-result",
          {
            imageDataUrl: snapshot,
            timeframe: dueItem.timeframe,
            horarioEntrada: dueItem.horarioEntrada,
            horarioVencimento: dueItem.horarioVencimento,
            precoReferencia:
              dueItem.precoEfetivoEntrada ||
              dueItem.precoReferencia ||
              dueItem.precoAtual,
            sinal: dueItem.sinal,
            operationalMode: dueItem.operationalMode || operationalMode,
          },
          15000
        );
        if (
          result.resultado === "WIN" ||
          result.resultado === "LOSS" ||
          result.resultado === "EMPATE"
        ) {
          const color =
            result.candleColor === "VERDE" ||
            result.candleColor === "VERMELHA" ||
            result.candleColor === "DOJI"
              ? result.candleColor
              : undefined;
          applyAutoTradeResult(dueItem.candleKey, result.resultado, color, {
            precoFinal: result.precoFinal,
            diferencaPreco: result.diferencaPreco,
            direcaoMovimento: result.direcaoMovimento,
          });
        }
      } catch {
        // Keep pending if visual verification fails
      }
    };

    const id = window.setInterval(checkPendingCandles, 4000);
    return () => window.clearInterval(id);
  }, [isStreamConnected, operationalMode, applyAutoTradeResult]);

  const markTradeResult = useCallback((id: number, res: TradeResult) => {
    setHistory((prev) =>
      prev.map((item) => (item.id === id ? { ...item, resultado: res } : item))
    );
    setCurrentSignal((prev) =>
      prev && prev.id === id ? { ...prev, resultado: res } : prev
    );
  }, []);

  const activeCandleSignal = useMemo(() => {
    if (!currentSignal) return null;
    if (currentSignal.sinal !== "COMPRA" && currentSignal.sinal !== "VENDA") {
      return null;
    }

    const nowMs = Date.now();
    const justEnteredCandle =
      typeof currentSignal.executeAtMs === "number" &&
      nowMs >= currentSignal.executeAtMs &&
      nowMs - currentSignal.executeAtMs <= 25000;

    if (
      currentSignal.candleKey === currentCandleKey ||
      justEnteredCandle ||
      currentSignal.isSimulation
    ) {
      return currentSignal;
    }
    return null;
  }, [currentSignal, currentCandleKey]);

  const simulateAlertPreview = () => {
    const direction: "COMPRA" | "VENDA" = Math.random() > 0.5 ? "COMPRA" : "VENDA";
    const chancePositivo = 78;
    const payout = "92%";
    const {
      horarioEntrada,
      horarioVencimento,
      candleKey,
      executeAtMs,
      expirationAtMs,
    } = getTargetMeta(timeframe, autoMode, totalClockOffsetRef.current);
    const nextNum =
      history.reduce((max, item) => Math.max(max, item.candleNumero || 0), 0) + 1;
    const { valorEntrada, retornoEstimado } = computeEntryValues(
      chancePositivo,
      payout,
      bankrollCfg.bankroll,
      bankrollCfg.riskPercent
    );

    const mock: TradeSignal = {
      id: Date.now(),
      candleNumero: nextNum,
      candleKey: `sim-${candleKey}-${Date.now()}`,
      hora: new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
      horarioEntrada,
      horarioVencimento,
      timeframe: timeframe,
      operationalMode,
      sinal: direction,
      setupIdeal: true,
      chancePositivo,
      confianca: `${chancePositivo}%`,
      zona:
        direction === "COMPRA"
          ? "4 velas M1 + RET e REV (-9.6) + FE Compra (Simulação)"
          : "4 velas M1 + RET e REV (+9.5) + FE Venda (Simulação)",
      motivo:
        direction === "COMPRA"
          ? `Ciclo 4ª→5ª vela: hipótese compradora para vencimento em ${timeframe}.`
          : `Ciclo 4ª→5ª vela: hipótese vendedora para vencimento em ${timeframe}.`,
      ativo: "EUR/USD OTC",
      precoAtual: "1.08425",
      precoReferencia: "1.08425",
      taxaEntrada: "1.08425",
      payout,
      valorEntrada,
      retornoEstimado,
      moeda: bankrollCfg.currency,
      resultado: "PENDENTE",
      isSimulation: true,
      executeAtMs,
      expirationAtMs,
      atrasoProcessamentoMs: 420,
      relatorio: {
        candleNumero: nextNum,
        retRevStatus: direction,
        retRevNivel:
          direction === "COMPRA"
            ? "Extremo Inferior (-9.6 / -10)"
            : "Extremo Superior (+9.5 / +10)",
        retRevLeitura:
          direction === "COMPRA"
            ? `Candle esticado abaixo da média MBA(5) na 4ª vela ${timeframe}.`
            : `Candle esticado acima da média MBA(5) na 4ª vela ${timeframe}.`,
        feStatus: direction,
        feGatilho:
          direction === "COMPRA"
            ? "FE COMPRA · Cruzamento 1/34/6 + Engolfo acima EMA 3/6"
            : "FE VENDA · Cruzamento 1/34/6 + Engolfo abaixo EMA 3/6",
        feLeitura:
          direction === "COMPRA"
            ? "Buffer 1 cruzou acima do Buffer 2 (EMA 6) com força compradora."
            : "Buffer 1 cruzou abaixo do Buffer 2 (EMA 6) com força vendedora.",
        confluencia:
          `Hipótese técnica registrada na 4ª vela para acompanhamento na 5ª vela e vencimento em ${timeframe}.`,
        filtroQualidade: `Modo Operacional ${timeframe} · Simulação`,
        classificacaoFinal:
          direction === "COMPRA" ? "SINAL IDEAL COMPRA" : "SINAL IDEAL VENDA",
      },
    };

    setErrorMsg("");
    setCurrentSignal(mock);
    broadcastSignalToExtension(mock, executeAtMs, expirationAtMs, false);
    if (soundEnabled) {
      playSignalSound(mock.sinal);
    }
  };

  const baseStake = useMemo(() => {
    const { valorEntrada } = computeEntryValues(
      85,
      "85%",
      bankrollCfg.bankroll,
      bankrollCfg.riskPercent
    );
    return valorEntrada;
  }, [bankrollCfg]);

  const currencyPrefix = bankrollCfg.currency === "BRL" ? "R$" : "$";

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col">
      {/* TOP BAR CONTRACT: 3 zones separated by gap-8 */}
      <header className="border-b border-slate-800/90 bg-[#0c1220] px-6 py-4">
        <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-8">
          <a
            href="#mesa"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Orbit Trader
          </a>

          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400"
          >
            <a
              href="#mesa"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Mesa de Sinais
            </a>
            <a
              href="#captura"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Captura
            </a>
            <a
              href="#historico"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Histórico
            </a>
            <a
              href="#regras"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Regras
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            {isStreamConnected ? (
              <button
                type="button"
                onClick={captureFromStream}
                disabled={isAnalyzing}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? "Analisando..." : "Capturar Agora"}
              </button>
            ) : displayCaptureBlocked ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isAnalyzing}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzing ? "Analisando..." : "Enviar Print"}
              </button>
            ) : (
              <button
                type="button"
                onClick={connectBrokerTab}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Conectar Aba
              </button>
            )}
          </div>
        </div>
      </header>

      {/* WORKSPACE TOOLBAR */}
      <div className="border-b border-slate-800/70 bg-[#0a0f1b] px-6 py-3">
        <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-medium text-slate-200">
              {autoMode === "CICLO_5M_V4_V5"
                ? `Ciclo ${timeframe} (4ª → 5ª vela) · Vencimento ${timeframe}`
                : "Estratégia RET e REV + FE"}
            </span>
            <span aria-hidden="true">·</span>
            <span>{timeframe} (4 velas) + contexto visível + RET e REV / FE</span>
            <span aria-hidden="true">·</span>
            <span>
              {autoMode === "CICLO_5M_V4_V5"
                ? "Modo Operacional (entrada toda 5ª vela)"
                : "Modo Seletivo"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Segmented Timeframe Selector */}
            <div
              role="group"
              aria-label="Selecionar timeframe"
              className="flex items-center gap-1 p-1 rounded-lg bg-[#0e1525] border border-slate-800"
            >
              {(["M1", "M5", "M15"] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => handleTimeframeChange(tf)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    timeframe === tf
                      ? "bg-emerald-500 text-slate-950"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {tf} ({tf === "M1" ? "1m" : tf === "M5" ? "5m" : "15m"})
                </button>
              ))}
            </div>

            {/* Auto-capture cadence selector */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0e1525] border border-slate-800 text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <label htmlFor="auto-mode" className="text-slate-400 whitespace-nowrap">
                Modo:
              </label>
              <select
                id="auto-mode"
                value={autoMode}
                onChange={(e) => {
                  lastContinuousScanAtRef.current = Date.now();
                  lastAutoCandleSlotRef.current = -1;
                  setAutoMode(e.target.value as AutoCaptureMode);
                }}
                className="bg-transparent text-slate-100 font-semibold focus:outline-none cursor-pointer"
              >
                <option value="CICLO_5M_V4_V5" className="bg-[#0e1525] text-white">
                  Ciclo {timeframe} (4ª → 5ª vela)
                </option>
                <option value="VELA" className="bg-[#0e1525] text-white">
                  Todas as velas (Seletivo)
                </option>
                <option value="30S" className="bg-[#0e1525] text-white">
                  A cada 30s
                </option>
                <option value="60S" className="bg-[#0e1525] text-white">
                  A cada 60s
                </option>
              </select>

              {(autoMode === "VELA" || autoMode === "CICLO_5M_V4_V5") && (
                <select
                  aria-label="Janela de disparo antes do fechamento da vela"
                  value={triggerSeconds}
                  onChange={(e) => setTriggerSeconds(Number(e.target.value))}
                  className="bg-transparent text-emerald-400 font-mono font-semibold focus:outline-none cursor-pointer pl-1 border-l border-slate-800"
                >
                  <option value={1} className="bg-[#0e1525] text-white">
                    1s antes
                  </option>
                  <option value={2} className="bg-[#0e1525] text-white">
                    2s antes
                  </option>
                  <option value={3} className="bg-[#0e1525] text-white">
                    3s antes
                  </option>
                  <option value={5} className="bg-[#0e1525] text-white">
                    5s antes
                  </option>
                  <option value={6} className="bg-[#0e1525] text-white">
                    6s antes
                  </option>
                  <option value={7} className="bg-[#0e1525] text-white">
                    7s antes
                  </option>
                  <option value={8} className="bg-[#0e1525] text-white">
                    8s antes
                  </option>
                  <option value={10} className="bg-[#0e1525] text-white">
                    10s antes
                  </option>
                  <option value={12} className="bg-[#0e1525] text-white">
                    12s antes
                  </option>
                </select>
              )}
            </div>

            {/* Audio toggle */}
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                soundEnabled
                  ? "bg-[#0e1525] border-slate-700 text-emerald-400 hover:border-slate-600"
                  : "bg-[#0e1525] border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
              title="Alternar alerta sonoro"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{soundEnabled ? "Som ativo" : "Mudo"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* MAIN WORKSPACE */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-6 py-6 flex flex-col gap-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: TIMER + BANKROLL + CAPTURE + PREVIEW */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            <CandleTimer
              timeframe={timeframe}
              timeLeftStr={timeLeftStr}
              secondsRemaining={secondsRemaining}
              triggerSeconds={triggerSeconds}
              autoCapture={autoCapture}
              autoMode={autoMode}
              cycleCandleIndex={cycleCandleIndex}
              m1SecondsRemaining={m1SecondsRemaining}
              targetHorarioEntrada={targetHorarioEntrada}
              targetHorarioVencimento={targetHorarioVencimento}
              isStreamConnected={isStreamConnected}
              isRobotRunning={isRobotRunning}
              isExtensionConnected={extensionConnected}
              isAnalyzing={isAnalyzing}
              nextContinuousIn={nextContinuousIn}
              activeCandleSignal={activeCandleSignal}
              isWaitingSignal={currentSignal?.sinal === "AGUARDAR"}
              onToggleRobot={handleToggleRobot}
            />

            {/* AUTOMATIC BANKROLL / STAKE MANAGER */}
            <section
              aria-label="Gestão automática de valores de entrada"
              className="bg-[#0e1525] border border-slate-800/90 rounded-xl p-5 flex flex-col gap-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h2 className="font-display text-sm font-bold text-white">
                    Gestão Automática de Entrada
                  </h2>
                </div>
                <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                  Entrada base: {currencyPrefix} {baseStake.toFixed(2)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="bankroll-currency"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Moeda
                  </label>
                  <select
                    id="bankroll-currency"
                    value={bankrollCfg.currency}
                    onChange={(e) =>
                      setBankrollCfg((prev) => ({
                        ...prev,
                        currency: e.target.value as CurrencyCode,
                      }))
                    }
                    className="w-full bg-[#090d16] border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-emerald-500/70"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="BRL">BRL (R$)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="bankroll-amount"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Sua Banca
                  </label>
                  <input
                    id="bankroll-amount"
                    type="number"
                    min="1"
                    step="any"
                    value={bankrollCfg.bankroll}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setBankrollCfg((prev) => ({
                        ...prev,
                        bankroll: Number.isNaN(val) ? 0 : Math.max(0, val),
                      }));
                    }}
                    className="w-full bg-[#090d16] border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono font-semibold text-white focus:outline-none focus:border-emerald-500/70"
                  />
                </div>

                <div>
                  <label
                    htmlFor="risk-percent"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Risco / Entrada
                  </label>
                  <select
                    id="risk-percent"
                    value={bankrollCfg.riskPercent}
                    onChange={(e) =>
                      setBankrollCfg((prev) => ({
                        ...prev,
                        riskPercent: Number(e.target.value),
                      }))
                    }
                    className="w-full bg-[#090d16] border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono font-semibold text-white focus:outline-none focus:border-emerald-500/70"
                  >
                    <option value={1}>1% (Conserv.)</option>
                    <option value={2}>2% (Padrão)</option>
                    <option value={3}>3% (Moderado)</option>
                    <option value={5}>5% (Agressivo)</option>
                  </select>
                </div>
              </div>
            </section>

            {/* BROKER CONNECTION & LIVE MONITOR */}
            <section
              id="captura"
              aria-label="Conexão Pocket Option e Monitor Ao Vivo"
              className="bg-[#0e1525] border border-slate-800/90 rounded-xl p-5 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-white">
                  Corretora &amp; Monitor Ao Vivo
                </h2>
                <span className="text-xs text-slate-400">
                  {isStreamConnected ? "Espelhamento ativo" : "Ctrl + V disponível"}
                </span>
              </div>

              <video
                ref={videoRef}
                muted
                playsInline
                className={`w-full aspect-video rounded-lg border border-slate-800 bg-black object-contain ${
                  isStreamConnected ? "block" : "hidden"
                }`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {!isStreamConnected ? (
                <div className="flex flex-col gap-3">
                  {displayCaptureBlocked ? (
                    <>
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100 leading-relaxed">
                        <strong className="font-semibold text-amber-300">
                          Espelhamento bloqueado nesta janela embutida:
                        </strong>{" "}
                        o preview do AI Studio impede captura de tela dentro de iframe.
                        Use o botão <strong>Abrir em nova aba</strong> (no topo direito do
                        preview ou abaixo) para ativar o monitoramento automático RET e REV + FE, ou
                        envie um print com{" "}
                        <kbd className="px-1 py-0.5 rounded bg-black/30 font-mono whitespace-nowrap">
                          Ctrl + V
                        </kbd>{" "}
                        aqui mesmo.
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <a
                          href="https://pocketoption.com/en/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2.5 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>1. Abrir Pocket Option</span>
                        </a>

                        <a
                          href={window.location.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2.5 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>2. Abrir em Nova Aba</span>
                        </a>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Entre com seu login na aba oficial da Pocket Option e clique em{" "}
                        <strong className="text-slate-200">Espelhar Aba Aqui</strong> para
                        monitorar o gráfico e receber sinal só nos pontos ideais (RET e REV + FE):
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <a
                          href="https://pocketoption.com/en/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2.5 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>1. Abrir Pocket Option</span>
                        </a>

                        <button
                          type="button"
                          onClick={connectBrokerTab}
                          className="py-2.5 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Monitor className="w-3.5 h-3.5 shrink-0" />
                          <span>2. Espelhar Aba Aqui</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-emerald-400 font-medium">
                      Espelhamento ativo · monitorando pontos ideais RET+FE
                    </span>
                    <button
                      type="button"
                      onClick={disconnectBrokerTab}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      <MonitorOff className="w-3.5 h-3.5" />
                      Desconectar
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={captureFromStream}
                    disabled={isAnalyzing}
                    className="w-full py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>
                      {isAnalyzing
                        ? "Checando RET e REV + FE..."
                        : "Checar Confluência Agora"}
                    </span>
                  </button>

                  <label className="flex items-center justify-between bg-[#090d16] border border-slate-800 px-3.5 py-2.5 rounded-lg cursor-pointer">
                    <span className="text-xs text-slate-300">
                      {autoMode === "CICLO_5M_V4_V5"
                        ? `Avaliar na 4ª vela ${timeframe} (${triggerSeconds}s antes da 5ª)`
                        : autoMode === "VELA"
                        ? `Monitorar fechamento (${triggerSeconds}s antes)`
                        : `Varredura contínua (a cada ${autoMode === "30S" ? "30s" : "60s"})`}
                    </span>
                    <input
                      type="checkbox"
                      checked={autoCapture}
                      onChange={(e) => {
                        lastContinuousScanAtRef.current = Date.now();
                        setAutoCapture(e.target.checked);
                      }}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </label>
                </div>
              )}

              {/* Paste & Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(false);
                  processFile(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`border border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors ${
                  isDraggingOver
                    ? "border-emerald-400 bg-emerald-500/10"
                    : "border-slate-700 hover:border-slate-500 bg-[#090d16]/60"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    processFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                  className="hidden"
                />
                <ClipboardPaste className="w-5 h-5 text-slate-400 mx-auto mb-2" />
                <p className="text-xs font-medium text-slate-200">
                  Pressione{" "}
                  <kbd className="px-1.5 py-0.5 bg-slate-800 rounded text-emerald-400 font-mono whitespace-nowrap">
                    Ctrl + V
                  </kbd>{" "}
                  para colar o print do gráfico
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Ou arraste / clique aqui para selecionar uma imagem
                </p>
              </div>

              <button
                type="button"
                onClick={simulateAlertPreview}
                className="text-xs text-slate-400 hover:text-slate-200 underline underline-offset-4 text-center self-center transition-colors cursor-pointer"
              >
                Prévia de relatório e alerta sonoro (simulação)
              </button>
            </section>

            {/* CHROME EXTENSION AUTO-CLICK DOWNLOAD */}
            <section
              aria-label="Extensão Chrome de Auto-Clique Pocket Option"
              className="bg-[#0e1525] border border-slate-800/90 rounded-xl p-5 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Puzzle className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h2 className="font-display text-sm font-bold text-white">
                    Extensão Auto-Clique (.ZIP)
                  </h2>
                </div>
                <span
                  className={`text-xs font-medium ${
                    isExtensionOutdated
                      ? "text-amber-300"
                      : extensionConnected
                      ? "text-emerald-400"
                      : "text-slate-400"
                  }`}
                >
                  {isExtensionOutdated
                    ? `Versão antiga (${extensionVersion || "1.0/1.1"}) — atualize`
                    : extensionConnected
                    ? `Extensão v${extensionVersion} conectada`
                    : "Chrome / Edge"}
                </span>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">
                Quando sair um sinal ideal (<strong className="text-slate-200">COMPRA</strong> ou{" "}
                <strong className="text-slate-200">VENDA</strong>), a extensão clica automaticamente
                em BUY ou SELL na aba da Pocket Option no início da próxima vela (com{" "}
                <strong className="text-slate-200">Modo Demo Seguro</strong> ativo por padrão).
              </p>

              {isExtensionOutdated && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 leading-relaxed">
                  Seu Chrome ainda está rodando uma versão antiga da extensão. Remova a antiga em{" "}
                  <span className="font-mono">chrome://extensions</span>, carregue a pasta da{" "}
                  <strong>v1.3.3</strong> e recarregue esta página (F5).
                </div>
              )}

              {extensionStatusText && (
                <div className="rounded-lg border border-slate-800 bg-[#090d16] px-3 py-2 text-xs text-emerald-300">
                  {extensionStatusText}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090d16] px-3 py-2 text-xs">
                <div className="text-slate-300">
                  <span>Sinc. relógio: </span>
                  <strong className="text-emerald-400 font-mono">
                    NTP{Math.abs(serverClockOffsetMs) >= 1000
                      ? ` (${serverClockOffsetMs > 0 ? "+" : ""}${Math.round(
                          serverClockOffsetMs / 1000
                        )}s PC)`
                      : ""}
                  </strong>
                </div>
                <div className="flex items-center gap-1.5">
                  <label htmlFor="clock-adjust" className="text-slate-400">
                    Ajuste fino:
                  </label>
                  <select
                    id="clock-adjust"
                    value={clockAdjustSeconds}
                    onChange={(e) => setClockAdjustSeconds(Number(e.target.value))}
                    className="bg-[#0e1525] border border-slate-700 rounded px-1.5 py-0.5 text-slate-100 font-mono text-xs focus:outline-none cursor-pointer"
                  >
                    {[-15, -12, -11, -10, -8, -5, -3, -2, -1, 0, 1, 2, 3, 5, 8, 10, 11, 12, 15].map(
                      (sec) => (
                        <option key={sec} value={sec}>
                          {sec > 0 ? `+${sec}s` : `${sec}s`}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  onClick={downloadExtension}
                  className="flex-1 text-xs"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Baixar Extensão v1.3.3 (.ZIP)</span>
                </Button>

                <button
                  type="button"
                  onClick={() => testExtensionClick("COMPRA")}
                  className="py-2.5 px-3.5 rounded-lg bg-emerald-900/60 hover:bg-emerald-800 border border-emerald-700 text-emerald-100 font-semibold text-xs transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Testar COMPRA (Demo)</span>
                </button>
                <button
                  type="button"
                  onClick={() => testExtensionClick("VENDA")}
                  className="py-2.5 px-3.5 rounded-lg bg-rose-900/60 hover:bg-rose-800 border border-rose-700 text-rose-100 font-semibold text-xs transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Testar VENDA (Demo)</span>
                </button>
              </div>

              <ol className="text-[11px] text-slate-400 space-y-1 pl-4 list-decimal leading-relaxed">
                <li>Extraia o arquivo ZIP baixado em uma pasta no seu computador.</li>
                <li>
                  Abra <span className="font-mono text-slate-200">chrome://extensions</span> e ative
                  o <strong>Modo do desenvolvedor</strong>.
                </li>
                <li>
                  Clique em <strong>Carregar sem compactação</strong>, selecione a pasta e recarregue esta aba.
                </li>
              </ol>
            </section>

            {previewImage && (
              <section
                aria-label="Último gráfico analisado"
                className="bg-[#0e1525] border border-slate-800/90 rounded-xl p-4"
              >
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-medium text-slate-300">
                    Último Gráfico Analisado
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewImage(null)}
                    className="text-xs text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                  >
                    Ocultar
                  </button>
                </div>

                {previewLoadError ? (
                  <div className="h-40 rounded-lg border border-slate-800 bg-[#090d16] flex flex-col items-center justify-center text-xs text-slate-400 gap-1">
                    <Camera className="w-5 h-5 text-slate-500" />
                    <span>Pré-visualização indisponível</span>
                  </div>
                ) : (
                  <img
                    src={previewImage}
                    alt="Captura do gráfico analisado na última leitura"
                    referrerPolicy="no-referrer"
                    onError={() => setPreviewLoadError(true)}
                    className="w-full rounded-lg border border-slate-800 max-h-52 object-contain bg-black"
                  />
                )}
              </section>
            )}
          </div>

          {/* RIGHT COLUMN: SIGNAL CONFIRMATION + HISTORY LEDGER */}
          <div className="lg:col-span-7 flex flex-col gap-5">
            {errorMsg && (
              <div
                role="alert"
                className="bg-rose-500/10 border border-rose-500/40 text-rose-200 px-4 py-3 rounded-xl text-xs flex items-start justify-between gap-3"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{errorMsg}</span>
                  </div>
                  {showOpenTabAction && (
                    <div className="pl-6">
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Abrir Painel em Nova Aba</span>
                      </a>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg("");
                    setShowOpenTabAction(false);
                  }}
                  aria-label="Fechar aviso"
                  className="text-rose-300 hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <SignalCard
              currentSignal={currentSignal}
              currentCandleKey={currentCandleKey}
              secondsRemaining={secondsRemaining}
              triggerSeconds={triggerSeconds}
              operationalMode={operationalMode}
              timeframe={timeframe}
              isAnalyzing={isAnalyzing}
              isStreamConnected={isStreamConnected}
              isRobotRunning={isRobotRunning}
              displayCaptureBlocked={displayCaptureBlocked}
              onMarkResult={markTradeResult}
              onConnectTab={connectBrokerTab}
              onCaptureNow={captureFromStream}
              onTriggerUpload={() => fileInputRef.current?.click()}
            />

            <HistoryLedger
              history={history}
              currency={bankrollCfg.currency}
              timeframe={timeframe}
              onMarkResult={markTradeResult}
              onClearHistory={() => setHistory([])}
            />
          </div>
        </div>

        {/* OPERATIONAL DISCIPLINE RULES */}
        <section
          id="regras"
          aria-label="Regras operacionais do ciclo no tempo selecionado"
          className="border-t border-slate-800/80 pt-6 pb-4 grid grid-cols-1 md:grid-cols-3 gap-6"
        >
          <div className="space-y-1.5">
            <h4 className="font-display text-sm font-semibold text-white">
              01. Ciclo 4ª → 5ª Vela (M1 / M5 / M15)
            </h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              Na 4ª vela de {timeframe}, o motor lê o contexto visível e registra
              a direção antes da entrada automática na abertura da 5ª vela.
            </p>
          </div>
          <div className="space-y-1.5">
            <h4 className="font-display text-sm font-semibold text-white">
              02. Vencimento no Tempo Escolhido ({timeframe})
            </h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              M1 conta velas de 1 minuto, M5 de 5 minutos e M15 de 15 minutos.
              Cada entrada vence no mesmo tempo selecionado, com relógio sincronizado.
            </p>
          </div>
          <div className="space-y-1.5">
            <h4 className="font-display text-sm font-semibold text-white">
              03. Validação Estatística Completa
            </h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              Considera payout, empates (EMPATE), preço efetivo de entrada e
              vencimento real — tratando acertos como estatística e nunca lucro garantido.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
