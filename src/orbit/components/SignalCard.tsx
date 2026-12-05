// @ts-nocheck -- imported verbatim from the original project
import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Equal,
  ExternalLink,
  Monitor,
  SkipForward,
  Upload,
  X,
} from "lucide-react";
import type {
  CurrencyCode,
  IndicatorBias,
  OperationalMode,
  TradeResult,
  TradeSignal,
} from "../types/trading";

interface SignalCardProps {
  currentSignal: TradeSignal | null;
  currentCandleKey: string;
  secondsRemaining: number;
  triggerSeconds: number;
  operationalMode: OperationalMode;
  isAnalyzing: boolean;
  isStreamConnected: boolean;
  displayCaptureBlocked: boolean;
  confirmedCandleKeys: Record<string, boolean>;
  onConfirmEntry: (candleKey: string) => void;
  onMarkResult: (id: number, res: TradeResult) => void;
  onConnectTab: () => void;
  onCaptureNow: () => void;
  onTriggerUpload: () => void;
}

function formatMoney(value: number, currency: CurrencyCode): string {
  const prefix = currency === "BRL" ? "R$" : "$";
  return `${prefix} ${value.toFixed(2)}`;
}

function getBiasTextClass(bias: IndicatorBias): string {
  if (bias === "COMPRA") return "text-emerald-400";
  if (bias === "VENDA") return "text-rose-400";
  return "text-slate-400";
}

function getBiasLabel(bias: IndicatorBias): string {
  if (bias === "COMPRA") return "COMPRA";
  if (bias === "VENDA") return "VENDA";
  return "NEUTRO (SEM SINAL)";
}

