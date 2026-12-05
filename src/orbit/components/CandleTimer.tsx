// @ts-nocheck -- imported verbatim from the original project
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  Pause,
  Play,
} from "lucide-react";
import type { AutoCaptureMode, Timeframe, TradeSignal } from "../types/trading";

interface CandleTimerProps {
  timeframe: Timeframe;
  timeLeftStr: string;
  secondsRemaining: number;
  triggerSeconds: number;
  autoCapture: boolean;
  autoMode: AutoCaptureMode;
  cycleCandleIndex: number;
  m1SecondsRemaining: number;
  targetHorarioEntrada: string;
  targetHorarioVencimento: string;
  isStreamConnected: boolean;
  isRobotRunning: boolean;
  isExtensionConnected: boolean;
  isAnalyzing: boolean;
  nextContinuousIn: number;
  activeCandleSignal: TradeSignal | null;
  isWaitingSignal: boolean;
  onToggleRobot: () => void;
}

export function CandleTimer({
  timeframe,
  timeLeftStr,
  secondsRemaining,
  triggerSeconds,
  autoCapture,
  autoMode,
  cycleCandleIndex,
  m1SecondsRemaining,
  targetHorarioEntrada,
  targetHorarioVencimento,
  isStreamConnected,
  isRobotRunning,
  isExtensionConnected,
  isAnalyzing,
  nextContinuousIn,
  activeCandleSignal,
  isWaitingSignal,
  onToggleRobot,
}: CandleTimerProps) {
  const isCycle = autoMode === "CICLO_5M_V4_V5";
  const timeframeMinutes = timeframe === "M1" ? 1 : timeframe === "M5" ? 5 : 15;
  const timeframeLabel = `${timeframeMinutes}m`;
  const totalCandleSeconds = timeframeMinutes * 60;
  const effectiveWindowSeconds = isCycle ? m1SecondsRemaining : secondsRemaining;
  const isInTriggerWindow =
    isRobotRunning &&
    (isCycle
      ? cycleCandleIndex === 4 && m1SecondsRemaining <= triggerSeconds
      : secondsRemaining <= triggerSeconds);

  const elapsedPercent = Math.min(
    100,
    Math.max(0, ((totalCandleSeconds - secondsRemaining) / totalCandleSeconds) * 100),
  );

  const hasIdealEntry =
    isRobotRunning &&
    activeCandleSignal &&
    (activeCandleSignal.sinal === "COMPRA" || activeCandleSignal.sinal === "VENDA");
  const signalSecondsRemaining = activeCandleSignal?.executeAtMs
    ? Math.max(0, Math.ceil((activeCandleSignal.executeAtMs - Date.now()) / 1000))
    : secondsRemaining;

  let statusLabel = "Robô parado · clique em Iniciar";
  if (isRobotRunning) {
    if (!autoCapture) {
      statusLabel = "Automação pausada";
    } else if (isCycle) {
      if (cycleCandleIndex === 4) {
        statusLabel = `Avalia na 4ª vela em ${Math.max(0, m1SecondsRemaining - triggerSeconds)}s`;
      } else if (cycleCandleIndex === 5) {
        statusLabel = "5ª vela ativa · entrada automática enviada";
      } else {
        statusLabel = `Ciclo ${timeframe} · vela ${cycleCandleIndex}/5 (avalia na 4ª)`;
      }
    } else if (!isStreamConnected) {
      statusLabel = "Aguardando espelhamento da aba";
    } else if (autoMode === "VELA") {
      statusLabel = `Checagem RET+FE aos ${triggerSeconds}s`;
    } else {
      statusLabel = `Varredura auto em ${nextContinuousIn}s`;
    }
  }

  return (
    <section
      aria-label="Relógio sincronizado da vela"
      className={`rounded-xl border p-5 transition-colors duration-200 ${
        hasIdealEntry
          ? activeCandleSignal.sinal === "COMPRA"
            ? "bg-emerald-950/35 border-emerald-500/50"
            : "bg-rose-950/35 border-rose-500/50"
          : isInTriggerWindow
            ? "bg-amber-500/10 border-amber-500/50"
            : "bg-[#0e1525] border-slate-800/90"
      }`}
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>
            {isCycle
              ? `Ciclo ${timeframeLabel} (4ª → 5ª vela) · ${isRobotRunning ? `${timeframe} ${cycleCandleIndex}/5` : "parado"}`
              : `Fechamento da vela ${timeframe}`}
          </span>
        </div>

        {isInTriggerWindow ? (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isCycle
                ? `Avaliando 4ª vela (${effectiveWindowSeconds}s)`
                : `Janela de checagem (${secondsRemaining}s)`}
            </span>
          </div>
        ) : (
          <span
            className={`text-right text-xs font-mono tabular-nums ${
              isRobotRunning && autoCapture ? "text-emerald-400" : "text-slate-400"
            }`}
          >
            {statusLabel}
          </span>
        )}
      </div>

      <div className="flex items-baseline justify-between gap-4">
        <span
          className={`text-4xl font-mono font-bold tracking-tight tabular-nums ${
            isInTriggerWindow ? "text-amber-300" : "text-white"
          }`}
        >
          {isRobotRunning ? timeLeftStr : "00:00"}
        </span>

        <div className="text-right text-xs text-slate-400">
          {isCycle ? (
            <div className="space-y-0.5">
              <div>
                Entrada 5ª vela:{" "}
                <strong className="text-slate-200 font-mono">
                  {isRobotRunning ? targetHorarioEntrada : "--:--:--"}
                </strong>
              </div>
              <div>
                Vencimento {timeframeLabel}:{" "}
                <strong className="text-emerald-400 font-mono">
                  {isRobotRunning ? targetHorarioVencimento : "--:--:--"}
                </strong>
              </div>
            </div>
          ) : (
            <>
              <span>Expiração: </span>
              <strong className="text-slate-200 font-semibold">
                {timeframeMinutes === 1 ? "1 minuto" : `${timeframeMinutes} minutos`}
              </strong>
            </>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onToggleRobot}
        className={`mt-4 w-full py-3 px-4 rounded-lg font-display font-bold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer ${
          isRobotRunning
            ? "bg-rose-500 hover:bg-rose-400 text-white"
            : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
        }`}
      >
        {isRobotRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        {isRobotRunning ? "Pausar robô" : "Iniciar robô"}
      </button>

      {isRobotRunning && (
        <p className={`mt-2 text-center text-[11px] ${isExtensionConnected ? "text-emerald-400" : "text-amber-300"}`}>
          {isExtensionConnected
            ? `Entrada automática pela extensão · 4 velas ${timeframe} → entrada na 5ª`
            : "Extensão não detectada: ative-a para o robô clicar na corretora"}
        </p>
      )}

      {isCycle ? (
        <div className="mt-4 grid grid-cols-5 gap-1.5" aria-label={`Progresso das 5 velas de ${timeframe}`}>
          {[1, 2, 3, 4, 5].map((step) => {
            const isCurrent = isRobotRunning && step === cycleCandleIndex;
            const isPast = isRobotRunning && step < cycleCandleIndex;
            const label = step === 4 ? "V4 · Avaliar" : step === 5 ? "V5 · Entrar" : `V${step}`;
            return (
              <div
                key={step}
                className={`rounded-md px-1.5 py-1 text-center text-[10px] font-mono font-semibold border transition-colors ${
                  isCurrent
                    ? step === 5
                      ? "bg-emerald-500 border-emerald-300 text-white animate-pulse"
                      : "bg-red-600/80 border-red-400 text-white"
                    : isPast
                      ? "bg-emerald-600/80 border-emerald-400 text-white"
                      : "bg-[#090d16] border-slate-800 text-slate-500"
                }`}
              >
                {label}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${isInTriggerWindow ? "bg-amber-400" : "bg-emerald-500"}`}
            style={{ width: `${isRobotRunning ? elapsedPercent : 0}%` }}
          />
        </div>
      )}

      {isRobotRunning && isAnalyzing && !hasIdealEntry && (
        <div className="mt-4 pt-3 border-t border-white/10 text-xs font-medium text-amber-200 flex items-center gap-2">
          <span className="w-3.5 h-3.5 border-2 border-amber-300 border-t-transparent rounded-full animate-spin shrink-0" />
          <span>
            {isCycle
              ? `Avaliando 4 velas ${timeframe} + contexto visível (RET+FE)...`
              : "Verificando confluência RET e REV + FE..."}
          </span>
        </div>
      )}

      {isRobotRunning && !isAnalyzing && !hasIdealEntry && isWaitingSignal && (
        <div className="mt-4 pt-3 border-t border-white/10 text-xs text-slate-400">
          Sem ponto ideal agora (RET e REV + FE não alinhados) · Aguardando próximo setup
        </div>
      )}

      {hasIdealEntry && (
        <div
          role="status"
          className={`mt-4 pt-4 border-t border-white/10 rounded-xl font-display font-extrabold text-sm tracking-tight flex items-center justify-between gap-3 ${
            activeCandleSignal.sinal === "COMPRA" ? "text-emerald-300" : "text-rose-300"
          }`}
        >
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            {activeCandleSignal.sinal === "COMPRA" ? (
              <ArrowUpRight className="w-5 h-5 shrink-0" />
            ) : (
              <ArrowDownRight className="w-5 h-5 shrink-0" />
            )}
            <span>ENTRADA AUTOMÁTICA: {activeCandleSignal.sinal}</span>
          </span>
          <span className="font-mono text-xs font-bold tabular-nums whitespace-nowrap">
            {signalSecondsRemaining <= 0 ? "ENTRADA ENVIADA À CORRETORA" : `Execução em ${signalSecondsRemaining}s`}
          </span>
        </div>
      )}
    </section>
  );
}
