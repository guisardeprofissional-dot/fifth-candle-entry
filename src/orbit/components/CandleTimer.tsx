// @ts-nocheck -- imported verbatim from the original project
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Clock } from "lucide-react";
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
  isAnalyzing: boolean;
  nextContinuousIn: number;
  activeCandleSignal: TradeSignal | null;
  isWaitingSignal: boolean;
  onConfirmEntry: (candleKey: string) => void;
  isEntryConfirmed: boolean;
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
  isAnalyzing,
  nextContinuousIn,
  activeCandleSignal,
  isWaitingSignal,
  onConfirmEntry,
  isEntryConfirmed,
}: CandleTimerProps) {
  const isCycle5m = autoMode === "CICLO_5M_V4_V5";
  const totalCandleSeconds = isCycle5m ? 300 : timeframe === "M5" ? 300 : 900;
  const effectiveWindowSeconds = isCycle5m ? m1SecondsRemaining : secondsRemaining;
  const isInTriggerWindow = isCycle5m
    ? cycleCandleIndex === 4 && m1SecondsRemaining <= triggerSeconds
    : secondsRemaining <= triggerSeconds;

  const elapsedPercent = isCycle5m
    ? Math.min(100, Math.max(0, ((300 - secondsRemaining) / 300) * 100))
    : Math.min(
        100,
        Math.max(0, ((totalCandleSeconds - secondsRemaining) / totalCandleSeconds) * 100)
      );

  const hasIdealEntry =
    activeCandleSignal &&
    (activeCandleSignal.sinal === "COMPRA" || activeCandleSignal.sinal === "VENDA");

  let statusLabel = "Aguardando conexão da aba";
  if (isStreamConnected) {
    if (!autoCapture) {
      statusLabel = "Captura manual ativa";
    } else if (isCycle5m) {
      if (cycleCandleIndex === 4) {
        statusLabel = `Avalia na 4ª vela em ${Math.max(0, m1SecondsRemaining - triggerSeconds)}s`;
      } else if (cycleCandleIndex === 5) {
        statusLabel = `5ª vela ativa · próx. ciclo 4ª vela`;
      } else {
        statusLabel = `Ciclo M1 · vela ${cycleCandleIndex}/5 (avalia na 4ª)`;
      }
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
            {isCycle5m
              ? `Ciclo 5m (4ª → 5ª vela) · M1 ${cycleCandleIndex}/5`
              : `Fechamento da vela ${timeframe}`}
          </span>
        </div>

        {isInTriggerWindow ? (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isCycle5m
                ? `Avaliando 4ª vela (${effectiveWindowSeconds}s)`
                : `Janela de checagem (${secondsRemaining}s)`}
            </span>
          </div>
        ) : (
          <span
            className={`text-xs font-mono tabular-nums ${
              isStreamConnected && autoCapture
                ? "text-emerald-400"
                : "text-slate-400"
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
          {timeLeftStr}
        </span>

        <div className="text-right text-xs text-slate-400">
          {isCycle5m ? (
            <div className="space-y-0.5">
              <div>
                Entrada 5ª vela:{" "}
                <strong className="text-slate-200 font-mono">{targetHorarioEntrada}</strong>
              </div>
              <div>
                Vencimento real 5m:{" "}
                <strong className="text-emerald-400 font-mono">{targetHorarioVencimento}</strong>
              </div>
            </div>
          ) : (
            <>
              <span>Expiração: </span>
              <strong className="text-slate-200 font-semibold">
                {timeframe === "M5" ? "5 minutos" : "15 minutos"}
              </strong>
            </>
          )}
        </div>
      </div>

      {isCycle5m ? (
        <div className="mt-4 grid grid-cols-5 gap-1.5" aria-label="Progresso das 5 velas de M1">
          {[1, 2, 3, 4, 5].map((step) => {
            const isCurrent = step === cycleCandleIndex;
            const isPast = step < cycleCandleIndex;
            const label =
              step === 4
                ? "V4 · Avaliar"
                : step === 5
                ? "V5 · Entrar"
                : `V${step}`;
            return (
              <div
                key={step}
                className={`rounded-md px-1.5 py-1 text-center text-[10px] font-mono font-semibold border transition-colors ${
                  isCurrent
                    ? step === 4
                      ? "bg-amber-500/20 border-amber-400 text-amber-200"
                      : step === 5
                      ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                      : "bg-slate-800 border-slate-500 text-white"
                    : isPast
                    ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-400"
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
            className={`h-full transition-all duration-300 ${
              isInTriggerWindow ? "bg-amber-400" : "bg-emerald-500"
            }`}
            style={{ width: `${elapsedPercent}%` }}
          />
        </div>
      )}

      {isAnalyzing && !hasIdealEntry && (
        <div className="mt-4 pt-3 border-t border-white/10 text-xs font-medium text-amber-200 flex items-center gap-2">
          <span className="w-3.5 h-3.5 border-2 border-amber-300 border-t-transparent rounded-full animate-spin shrink-0" />
          <span>
            {isCycle5m
              ? "Avaliando 4 velas M1 + contexto M5/M15 (RET+FE)..."
              : "Verificando confluência RET e REV + FE..."}
          </span>
        </div>
      )}

      {!isAnalyzing && !hasIdealEntry && isWaitingSignal && (
        <div className="mt-4 pt-3 border-t border-white/10 text-xs text-slate-400">
          Sem ponto ideal agora (RET e REV + FE não alinhados) · Aguardando próximo setup
        </div>
      )}

      {hasIdealEntry && (
        <div className="mt-4 pt-3 border-t border-white/10">
          <button
            type="button"
            onClick={() => onConfirmEntry(activeCandleSignal.candleKey)}
            className={`w-full py-3 px-4 rounded-xl font-display font-extrabold text-sm tracking-tight transition-colors flex items-center justify-between gap-3 cursor-pointer ${
              activeCandleSignal.sinal === "COMPRA"
                ? isEntryConfirmed
                  ? "bg-emerald-600 text-white"
                  : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                : isEntryConfirmed
                ? "bg-rose-600 text-white"
                : "bg-rose-500 hover:bg-rose-400 text-white"
            }`}
          >
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              {activeCandleSignal.sinal === "COMPRA" ? (
                <ArrowUpRight className="w-5 h-5 shrink-0" />
              ) : (
                <ArrowDownRight className="w-5 h-5 shrink-0" />
              )}
              <span>
                {isEntryConfirmed
                  ? `CONFIRMADO: ${activeCandleSignal.sinal} (${activeCandleSignal.horarioEntrada})`
                  : activeCandleSignal.sinal === "COMPRA"
                  ? "HIPÓTESE: COMPRAR 5ª VELA"
                  : "HIPÓTESE: VENDER 5ª VELA"}
              </span>
            </span>

            <span className="font-mono text-xs font-bold tabular-nums whitespace-nowrap">
              {secondsRemaining <= 1
                ? "ENTRAR AGORA"
                : `Inicia em ${secondsRemaining}s`}
            </span>
          </button>
        </div>
      )}
    </section>
  );
}
