// @ts-nocheck -- imported verbatim from the original project
import { useState } from "react";
import { Download, Eye, Search, Trash2, X } from "lucide-react";
import type { CurrencyCode, Timeframe, TradeResult, TradeSignal } from "../types/trading";

interface HistoryLedgerProps {
  history: TradeSignal[];
  currency: CurrencyCode;
  timeframe: Timeframe;
  onMarkResult: (id: number, res: TradeResult) => void;
  onClearHistory: () => void;
}

type ResultFilter = "TODOS" | "WIN" | "LOSS" | "EMPATE" | "PENDENTE";

function formatMoney(value: number, currency: CurrencyCode): string {
  const prefix = currency === "BRL" ? "R$" : "$";
  return `${prefix} ${value.toFixed(2)}`;
}

function getChance(item: TradeSignal): number {
  if (typeof item.chancePositivo === "number" && item.chancePositivo > 0) {
    return item.chancePositivo;
  }
  const parsed = parseInt((item.confianca || "").replace(/[^\d]/g, ""), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function HistoryLedger({
  history,
  currency,
  timeframe,
  onMarkResult,
  onClearHistory,
}: HistoryLedgerProps) {
  const [filter, setFilter] = useState<ResultFilter>("TODOS");
  const [searchQuery, setSearchQuery] = useState("");
  const [inspectedEntry, setInspectedEntry] = useState<TradeSignal | null>(null);

  const wins = history.filter((h) => h.resultado === "WIN");
  const losses = history.filter((h) => h.resultado === "LOSS");
  const ties = history.filter((h) => h.resultado === "EMPATE");
  const pendingCount = history.filter((h) => h.resultado === "PENDENTE").length;

  const totalDecided = wins.length + losses.length;
  const winRate =
    totalDecided > 0 ? Math.round((wins.length / totalDecided) * 100) : 0;

  // Ties (EMPATE) return stake without net profit or loss
  const grossProfit = wins.reduce((acc, w) => acc + (w.retornoEstimado || 0), 0);
  const grossLoss = losses.reduce((acc, l) => acc + (l.valorEntrada || 0), 0);
  const sessionNet = grossProfit - grossLoss;

  const callWins = wins.filter((h) => h.sinal === "COMPRA").length;
  const callLosses = losses.filter((h) => h.sinal === "COMPRA").length;
  const putWins = wins.filter((h) => h.sinal === "VENDA").length;
  const putLosses = losses.filter((h) => h.sinal === "VENDA").length;
  const m1Wins = wins.filter((h) => h.timeframe === "M1").length;
  const m1Losses = losses.filter((h) => h.timeframe === "M1").length;
  const m5Wins = wins.filter((h) => h.timeframe === "M5").length;
  const m5Losses = losses.filter((h) => h.timeframe === "M5").length;
  const m15Wins = wins.filter((h) => h.timeframe === "M15").length;
  const m15Losses = losses.filter((h) => h.timeframe === "M15").length;

  const assetStats = Array.from(
    history.reduce((map, item) => {
      if (item.resultado !== "WIN" && item.resultado !== "LOSS") return map;
      const key = item.ativo || "Não identificado";
      const cur = map.get(key) || { wins: 0, losses: 0 };
      if (item.resultado === "WIN") cur.wins += 1;
      else cur.losses += 1;
      map.set(key, cur);
      return map;
    }, new Map<string, { wins: number; losses: number }>())
  );

  const filteredHistory = history.filter((item) => {
    if (filter !== "TODOS" && item.resultado !== filter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        item.motivo.toLowerCase().includes(q) ||
        item.zona.toLowerCase().includes(q) ||
        item.ativo.toLowerCase().includes(q) ||
        item.sinal.toLowerCase().includes(q) ||
        (item.relatorio?.retRevNivel || "").toLowerCase().includes(q) ||
        (item.relatorio?.feGatilho || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const exportCsvReport = () => {
    if (history.length === 0) return;

    const escapeCsv = (val: string | number) =>
      `"${String(val).replace(/"/g, '""')}"`;

    const headers = [
      "Entrada #",
      "Modo",
      "Horario Referencia",
      "Horario Vencimento",
      "Emitido",
      "Timeframe",
      "Ativo",
      "Direcao",
      "Probabilidade (%)",
      "Payout",
      "Preco Referencia",
      "Preco Efetivo Entrada",
      "Preco Final",
      "Diferenca Preco",
      "Direcao Movimento",
      "Valor Entrada",
      "Retorno Liquido Estimado",
      "Resultado",
      "Atraso Proc. (ms)",
      "Atraso Exec. (ms)",
      "Ocorrencia Sincronizacao",
      "RET e REV Status",
      "RET e REV Nivel",
      "FE Status",
      "FE Gatilho",
      "Confluencia",
    ];

    const rows = history.map((item) => {
      const r = item.relatorio;
      const netEst =
        item.resultado === "WIN"
          ? item.retornoEstimado || 0
          : item.resultado === "LOSS"
          ? -(item.valorEntrada || 0)
          : 0;
      return [
        item.candleNumero || "",
        item.operationalMode || "SELETIVO",
        item.horarioEntrada || item.hora,
        item.horarioVencimento || "",
        item.hora,
        item.timeframe,
        item.ativo,
        item.sinal,
        getChance(item),
        item.payout || "",
        item.precoReferencia || item.precoAtual || "",
        item.precoEfetivoEntrada || "",
        item.precoFinal || "",
        item.diferencaPreco || "",
        item.direcaoMovimento || "",
        (item.valorEntrada || 0).toFixed(2),
        netEst.toFixed(2),
        item.resultado,
        item.atrasoProcessamentoMs ?? "",
        item.atrasoExecucaoMs ?? "",
        item.ocorrenciaSincronizacao || "",
        r?.retRevStatus || "",
        r?.retRevNivel || "",
        r?.feStatus || "",
        r?.feGatilho || "",
        r?.confluencia || item.motivo,
      ];
    });

    const csvContent =
      "\uFEFF" +
      [headers, ...rows].map((row) => row.map(escapeCsv).join(";")).join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const today = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `validacao-orbit-${today}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="historico"
      aria-label={`Relatório de validação estatística ${timeframe}`}
      className="bg-[#0e1525] border border-slate-800/90 rounded-xl p-6 flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
        <div>
          <h3 className="font-display text-base font-bold text-white">
            Histórico e Validação Estatística ({timeframe})
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Registra preço de referência, vencimento no tempo de cada operação, empates, atrasos e resultado considerando payout
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
          <div>
            <span className="block text-[11px] text-slate-400 font-sans">
              Acertos
            </span>
            <span className="text-sm font-bold text-emerald-400">
              {wins.length}
            </span>
          </div>

          <div className="h-7 w-px bg-slate-800" aria-hidden="true" />

          <div>
            <span className="block text-[11px] text-slate-400 font-sans">
              Perdas
            </span>
            <span className="text-sm font-bold text-rose-400">
              {losses.length}
            </span>
          </div>

          <div className="h-7 w-px bg-slate-800" aria-hidden="true" />

          <div>
            <span className="block text-[11px] text-slate-400 font-sans">
              Empates
            </span>
            <span className="text-sm font-bold text-amber-300">
              {ties.length}
            </span>
          </div>

          <div className="h-7 w-px bg-slate-800" aria-hidden="true" />

          <div>
            <span className="block text-[11px] text-slate-400 font-sans">
              Assertividade
            </span>
            <span className="text-sm font-bold text-white">{winRate}%</span>
          </div>

          <div className="h-7 w-px bg-slate-800" aria-hidden="true" />

          <div>
            <span className="block text-[11px] text-slate-400 font-sans">
              Saldo Líq. (c/ payout)
            </span>
            <span
              className={`text-sm font-bold ${
                sessionNet > 0
                  ? "text-emerald-400"
                  : sessionNet < 0
                  ? "text-rose-400"
                  : "text-slate-200"
              }`}
            >
              {sessionNet >= 0 ? "+" : "-"}
              {formatMoney(Math.abs(sessionNet), currency)}
            </span>
          </div>
        </div>
      </div>

      {/* Win vs Loss Visual Breakdown */}
      <div className="space-y-2.5">
        <div className="h-2 w-full rounded-full bg-slate-900 overflow-hidden flex">
          {totalDecided > 0 ? (
            <>
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${(wins.length / totalDecided) * 100}%` }}
                title={`Acertos: ${wins.length}`}
              />
              <div
                className="h-full bg-rose-500 transition-all duration-300"
                style={{ width: `${(losses.length / totalDecided) * 100}%` }}
                title={`Perdas: ${losses.length}`}
              />
            </>
          ) : (
            <div className="h-full w-full bg-slate-800" />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              COMPRA:{" "}
              <strong className="text-slate-200">
                {callWins}W / {callLosses}L
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              VENDA:{" "}
              <strong className="text-slate-200">
                {putWins}W / {putLosses}L
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              M1:{" "}
              <strong className="text-slate-200">
                {m1Wins}W / {m1Losses}L
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              M5:{" "}
              <strong className="text-slate-200">
                {m5Wins}W / {m5Losses}L
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>
              M15:{" "}
              <strong className="text-slate-200">
                {m15Wins}W / {m15Losses}L
              </strong>
            </span>
          </div>
          <span>Pendentes: {pendingCount}</span>
        </div>

        {assetStats.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
            <span className="font-sans text-slate-400">Por ativo:</span>
            {assetStats.map(([asset, st], idx) => {
              const rate = Math.round((st.wins / (st.wins + st.losses)) * 100);
              return (
                <span key={asset} className="inline-flex items-center gap-1.5">
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-slate-700">·</span>
                  )}
                  <strong className="text-slate-200">{asset}</strong>
                  <span>
                    {st.wins}W/{st.losses}L ({rate}%)
                  </span>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Filter, Search & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#090d16] border border-slate-800/80">
          {(
            [
              { id: "TODOS", label: "Todos" },
              { id: "WIN", label: "Acertos" },
              { id: "LOSS", label: "Perdas" },
              { id: "EMPATE", label: "Empates" },
              { id: "PENDENTE", label: "Pendentes" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? "bg-slate-800 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <div className="relative flex-1 sm:w-44">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar ativo ou sinal..."
              className="w-full bg-[#090d16] border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70"
            />
          </div>

          {history.length > 0 && (
            <>
              <button
                type="button"
                onClick={exportCsvReport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Baixar relatório completo em CSV"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV
              </button>

              <button
                type="button"
                onClick={() => {
                  setInspectedEntry(null);
                  onClearHistory();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Limpar histórico da sessão"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inspector Drawer */}
      {inspectedEntry && (
        <div className="rounded-xl border border-slate-700 bg-[#090d16] p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <div className="font-semibold text-white">
              Registro #{inspectedEntry.candleNumero} · {inspectedEntry.ativo} ({inspectedEntry.horarioEntrada} → {inspectedEntry.horarioVencimento || "—"})
            </div>
            <button
              type="button"
              onClick={() => setInspectedEntry(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Fechar detalhes da entrada"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-300">
            <div>
              <span className="text-slate-500">Preço Ref. / Efetivo: </span>
              {inspectedEntry.precoReferencia || inspectedEntry.precoAtual}
              {inspectedEntry.precoEfetivoEntrada
                ? ` / Efetivo: ${inspectedEntry.precoEfetivoEntrada}`
                : ""}
            </div>
            <div>
              <span className="text-slate-500">Preço Após {inspectedEntry.timeframe} / Dif.: </span>
              {inspectedEntry.precoFinal || "—"}
              {inspectedEntry.diferencaPreco ? ` (${inspectedEntry.diferencaPreco})` : ""}
              {inspectedEntry.direcaoMovimento ? ` · ${inspectedEntry.direcaoMovimento}` : ""}
            </div>
            <div>
              <span className="text-slate-500">Sincronização / Atrasos: </span>
              Proc. {inspectedEntry.atrasoProcessamentoMs ?? 0}ms
              {typeof inspectedEntry.atrasoExecucaoMs === "number"
                ? ` · Exec. ${inspectedEntry.atrasoExecucaoMs}ms`
                : ""}
              {inspectedEntry.ocorrenciaSincronizacao
                ? ` · ${inspectedEntry.ocorrenciaSincronizacao}`
                : ""}
            </div>
            <div>
              <span className="text-slate-500">Payout / Stake: </span>
              {inspectedEntry.payout} · {formatMoney(inspectedEntry.valorEntrada, inspectedEntry.moeda || currency)}
            </div>
            {inspectedEntry.relatorio && (
              <>
                <div>
                  <span className="text-slate-500">RET e REV: </span>
                  {inspectedEntry.relatorio.retRevNivel} — {inspectedEntry.relatorio.retRevLeitura}
                </div>
                <div>
                  <span className="text-slate-500">Indicador FE: </span>
                  {inspectedEntry.relatorio.feGatilho} — {inspectedEntry.relatorio.feLeitura}
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-500">Confluência: </span>
                  {inspectedEntry.relatorio.confluencia}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Table or Empty State */}
      {history.length === 0 ? (
        <div className="py-10 text-center border border-slate-800/70 rounded-lg bg-[#090d16]/50">
          <p className="text-sm text-slate-300 font-medium">
            Nenhuma hipótese registrada ainda
          </p>
          <p className="text-xs text-slate-500 mt-1">
            As entradas da 5ª vela em {timeframe} serão registradas aqui antes do resultado futuro.
          </p>
        </div>
      ) : filteredHistory.length === 0 ? (
        <div className="py-8 text-center border border-slate-800/70 rounded-lg bg-[#090d16]/50">
          <p className="text-xs text-slate-400">
            Nenhum registro corresponde ao filtro selecionado.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="text-slate-400 border-b border-slate-800 sticky top-0 bg-[#0e1525]">
              <tr>
                <th className="py-2.5 pr-2 font-medium">#</th>
                <th className="py-2.5 px-2 font-medium">Entrada → Venc.</th>
                <th className="py-2.5 px-2 font-medium">Ativo</th>
                <th className="py-2.5 px-2 font-medium">Direção</th>
                <th className="py-2.5 px-2 font-medium">Ref. → Final (Dif.)</th>
                <th className="py-2.5 px-2 font-medium text-right">Valor</th>
                <th className="py-2.5 pl-2 font-medium text-right">Resultado</th>
                <th className="py-2.5 pl-2 font-medium text-right">Ver</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredHistory.map((item) => {
                const refPrice =
                  item.precoEfetivoEntrada ||
                  item.precoReferencia ||
                  item.precoAtual;
                return (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-800/30 transition-colors h-10"
                  >
                    <td className="py-2 pr-2 font-mono text-slate-400 whitespace-nowrap">
                      {item.candleNumero || "—"}
                    </td>
                    <td className="py-2 px-2 font-mono text-slate-300 whitespace-nowrap">
                      {item.horarioEntrada || item.hora}
                      {item.horarioVencimento ? ` → ${item.horarioVencimento}` : ""}
                    </td>
                    <td className="py-2 px-2 text-slate-300 whitespace-nowrap max-w-[100px] truncate">
                      {item.ativo}
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          item.sinal === "COMPRA"
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {item.sinal}
                      </span>
                    </td>
                    <td className="py-2 px-2 font-mono text-slate-300 whitespace-nowrap">
                      {refPrice && refPrice !== "Não visível" ? refPrice : "—"}
                      {item.precoFinal && item.precoFinal !== "Não visível"
                        ? ` → ${item.precoFinal}`
                        : ""}
                      {item.diferencaPreco ? ` (${item.diferencaPreco})` : ""}
                    </td>
                    <td className="py-2 px-2 font-mono text-slate-200 text-right whitespace-nowrap">
                      {formatMoney(item.valorEntrada || 0, item.moeda || currency)}
                    </td>
                    <td className="py-2 pl-2 text-right whitespace-nowrap">
                      {item.resultado === "PENDENTE" ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onMarkResult(item.id, "WIN")}
                            className="px-2 py-1 bg-emerald-500/15 text-emerald-300 rounded hover:bg-emerald-500/30 font-semibold transition-colors cursor-pointer"
                          >
                            Win
                          </button>
                          <button
                            type="button"
                            onClick={() => onMarkResult(item.id, "LOSS")}
                            className="px-2 py-1 bg-rose-500/15 text-rose-300 rounded hover:bg-rose-500/30 font-semibold transition-colors cursor-pointer"
                          >
                            Loss
                          </button>
                          <button
                            type="button"
                            onClick={() => onMarkResult(item.id, "EMPATE")}
                            className="px-2 py-1 bg-amber-500/15 text-amber-300 rounded hover:bg-amber-500/30 font-semibold transition-colors cursor-pointer"
                          >
                            Emp.
                          </button>
                        </div>
                      ) : (
                        <span
                          className={`font-mono font-semibold ${
                            item.resultado === "WIN"
                              ? "text-emerald-400"
                              : item.resultado === "LOSS"
                              ? "text-rose-400"
                              : item.resultado === "EMPATE"
                              ? "text-amber-300"
                              : "text-slate-400"
                          }`}
                        >
                          {item.resultado === "WIN"
                            ? "ACERTO"
                            : item.resultado === "LOSS"
                            ? "PERDA"
                            : item.resultado === "EMPATE"
                            ? "EMPATE"
                            : "PULADO"}
                          {item.closedCandleColor
                            ? ` (${item.closedCandleColor})`
                            : ""}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pl-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          setInspectedEntry((cur) =>
                            cur?.id === item.id ? null : item
                          )
                        }
                        className="p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
                        title="Inspecionar critérios e métricas de validação"
                        aria-label={`Ver detalhes da entrada ${item.candleNumero}`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