export function SignalCard({
  currentSignal,
  currentCandleKey,
  secondsRemaining,
  triggerSeconds,
  operationalMode,
  isAnalyzing,
  isStreamConnected,
  displayCaptureBlocked,
  confirmedCandleKeys,
  onConfirmEntry,
  onMarkResult,
  onConnectTab,
  onCaptureNow,
  onTriggerUpload,
}: SignalCardProps) {
  const [showDetails, setShowDetails] = useState(true);

  const isWaiting = currentSignal?.sinal === "AGUARDAR";
  const isIdealTrade =
    currentSignal?.sinal === "COMPRA" || currentSignal?.sinal === "VENDA";
  const isOperationalCycle =
    (currentSignal?.operationalMode || operationalMode) === "OPERACIONAL_V4_V5";

  const chancePositivo = currentSignal ? currentSignal.chancePositivo : 0;
  const payoutNumeric = currentSignal
    ? parseFloat(currentSignal.payout.replace(/[^\d.]/g, ""))
    : NaN;
  const lowPayoutWarning =
    isIdealTrade && !Number.isNaN(payoutNumeric) && payoutNumeric < 70;

  const rep = currentSignal?.relatorio;
  const isForCurrentUpcomingCandle = Boolean(
    currentSignal &&
      (currentSignal.candleKey === currentCandleKey || currentSignal.isSimulation)
  );
  const isConfirmed = Boolean(
    currentSignal && confirmedCandleKeys[currentSignal.candleKey]
  );

  return (
    <section
      id="mesa"
      aria-label="Sinal operacional RET e REV + FE"
      className="bg-[#0e1525] border border-slate-800/90 rounded-xl p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-display text-base font-bold text-white">
            {operationalMode === "OPERACIONAL_V4_V5"
              ? "Mesa Operacional 5m (4ª → 5ª Vela) · RET e REV + FE"
              : "Mesa Seletiva · Estratégia RET e REV + FE"}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {operationalMode === "OPERACIONAL_V4_V5"
              ? "Avalia 4 velas fechadas de M1 + contexto M5/M15 para registrar hipótese e entrar na 5ª vela com vencimento real de 5 minutos"
              : "Só indica entrada quando RET e REV (±9/±10) e FE (Cruzamento/Engolfo) coincidem no ponto ideal"}
          </p>
        </div>

        {currentSignal && !isAnalyzing && (
          <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
            <span>Ciclo #{currentSignal.candleNumero}</span>
            <span aria-hidden="true">·</span>
            <span>{currentSignal.hora}</span>
            {currentSignal.isSimulation && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-sans font-medium">
                  Simulação
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Monitoring bar */}
      {!isAnalyzing && !isIdealTrade && (
        <div className="mb-5 rounded-xl border border-slate-800 bg-[#090d16]/75 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-slate-300">
            <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              {isStreamConnected
                ? operationalMode === "OPERACIONAL_V4_V5"
                  ? `Modo Operacional 5m ativo — avalia automaticamente na 4ª vela de M1 (${triggerSeconds}s antes da 5ª vela).`
                  : `Monitoramento automático ativo — o alerta só dispara quando RET e REV + FE formarem o setup ideal (checagem aos ${triggerSeconds}s).`
                : "Conecte a aba da Pocket Option para monitorar automaticamente o ciclo 4ª→5ª vela."}
            </span>
          </div>
          {isStreamConnected && (
            <button
              type="button"
              onClick={onCaptureNow}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Checar Gráfico Agora
            </button>
          )}
        </div>
      )}

      {isAnalyzing ? (
        <div className="py-12 px-6 rounded-xl border border-slate-800/80 bg-[#090d16]/70 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-9 h-9 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          <div>
            <p className="text-sm font-semibold text-white">
              Avaliando ciclo RET e REV + FE (M1 / M5 / M15)
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Lendo 4 velas fechadas de M1 e registrando hipótese técnica antes da 5ª vela...
            </p>
          </div>
        </div>
      ) : !currentSignal ? (
        <div className="py-12 px-6 rounded-xl border border-slate-800/80 bg-[#090d16]/60 flex flex-col items-center justify-center text-center gap-4">
          <div className="max-w-md space-y-1.5">
            <p className="text-sm font-medium text-slate-200">
              Aguardando leitura inicial da estratégia RET e REV + FE
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Espelhe a aba da Pocket Option para operar o ciclo de 5 minutos (4ª → 5ª vela) ou pressione{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[11px] whitespace-nowrap">
                Ctrl + V
              </kbd>{" "}
              para testar um print agora.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {displayCaptureBlocked ? (
              <>
                <button
                  type="button"
                  onClick={onTriggerUpload}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Enviar Imagem
                </button>
                <a
                  href={typeof window !== "undefined" ? window.location.href : "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir em Nova Aba
                </a>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onConnectTab}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  Espelhar Aba Agora
                </button>
                <button
                  type="button"
                  onClick={onTriggerUpload}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Enviar Imagem
                </button>
              </>
            )}
          </div>
        </div>
      ) : isWaiting ? (
        /* AGUARDAR — NO TRADE RECOMMENDED */
        <div className="rounded-xl p-6 border border-slate-800 bg-[#090d16]/75 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-white">
                {currentSignal.ativo}
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono">
                {currentSignal.timeframe} · Cotação: {currentSignal.precoAtual}
              </span>
            </div>
            <span className="font-display font-bold text-amber-300">
              AGUARDAR · SEM ENTRADA IDEAL
            </span>
          </div>

          <div className="rounded-lg border border-slate-800/90 bg-[#0e1525] p-4">
            <div className="text-lg font-display font-bold text-slate-100">
              Nenhuma operação recomendada nesta leitura
            </div>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              {currentSignal.motivo}
            </p>
          </div>

          {rep && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-slate-800 bg-[#0e1525] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-300">
                    1. Indicador RET e REV (±9 / ±10)
                  </span>
                  <span className={`font-mono font-bold ${getBiasTextClass(rep.retRevStatus)}`}>
                    {getBiasLabel(rep.retRevStatus)}
                  </span>
                </div>
                <div className="text-slate-200 font-medium">{rep.retRevNivel}</div>
                <div className="text-slate-400 leading-relaxed">{rep.retRevLeitura}</div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0e1525] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-300">
                    2. Indicador FE (Cruzamento / Engolfo)
                  </span>
                  <span className={`font-mono font-bold ${getBiasTextClass(rep.feStatus)}`}>
                    {getBiasLabel(rep.feStatus)}
                  </span>
                </div>
                <div className="text-slate-200 font-medium">{rep.feGatilho}</div>
                <div className="text-slate-400 leading-relaxed">{rep.feLeitura}</div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* COMPRA OR VENDA HYPOTHESIS */
        <div
          className={`rounded-xl p-6 border transition-colors ${
            currentSignal.sinal === "COMPRA"
              ? "bg-emerald-950/30 border-emerald-500/60"
              : "bg-rose-950/30 border-rose-500/60"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-white">
                {currentSignal.ativo}
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono">
                Ref.: {currentSignal.horarioEntrada} → Venc.:{" "}
                {currentSignal.horarioVencimento || "5m"}
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono">
                Preço Ref.: {currentSignal.precoReferencia || currentSignal.precoAtual}
              </span>
            </div>

            <span
              className={`font-display font-bold tracking-tight ${
                currentSignal.sinal === "COMPRA"
                  ? "text-emerald-300"
                  : "text-rose-300"
              }`}
            >
              {currentSignal.setupIdeal
                ? "CONFLUÊNCIA IDEAL RET e REV + FE"
                : isOperationalCycle
                ? "HIPÓTESE OPERACIONAL 4ª→5ª VELA"
                : "CONFLUÊNCIA RET e REV + FE"}
            </span>
          </div>

          {/* PROMINENT NEXT-CANDLE ACTION BUTTON */}
          <div className="mb-5">
            <button
              type="button"
              onClick={() => onConfirmEntry(currentSignal.candleKey)}
              className={`w-full py-4 px-5 rounded-xl font-display transition-colors flex flex-wrap items-center justify-between gap-4 cursor-pointer ${
                currentSignal.sinal === "COMPRA"
                  ? isConfirmed
                    ? "bg-emerald-600 text-white border border-emerald-400"
                    : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                  : isConfirmed
                  ? "bg-rose-600 text-white border border-rose-400"
                  : "bg-rose-500 hover:bg-rose-400 text-white"
              }`}
            >
              <div className="flex items-center gap-3 text-left">
                {currentSignal.sinal === "COMPRA" ? (
                  <ArrowUpRight className="w-7 h-7 shrink-0" />
                ) : (
                  <ArrowDownRight className="w-7 h-7 shrink-0" />
                )}
                <div>
                  <div className="text-xl sm:text-2xl font-extrabold tracking-tight leading-tight">
                    {isConfirmed
                      ? currentSignal.sinal === "COMPRA"
                        ? "COMPRA CONFIRMADA NA 5ª VELA"
                        : "VENDA CONFIRMADA NA 5ª VELA"
                      : currentSignal.sinal === "COMPRA"
                      ? "COMPRAR NA 5ª VELA (CALL · 5m)"
                      : "VENDER NA 5ª VELA (PUT · 5m)"}
                  </div>
                  <div
                    className={`text-xs font-medium mt-0.5 ${
                      currentSignal.sinal === "COMPRA" && !isConfirmed
                        ? "text-slate-900"
                        : "text-white/90"
                    }`}
                  >
                    {isConfirmed
                      ? `Entrada marcada · ${formatMoney(
                          currentSignal.valorEntrada,
                          currentSignal.moeda
                        )} às ${currentSignal.horarioEntrada} (venc. ${
                          currentSignal.horarioVencimento || "+5m"
                        })`
                      : `Hipótese registrada · Clique para confirmar ${formatMoney(
                          currentSignal.valorEntrada,
                          currentSignal.moeda
                        )} às ${currentSignal.horarioEntrada}`}
                  </div>
                </div>
              </div>

              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-xs font-bold uppercase tracking-wider">
                  {isForCurrentUpcomingCandle
                    ? secondsRemaining <= 1
                      ? "ENTRAR AGORA"
                      : `Início em ${secondsRemaining}s`
                    : `Entrada ${currentSignal.horarioEntrada}`}
                </div>
                <div className="text-sm font-extrabold">
                  {chancePositivo}% prob. técnica
                </div>
              </div>
            </button>
          </div>

          {/* Entry & Validation Horizon Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-white/10">
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">
                Valor de Entrada
              </span>
              <span className="font-mono text-base font-bold text-white tabular-nums">
                {formatMoney(currentSignal.valorEntrada, currentSignal.moeda)}
              </span>
            </div>

            <div>
              <span className="block text-[11px] text-slate-400 mb-1">
                Preço Ref. / Efetivo
              </span>
              <span
                className="font-mono text-sm font-semibold text-slate-100 tabular-nums block truncate"
                title={currentSignal.precoEfetivoEntrada || currentSignal.taxaEntrada}
              >
                {currentSignal.precoEfetivoEntrada ||
                  currentSignal.precoReferencia ||
                  currentSignal.taxaEntrada}
              </span>
            </div>

            <div>
              <span className="block text-[11px] text-slate-400 mb-1">
                Entrada → Vencimento (5m)
              </span>
              <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {currentSignal.horarioEntrada} →{" "}
                {currentSignal.horarioVencimento || "5m"}
              </span>
            </div>

            <div>
              <span className="block text-[11px] text-slate-400 mb-1">
                Payout / Retorno Líq.
              </span>
              <span className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                {currentSignal.payout} · +
                {formatMoney(currentSignal.retornoEstimado, currentSignal.moeda)}
              </span>
            </div>
          </div>

          {(currentSignal.ocorrenciaSincronizacao ||
            typeof currentSignal.atrasoProcessamentoMs === "number" ||
            typeof currentSignal.atrasoExecucaoMs === "number") && (
            <div className="mt-3 text-[11px] font-mono text-slate-300 flex flex-wrap items-center gap-3">
              {typeof currentSignal.atrasoProcessamentoMs === "number" && (
                <span>Proc.: {currentSignal.atrasoProcessamentoMs}ms</span>
              )}
              {typeof currentSignal.atrasoExecucaoMs === "number" && (
                <span>Exec.: {currentSignal.atrasoExecucaoMs}ms</span>
              )}
              {currentSignal.ocorrenciaSincronizacao && (
                <span className="text-amber-300">
                  Sinc.: {currentSignal.ocorrenciaSincronizacao}
                </span>
              )}
            </div>
          )}

          {lowPayoutWarning && (
            <p className="mt-3 text-xs text-amber-300">
              Aviso: payout atual abaixo de 70% ({currentSignal.payout}) reduz o
              retorno líquido desta operação.
            </p>
          )}

          {/* Dual Indicator Confirmation Details */}
          {rep && (
            <div className="mt-4 pt-4 border-t border-white/10">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-white">
                    Leitura Técnica (M1 4 velas · RET e REV + FE)
                  </span>
                  {currentSignal.reportPending && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-300">
                      <span className="w-2.5 h-2.5 border border-amber-300 border-t-transparent rounded-full animate-spin" />
                      Detalhando indicadores...
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowDetails((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  <span>{showDetails ? "Recolher" : "Ver detalhes"}</span>
                  {showDetails ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {showDetails && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#090d16]/55 rounded-lg p-4 border border-white/5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Indicador RET e REV</span>
                      <span className={`font-mono font-bold ${getBiasTextClass(rep.retRevStatus)}`}>
                        {rep.retRevStatus}
                      </span>
                    </div>
                    <div className="text-white font-medium">{rep.retRevNivel}</div>
                    <div className="text-slate-300 leading-relaxed">{rep.retRevLeitura}</div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Indicador FE</span>
                      <span className={`font-mono font-bold ${getBiasTextClass(rep.feStatus)}`}>
                        {rep.feStatus}
                      </span>
                    </div>
                    <div className="text-white font-medium">{rep.feGatilho}</div>
                    <div className="text-slate-300 leading-relaxed">{rep.feLeitura}</div>
                  </div>

                  <div className="sm:col-span-2 pt-2 border-t border-white/10 space-y-1">
                    <div className="text-slate-200">
                      <strong className="text-white">Confluência: </strong>
                      {rep.confluencia}
                    </div>
                    <div className="text-slate-400">
                      <strong className="text-slate-300">Filtro de qualidade: </strong>
                      {rep.filtroQualidade}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-300 font-medium">
                Validar resultado no vencimento real (5m):
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onMarkResult(currentSignal.id, "WIN")}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    currentSignal.resultado === "WIN"
                      ? "bg-emerald-500 text-slate-950"
                      : "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30"
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  WIN
                </button>
                <button
                  type="button"
                  onClick={() => onMarkResult(currentSignal.id, "LOSS")}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    currentSignal.resultado === "LOSS"
                      ? "bg-rose-500 text-white"
                      : "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-500/30"
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                  LOSS
                </button>
                <button
                  type="button"
                  onClick={() => onMarkResult(currentSignal.id, "EMPATE")}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    currentSignal.resultado === "EMPATE"
                      ? "bg-amber-500 text-slate-950"
                      : "bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30"
                  }`}
                >
                  <Equal className="w-3.5 h-3.5" />
                  Empate
                </button>
                <button
                  type="button"
                  onClick={() => onMarkResult(currentSignal.id, "PULADO")}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    currentSignal.resultado === "PULADO"
                      ? "bg-slate-700 text-white"
                      : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Pular
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              Validação considera payout, empates, preço efetivo e vencimento real; uma hipótese correta não representa lucro garantido.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
