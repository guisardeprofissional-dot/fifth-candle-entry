// @ts-nocheck -- ported verbatim from the original Express server.ts
import { deflateRawSync } from "node:zlib";
import { Buffer } from "node:buffer";
import { createShimApp } from "./express-shim.server";
import extManifest from "../../extension/manifest.json?raw";
import extBackground from "../../extension/background.js?raw";
import extBridge from "../../extension/orbit-bridge.js?raw";
import extExecutor from "../../extension/pocket-executor.js?raw";
import extPopupHtml from "../../extension/popup.html?raw";
import extPopupJs from "../../extension/popup.js?raw";
import extReadme from "../../extension/README.txt?raw";

const EXTENSION_SOURCES: Record<string, string> = {
  "manifest.json": extManifest,
  "background.js": extBackground,
  "orbit-bridge.js": extBridge,
  "pocket-executor.js": extExecutor,
  "popup.html": extPopupHtml,
  "popup.js": extPopupJs,
  "README.txt": extReadme,
};
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";


const EXTENSION_FILES = [
  "manifest.json",
  "background.js",
  "orbit-bridge.js",
  "pocket-executor.js",
  "popup.html",
  "popup.js",
  "README.txt",
] as const;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const checksum = crc32(file.data);
    const compressed = deflateRawSync(file.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5421, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(file.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(file.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);

function extractImagePayload(dataUrl: unknown): { mimeType: string; data: string } | null {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) return null;

  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (!ALLOWED_MIME_TYPES.has(mimeType)) return null;

  const data = match[2].replace(/\s+/g, "");
  if (!data || data.length > 14 * 1024 * 1024) return null;

  return { mimeType, data };
}

function normalizeIndicatorBias(raw: unknown): "COMPRA" | "VENDA" | "NEUTRO" {
  const s = String(raw ?? "").toUpperCase();
  if (s.includes("COMPRA") || s.includes("CALL") || s.includes("ALT")) return "COMPRA";
  if (s.includes("VENDA") || s.includes("PUT") || s.includes("BAIX")) return "VENDA";
  return "NEUTRO";
}

function resolveSignalDecision(
  rawSignal: unknown,
  rawSetupIdeal: unknown,
  retRevStatus: "COMPRA" | "VENDA" | "NEUTRO",
  feStatus: "COMPRA" | "VENDA" | "NEUTRO",
  rawChance: unknown,
  operationalMode: "OPERACIONAL_V4_V5" | "SELETIVO"
): {
  sinal: "COMPRA" | "VENDA" | "AGUARDAR";
  setupIdeal: boolean;
  chancePositivo: number;
} {
  const sig = String(rawSignal ?? "").toUpperCase();
  const bothAgreeBuy = retRevStatus === "COMPRA" && feStatus === "COMPRA";
  const bothAgreeSell = retRevStatus === "VENDA" && feStatus === "VENDA";
  const isIdealFlag = rawSetupIdeal === true;
  const parsedChance = Number(rawChance);

  if (isIdealFlag && bothAgreeBuy && !sig.includes("AGUARDAR")) {
    return {
      sinal: "COMPRA",
      setupIdeal: true,
      chancePositivo: Number.isFinite(parsedChance)
        ? Math.min(95, Math.max(72, Math.round(parsedChance)))
        : 80,
    };
  }

  if (isIdealFlag && bothAgreeSell && !sig.includes("AGUARDAR")) {
    return {
      sinal: "VENDA",
      setupIdeal: true,
      chancePositivo: Number.isFinite(parsedChance)
        ? Math.min(95, Math.max(72, Math.round(parsedChance)))
        : 80,
    };
  }

  if (operationalMode === "OPERACIONAL_V4_V5") {
    // Operational mode: four candles in the selected timeframe, then entry on the fifth.
    // chooses the strongest technical direction (COMPRA or VENDA) without inventing fake 90%+ odds.
    let decided: "COMPRA" | "VENDA" = "COMPRA";
    if (bothAgreeBuy) {
      decided = "COMPRA";
    } else if (bothAgreeSell) {
      decided = "VENDA";
    } else if (sig.includes("VENDA") || sig.includes("PUT") || sig.includes("BAIX")) {
      decided = "VENDA";
    } else if (sig.includes("COMPRA") || sig.includes("CALL") || sig.includes("ALT")) {
      decided = "COMPRA";
    } else if (feStatus === "VENDA" || retRevStatus === "VENDA") {
      decided = "VENDA";
    } else {
      decided = "COMPRA";
    }

    const calibratedChance = Number.isFinite(parsedChance)
      ? Math.min(76, Math.max(54, Math.round(parsedChance)))
      : 63;

    return {
      sinal: decided,
      setupIdeal: bothAgreeBuy || bothAgreeSell,
      chancePositivo: calibratedChance,
    };
  }

  return {
    sinal: "AGUARDAR",
    setupIdeal: false,
    chancePositivo: Number.isFinite(parsedChance)
      ? Math.min(64, Math.max(30, Math.round(parsedChance)))
      : 45,
  };
}

function formatPreviousContext(previousCandles: unknown): string {
  if (!Array.isArray(previousCandles) || previousCandles.length === 0) {
    return "Nenhum sinal anterior registrado nesta sessão.";
  }

  const recent = previousCandles.slice(0, 6);
  return recent
    .map((c: Record<string, unknown>) => {
      const num = Number(c?.candleNumero) || 0;
      const hora = String(c?.horarioEntrada || "");
      const sinal = String(c?.sinal || "");
      const retRev = String(c?.retRevNivel || "");
      const fe = String(c?.feGatilho || "");
      return `Entrada #${num} (${hora}): ${sinal} | RET e REV=${retRev} | FE=${fe}`;
    })
    .join("\n");
}

const STRATEGY_RULES = `ESTRATÉGIA DUAL: INDICADOR "RET e REV" + INDICADOR "FE" + LEITURA DE CANDLES (M1 / M5 / M15).
REGRAS DE DADOS:
- Avalie o timeframe selecionado (detalhe das 4 últimas velas fechadas) e utilize outros timeframes APENAS se estiverem visíveis na imagem. Nunca invente dados ausentes.

1. INDICADOR "RET e REV" (Belkhayate Timing / Desvio do Centro de Gravidade MBA=5, Níveis Significativos ±9 e Extremos ±10):
   - Se o subgráfico "RET e REV" estiver visível na imagem: leia se os candles normalizados tocaram/ultrapassaram as linhas inferiores (-9 azul / -10 verde => COMPRA por exaustão/retração) ou superiores (+9 amarelo / +10 vermelho => VENDA por exaustão/retração), ou se estão na zona neutra (-8 a +8 => NEUTRO).
   - Se o subgráfico "RET e REV" NÃO estiver desenhado na tela: avalie o desvio do preço sobre a média central curta (5 velas), rejeições de pavio e exaustão em suporte (COMPRA) ou resistência (VENDA).

2. INDICADOR "FE" (Cruzamento Momentum SMA(1)-SMA(34) vs EMA(6) + Alinhamento Médias 3/6/100-133 + Engolfo/Sniper Outside Bar):
   - Se as setas/médias "FE COMPRA" / "FE VENDA" estiverem visíveis: leia o sinal ativo.
   - Se não estiverem desenhadas: avalie direção das médias rápidas, sequência das últimas 4 velas fechadas do timeframe selecionado, força compradora/vendedora e padrões (engolfo, martelo, estrela cadente, rejeição).

3. MODO SELETIVO vs MODO OPERACIONAL (4ª VELA -> ENTRADA NA 5ª VELA):
   - No modo SELETIVO: só libere COMPRA ou VENDA se RET e REV e FE concordarem no ponto ideal; caso contrário responda AGUARDAR.
   - No modo OPERACIONAL: você está avaliando na 4ª vela do timeframe informado para registrar uma hipótese técnica de entrada na abertura da 5ª vela, com vencimento nesse mesmo timeframe. Escolha OBRIGATORIAMENTE "COMPRA" ou "VENDA" indicando a direção de maior probabilidade técnica (nunca responda AGUARDAR neste modo) e informe uma probabilidade honesta (55-74% se moderada, 75-92% se confluência ideal RET+FE).`;

export const app = createShimApp();
{

  app.post("/api/quick-signal", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({
          error: "Chave GEMINI_API_KEY não configurada no servidor. Verifique o painel Settings > Secrets.",
        });
      }

      const { imageDataUrl, timeframe, operationalMode } = req.body ?? {};
      const validTimeframe = timeframe === "M15" ? "M15" : timeframe === "M5" ? "M5" : timeframe === "M1" ? "M1" : null;
      const validOpMode: "OPERACIONAL_V4_V5" | "SELETIVO" =
        operationalMode === "OPERACIONAL_V4_V5" ? "OPERACIONAL_V4_V5" : "SELETIVO";
      if (!validTimeframe) {
        return res.status(400).json({
          error: "Timeframe inválido. Selecione M1, M5 ou M15.",
        });
      }

      const imagePayload = extractImagePayload(imageDataUrl);
      if (!imagePayload) {
        return res.status(400).json({
          error: "Imagem inválida ou formato não suportado.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const quickPrompt =
        validOpMode === "OPERACIONAL_V4_V5"
          ? `MODO OPERACIONAL ${validTimeframe} (4ª VELA -> ENTRADA NA 5ª VELA).
Avalie as 4 velas fechadas de ${validTimeframe} e o contexto visível (RET e REV + FE + médias) para construir a hipótese técnica de entrada na abertura da 5ª vela com vencimento de ${validTimeframe}.
Escolha obrigatoriamente sinal="COMPRA" ou sinal="VENDA" (NUNCA retorne AGUARDAR neste modo). Marque setupIdeal=true somente se RET e REV e FE concordarem plenamente.`
          : `Avalie este gráfico (${validTimeframe}) pela estratégia seletiva RET e REV + FE.
Não force entrada: se não for um ponto ideal com os dois critérios concordando, retorne sinal="AGUARDAR" e setupIdeal=false.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: imagePayload.mimeType,
                data: imagePayload.data,
              },
            },
            {
              text: quickPrompt,
            },
          ],
        },
        config: {
          systemInstruction: STRATEGY_RULES,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sinal: {
                type: Type.STRING,
                description: "COMPRA, VENDA ou AGUARDAR (se não houver confluência ideal).",
              },
              setupIdeal: {
                type: Type.BOOLEAN,
                description: "true SOMENTE se RET e REV e FE concordarem no mesmo lado em ponto ideal.",
              },
              retRevStatus: {
                type: Type.STRING,
                description: "COMPRA, VENDA ou NEUTRO conforme nível ±9/±10 ou desvio da média 5.",
              },
              feStatus: {
                type: Type.STRING,
                description: "COMPRA, VENDA ou NEUTRO conforme cruzamento/engolfo/alinhamento FE.",
              },
              chancePositivo: {
                type: Type.INTEGER,
                description: "72 a 95 quando setupIdeal=true; 30 a 60 quando AGUARDAR.",
              },
              ativo: {
                type: Type.STRING,
                description: "Nome do ativo na tela ou Não identificado.",
              },
              precoAtual: {
                type: Type.STRING,
                description: "Cotação atual visível ou Não visível.",
              },
              taxaEntrada: {
                type: Type.STRING,
                description: "Cotação de referência ou Abertura da próxima vela.",
              },
              payout: {
                type: Type.STRING,
                description: "Payout percentual visível ou Não visível.",
              },
              zona: {
                type: Type.STRING,
                description: "Resumo curto do nível RET e REV + gatilho FE.",
              },
              motivo: {
                type: Type.STRING,
                description: "Explicação objetiva em 1 frase do porquê entrar ou aguardar.",
              },
            },
            required: [
              "sinal",
              "setupIdeal",
              "retRevStatus",
              "feStatus",
              "chancePositivo",
              "ativo",
              "precoAtual",
              "taxaEntrada",
              "payout",
              "zona",
              "motivo",
            ],
          },
        },
      });

      const rawText = (response.text ?? "{}").trim();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return res.status(502).json({
          error: "A resposta rápida não retornou um JSON válido.",
        });
      }

      const retRevStatus = normalizeIndicatorBias(parsed.retRevStatus);
      const feStatus = normalizeIndicatorBias(parsed.feStatus);
      const resolved = resolveSignalDecision(
        parsed.sinal,
        parsed.setupIdeal,
        retRevStatus,
        feStatus,
        parsed.chancePositivo,
        validOpMode
      );

      return res.json({
        sinal: resolved.sinal,
        setupIdeal: resolved.setupIdeal,
        retRevStatus,
        feStatus,
        chancePositivo: resolved.chancePositivo,
        confianca: `${resolved.chancePositivo}%`,
        ativo: String(parsed.ativo ?? "Não identificado"),
        precoAtual: String(parsed.precoAtual ?? "Não visível"),
        taxaEntrada: String(parsed.taxaEntrada ?? "Abertura da próxima vela"),
        payout: String(parsed.payout ?? "Não visível"),
        zona: String(parsed.zona ?? "Monitoramento RET e REV + FE"),
        motivo: String(
          parsed.motivo ??
            (resolved.setupIdeal
              ? "Confluência ideal entre RET e REV e gatilho FE."
              : "Sem alinhamento simultâneo entre RET e REV e FE.")
        ),
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === "number" ? errorObj.status : 500;
      const message =
        errorObj?.message || "Falha ao processar leitura rápida com Gemini.";
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: message,
      });
    }
  });

  app.post("/api/analyze-chart", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({
          error: "Chave GEMINI_API_KEY não configurada no servidor. Verifique o painel Settings > Secrets.",
        });
      }

      const { imageDataUrl, timeframe, candleNumero, previousCandles, lockedSignal, operationalMode } = req.body ?? {};
      const validTimeframe = timeframe === "M15" ? "M15" : timeframe === "M5" ? "M5" : timeframe === "M1" ? "M1" : null;
      const validOpMode: "OPERACIONAL_V4_V5" | "SELETIVO" =
        operationalMode === "OPERACIONAL_V4_V5" ? "OPERACIONAL_V4_V5" : "SELETIVO";
      if (!validTimeframe) {
        return res.status(400).json({
          error: "Timeframe inválido. Selecione M1, M5 ou M15.",
        });
      }

      const imagePayload = extractImagePayload(imageDataUrl);
      if (!imagePayload) {
        return res.status(400).json({
          error: "Imagem inválida ou formato não suportado. Envie um print PNG, JPG ou WEBP.",
        });
      }

      const candleNum =
        typeof candleNumero === "number" && candleNumero > 0
          ? Math.round(candleNumero)
          : 1;
      const historySummary = formatPreviousContext(previousCandles);

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const lockInstruction =
        lockedSignal === "COMPRA" || lockedSignal === "VENDA" || lockedSignal === "AGUARDAR"
          ? `\nIMPORTANTE: A decisão exibida para esta leitura já foi travada em "${lockedSignal}". Mantenha coerência com "${lockedSignal}" ao detalhar os indicadores sem inventar dados ausentes.`
          : "";

      const modeInstruction =
        validOpMode === "OPERACIONAL_V4_V5"
          ? `\nMODO OPERACIONAL ATIVO ${validTimeframe} (4ª vela -> 5ª vela): construa a hipótese usando as 4 velas fechadas de ${validTimeframe} + RET e REV + FE (+ contexto adicional somente se visível). Retorne obrigatoriamente COMPRA ou VENDA.`
          : "";

      const systemInstruction = `${STRATEGY_RULES}

Seja direto e conciso: no máximo 1 frase curta (até 20 palavras) por campo.${modeInstruction}${lockInstruction}`;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: imagePayload.mimeType,
                data: imagePayload.data,
              },
            },
            {
              text: `Detalhe a leitura #${candleNum} (${validOpMode === "OPERACIONAL_V4_V5" ? `Ciclo ${validTimeframe} 4ª→5ª vela · Vencimento ${validTimeframe}` : validTimeframe}) pelos dois indicadores (RET e REV + FE).\nLeituras recentes:\n${historySummary}\n\nRetorne JSON estruturado sem inventar dados ausentes.`,
            },
          ],
        },
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sinal: {
                type: Type.STRING,
                description: "COMPRA, VENDA ou AGUARDAR.",
              },
              setupIdeal: {
                type: Type.BOOLEAN,
                description: "true apenas se RET e REV e FE estiverem alinhados no ponto ideal.",
              },
              chancePositivo: {
                type: Type.INTEGER,
                description: "72 a 95 se ideal; 30 a 60 se AGUARDAR.",
              },
              zona: {
                type: Type.STRING,
                description: "Resumo do nível RET e REV e zona de preço.",
              },
              motivo: {
                type: Type.STRING,
                description: "Resumo objetivo em 1 frase.",
              },
              ativo: {
                type: Type.STRING,
                description: "Ativo visível no gráfico ou Não identificado.",
              },
              precoAtual: {
                type: Type.STRING,
                description: "Cotação atual visível ou Não visível.",
              },
              taxaEntrada: {
                type: Type.STRING,
                description: "Taxa de entrada ou Abertura da próxima vela.",
              },
              payout: {
                type: Type.STRING,
                description: "Payout percentual visível na tela ou Não visível.",
              },
              retRevStatus: {
                type: Type.STRING,
                description: "COMPRA, VENDA ou NEUTRO.",
              },
              retRevNivel: {
                type: Type.STRING,
                description: "Ex: Extremo Inferior (-9/-10), Extremo Superior (+9/+10) ou Zona Neutra.",
              },
              retRevLeitura: {
                type: Type.STRING,
                description: "Leitura do desvio do preço em relação à média central (MBA 5) e níveis ±9/±10.",
              },
              feStatus: {
                type: Type.STRING,
                description: "COMPRA, VENDA ou NEUTRO.",
              },
              feGatilho: {
                type: Type.STRING,
                description: "Ex: Cruzamento 1/34/6 + Engolfo acima das MAs 3/6, ou Sem gatilho FE.",
              },
              feLeitura: {
                type: Type.STRING,
                description: "Leitura do momentum curto (1/34/6), médias 3/6/100-133 e padrão de vela (engolfo/outside bar).",
              },
              confluencia: {
                type: Type.STRING,
                description: "Explicação objetiva da confluência entre RET e REV e FE.",
              },
              filtroQualidade: {
                type: Type.STRING,
                description: "Riscos detectados (lateralidade, velas curtas, divergência) ou Setup limpo.",
              },
              classificacaoFinal: {
                type: Type.STRING,
                description: "Exatamente uma: SINAL IDEAL COMPRA, SINAL IDEAL VENDA ou AGUARDAR.",
              },
            },
            required: [
              "sinal",
              "setupIdeal",
              "chancePositivo",
              "zona",
              "motivo",
              "ativo",
              "precoAtual",
              "taxaEntrada",
              "payout",
              "retRevStatus",
              "retRevNivel",
              "retRevLeitura",
              "feStatus",
              "feGatilho",
              "feLeitura",
              "confluencia",
              "filtroQualidade",
              "classificacaoFinal",
            ],
          },
        },
      });

      const rawText = (response.text ?? "{}").trim();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return res.status(502).json({
          error: "A resposta do modelo não retornou um JSON válido.",
        });
      }

      const retRevStatus = normalizeIndicatorBias(parsed.retRevStatus);
      const feStatus = normalizeIndicatorBias(parsed.feStatus);
      const resolved = resolveSignalDecision(
        parsed.sinal,
        parsed.setupIdeal,
        retRevStatus,
        feStatus,
        parsed.chancePositivo,
        validOpMode
      );

      const classificacaoFinal =
        resolved.sinal === "COMPRA"
          ? "SINAL IDEAL COMPRA"
          : resolved.sinal === "VENDA"
          ? "SINAL IDEAL VENDA"
          : "AGUARDAR";

      return res.json({
        sinal: resolved.sinal,
        setupIdeal: resolved.setupIdeal,
        chancePositivo: resolved.chancePositivo,
        confianca: `${resolved.chancePositivo}%`,
        zona: String(parsed.zona ?? "Monitoramento RET e REV + FE"),
        motivo: String(parsed.motivo ?? parsed.confluencia ?? "Monitorando confluência ideal."),
        ativo: String(parsed.ativo ?? "Não identificado"),
        precoAtual: String(parsed.precoAtual ?? "Não visível"),
        taxaEntrada: String(parsed.taxaEntrada ?? "Abertura da próxima vela"),
        payout: String(parsed.payout ?? "Não visível"),
        relatorio: {
          retRevStatus,
          retRevNivel: String(parsed.retRevNivel ?? "Zona Neutra"),
          retRevLeitura: String(parsed.retRevLeitura ?? "Sem extremo ±9/±10 confirmado."),
          feStatus,
          feGatilho: String(parsed.feGatilho ?? "Sem gatilho FE ativo"),
          feLeitura: String(parsed.feLeitura ?? "Aguardando cruzamento ou engolfo confirmado."),
          confluencia: String(parsed.confluencia ?? "Aguardando alinhamento simultâneo."),
          filtroQualidade: String(parsed.filtroQualidade ?? "Monitoramento padrão."),
          classificacaoFinal,
        },
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === "number" ? errorObj.status : 500;
      const message =
        errorObj?.message || "Falha ao processar a análise gráfica com a API Gemini.";

      if (status === 403 || status === 401 || message.includes("API_KEY_INVALID")) {
        return res.status(status).json({
          error: "Chave de API inválida ou sem permissão. Verifique Settings > Secrets.",
        });
      }
      if (status === 429 || message.includes("RESOURCE_EXHAUSTED")) {
        return res.status(429).json({
          error: "Limite de requisições atingido no momento. Aguarde alguns segundos e tente novamente.",
        });
      }

      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: message,
      });
    }
  });

  app.get("/api/server-time", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    return res.json({ serverNowMs: Date.now() });
  });

  app.post("/api/verify-candle-result", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({
          error: "Chave GEMINI_API_KEY não configurada.",
        });
      }

      const {
        imageDataUrl,
        timeframe,
        horarioEntrada,
        horarioVencimento,
        precoReferencia,
        sinal,
        operationalMode,
      } = req.body ?? {};
      const validTimeframe = timeframe === "M15" ? "M15" : timeframe === "M5" ? "M5" : timeframe === "M1" ? "M1" : null;
      const validSignal = sinal === "COMPRA" || sinal === "VENDA" ? sinal : null;
      const isCycle5m = operationalMode === "OPERACIONAL_V4_V5";
      if (!validTimeframe || !validSignal) {
        return res.status(400).json({ error: "Parâmetros inválidos." });
      }

      const imagePayload = extractImagePayload(imageDataUrl);
      if (!imagePayload) {
        return res.status(400).json({ error: "Imagem inválida." });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
        },
      });

      const refPriceNum = parseFloat(String(precoReferencia ?? "").replace(/[^\d.-]/g, ""));
      const hasRefPrice = Number.isFinite(refPriceNum) && refPriceNum > 0;

      const promptText = isCycle5m
        ? `Olhe o gráfico da corretora na imagem agora no vencimento de ${validTimeframe} (${String(horarioVencimento || "")}).
A operação teve entrada às ${String(horarioEntrada || "")} com preço de referência ${String(precoReferencia || "atual no gráfico")}.
1) Leia o PREÇO ATUAL visível na etiqueta do gráfico na direita (precoFinal, somente número se visível, senão "Não visível").
2) Avalie a cor da última vela fechada imediatamente à esquerda (VERDE, VERMELHA, DOJI ou INDEFINIDO).
3) Informe se no horizonte de ${validTimeframe} entre ${String(horarioEntrada || "")} e ${String(horarioVencimento || "")} o preço subiu (ALTA), caiu (BAIXA), empatou (EMPATE) ou está INDEFINIDO.`
        : `Olhe o gráfico de candles ${validTimeframe} da corretora na imagem.
Acabou de encerrar a vela que iniciou em ${String(horarioEntrada || "")} (ou seja, a última vela fechada imediatamente antes da vela atual que acabou de abrir na direita do gráfico).
Identifique a COR dessa última vela fechada (VERDE, VERMELHA, DOJI ou INDEFINIDO) e a cotação atual visível (precoFinal).`;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: [
          {
            role: "user",
            parts: [
              { text: promptText },
              {
                inlineData: {
                  mimeType: imagePayload.mimeType,
                  data: imagePayload.data,
                },
              },
            ],
          },
        ],
        config: {
          temperature: 0.1,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              candleColor: {
                type: Type.STRING,
                description: "VERDE, VERMELHA, DOJI ou INDEFINIDO",
              },
              precoFinal: {
                type: Type.STRING,
                description: "Cotação final visível no gráfico ou Não visível.",
              },
              direcaoMovimento: {
                type: Type.STRING,
                description: "ALTA, BAIXA, EMPATE ou INDEFINIDO.",
              },
              motivo: {
                type: Type.STRING,
                description: "Breve explicação objetiva do fechamento no vencimento.",
              },
            },
            required: ["candleColor", "precoFinal", "direcaoMovimento", "motivo"],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? "{}").trim()) as {
        candleColor?: string;
        precoFinal?: string;
        direcaoMovimento?: string;
        motivo?: string;
      };
      const rawColor = String(parsed.candleColor ?? "").toUpperCase();
      const candleColor: "VERDE" | "VERMELHA" | "DOJI" | "INDEFINIDO" =
        rawColor.includes("VERDE") || rawColor.includes("GREEN")
          ? "VERDE"
          : rawColor.includes("VERMELH") || rawColor.includes("RED")
          ? "VERMELHA"
          : rawColor.includes("DOJI")
          ? "DOJI"
          : "INDEFINIDO";

      const precoFinalStr = String(parsed.precoFinal ?? "Não visível");
      const finalPriceNum = parseFloat(precoFinalStr.replace(/[^\d.-]/g, ""));
      const hasFinalPrice = Number.isFinite(finalPriceNum) && finalPriceNum > 0;

      let direcaoMovimento: "ALTA" | "BAIXA" | "EMPATE" | undefined;
      let diferencaPreco: string | undefined;

      if (hasRefPrice && hasFinalPrice) {
        const diff = finalPriceNum - refPriceNum;
        diferencaPreco = `${diff >= 0 ? "+" : ""}${diff.toFixed(6).replace(/\.?0+$/, (m) => (m.startsWith(".") ? "" : m))}`;
        if (Math.abs(diff) < 1e-8) {
          direcaoMovimento = "EMPATE";
        } else if (diff > 0) {
          direcaoMovimento = "ALTA";
        } else {
          direcaoMovimento = "BAIXA";
        }
      } else {
        const rawDir = String(parsed.direcaoMovimento ?? "").toUpperCase();
        if (rawDir.includes("ALTA")) direcaoMovimento = "ALTA";
        else if (rawDir.includes("BAIXA")) direcaoMovimento = "BAIXA";
        else if (rawDir.includes("EMPATE")) direcaoMovimento = "EMPATE";
      }

      let resultado: "WIN" | "LOSS" | "EMPATE" | "PENDENTE" = "PENDENTE";
      if (isCycle5m && direcaoMovimento) {
        if (direcaoMovimento === "EMPATE") {
          resultado = "EMPATE";
        } else if (direcaoMovimento === "ALTA") {
          resultado = validSignal === "COMPRA" ? "WIN" : "LOSS";
        } else if (direcaoMovimento === "BAIXA") {
          resultado = validSignal === "VENDA" ? "WIN" : "LOSS";
        }
      } else {
        if (candleColor === "VERDE") {
          resultado = validSignal === "COMPRA" ? "WIN" : "LOSS";
        } else if (candleColor === "VERMELHA") {
          resultado = validSignal === "VENDA" ? "WIN" : "LOSS";
        } else if (candleColor === "DOJI") {
          resultado = "EMPATE";
        }
      }

      return res.json({
        candleColor,
        precoFinal: precoFinalStr,
        diferencaPreco,
        direcaoMovimento,
        resultado,
        motivo: String(parsed.motivo ?? ""),
      });
    } catch {
      return res.status(500).json({
        candleColor: "INDEFINIDO",
        resultado: "PENDENTE",
        motivo: "Não foi possível verificar o fechamento da vela automaticamente.",
      });
    }
  });

  app.get("/api/extension.zip", (_req, res) => {
    try {
      const archiveEntries: Array<{ name: string; data: Buffer }> = [];

      for (const fileName of EXTENSION_FILES) {
        const content = Buffer.from(EXTENSION_SOURCES[fileName], "utf8");
        archiveEntries.push({
          name: `orbit-trader-extensao/${fileName}`,
          data: content,
        });
      }

      const zipBuffer = buildZipArchive(archiveEntries);
      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="orbit-trader-extensao.zip"'
      );
      res.setHeader("Cache-Control", "no-store");
      return res.send(zipBuffer);
    } catch {
      return res.status(500).json({
        error: "Não foi possível gerar o pacote ZIP da extensão.",
      });
    }
  });

}
