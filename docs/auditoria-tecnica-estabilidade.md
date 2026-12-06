# Relatório técnico de auditoria — Fifth Candle Entry

Data da inspeção: 2026-12-06
Escopo: leitura estática dos arquivos disponíveis no repositório, com alterações propostas isoladas em branch. Nenhum teste local, build, lint ou teste em navegador foi executado nesta inspeção.

## Resumo executivo

Foram identificados riscos de manutenção, validação de dados e segurança da comunicação entre a página e a extensão. Esta auditoria não comprova que todas as funcionalidades estejam operacionais. Não foram apagados arquivos nem alterada a branch principal.

## Achados

### A1 — Tipagem desativada em módulos centrais
**Gravidade: alta para manutenção**
Arquivos observados incluem `src/orbit/App.tsx` e `src/lib/orbit-api.server.ts`, além de componentes citados anteriormente (`CandleTimer`, `HistoryLedger`, `SignalCard`) com diretivas `@ts-nocheck`.
**Recomendação:** remover a diretiva gradualmente, corrigindo os erros TypeScript por módulo e adicionando testes. Não remover em massa antes de compilar.

### A2 — Tipo Timeframe excessivamente amplo
**Gravidade: média**
`src/orbit/types/trading.ts` define `Timeframe = string`, enquanto a API valida M1–M60. `src/orbit/utils/trading-cycle.ts` implementa conversão específica para M1, M5 e fallback para 15 minutos.
**Recomendação:** definir tipo de domínio explícito e alinhar opções de interface, API e cálculo. A validação deve rejeitar períodos não suportados em vez de assumir silenciosamente 15 minutos.

### A3 — Cálculos de tempo em caminhos diferentes
**Gravidade: alta para consistência**
`src/orbit/App.tsx` contém `getAvalonState`, `getCycleState` e `getTargetMeta`; `src/orbit/utils/trading-cycle.ts` contém `createCycleAnchor`, `getCycleSnapshot` e `getTimeframeMinutes`.
**Recomendação:** criar testes unitários de fronteira de minuto, mudança de período, offset de relógio e expiração. Só depois considerar consolidar funções; os caminhos podem ter semânticas diferentes e não devem ser apagados por semelhança superficial.

### A4 — Ponte de mensagens baseada em postMessage
**Gravidade: alta para segurança**
`src/orbit/App.tsx` e `extension/orbit-bridge.js` usam `window.postMessage` com campos como `source: "ORBIT_TRADER_APP"`. A verificação de `event.source === window` e do texto `source` não autentica o script que enviou a mensagem: scripts executados na mesma página podem produzir mensagens com a mesma estrutura.
**Recomendação:** validar rigorosamente o esquema, tipo, tamanho e estado de cada mensagem; rejeitar broker, direção e payloads fora de enumerações; usar confirmação/nonce de sessão quando viável; nunca tratar o campo `source` como autenticação. Rever também o fallback de target origin `*`.

### A5 — Tratamento silencioso de JSON inválido no shim
**Gravidade: média**
`src/lib/express-shim.server.ts` substitui corpo POST inválido por `{}` ao capturar falha de `request.json()`.
**Correção aplicada nesta branch:** o shim agora responde 400 para JSON malformado e para corpos que não sejam objetos JSON, sem chamar o handler. Foram adicionados testes para rota inexistente, POST válido, JSON malformado e corpo não-objeto. **Execução dos testes ainda pendente.**

### A6 — Validação do payload de imagem
**Gravidade: média**
`src/lib/orbit-api.server.ts` valida MIME e limita o tamanho do texto Base64 extraído, mas o limite efetivo de corpo HTTP e o custo agregado de múltiplas imagens precisam ser verificados no runtime/hosting.
**Recomendação:** impor limite de corpo na camada HTTP, limitar número e tamanho total das imagens, validar dimensões quando possível e padronizar erros 400/413/415. Não confiar apenas no tamanho da string após o parser.

### A7 — Listas de arquivos da extensão repetidas
**Gravidade: baixa**
`src/lib/orbit-api.server.ts` mantém `EXTENSION_SOURCES` e `EXTENSION_FILES`. Uma é o mapa nome-conteúdo e outra define a ordem/seleção do pacote.
**Recomendação:** não apagar uma delas sem necessidade. Se a manutenção confirmar duplicação de nomes, derivar a lista de uma única fonte de verdade e testar o ZIP resultante.

### A8 — Configuração de lint não verifica arquivos JavaScript da extensão
**Gravidade: média**
A configuração `eslint.config.js` aplica o bloco principal a arquivos `*.ts` e `*.tsx`; os scripts críticos da extensão são JavaScript.
**Recomendação:** adicionar configuração ESLint específica para `extension/**/*.js`, com globals Chrome MV3 e regras compatíveis. Executar lint separadamente para garantir cobertura.

### A9 — Testes configurados, cobertura ainda não comprovada
**Gravidade: alta para liberação**
`package.json` define `build`, `lint` e `test`; `vitest.config.ts` aponta para testes em `src/**/*.{test,spec}.{ts,tsx}`. Foram adicionados testes para o shim HTTP e cálculos de ciclo existentes. Também foi criado `.github/workflows/ci.yml` para executar instalação congelada, lint, Vitest e build em Pull Requests. A API de workflows ainda não retornou uma execução para os commits desta branch; portanto, os testes não estão comprovados como aprovados.
**Próxima ação:** obter os resultados do GitHub Actions e corrigir os erros que aparecerem antes de integrar.

### A10 — Estados padrão e configuração de extensão merecem revisão
**Gravidade: média**
`extension/background.js` define `enabled: true`, `onlyDemo: true` e outras preferências. A combinação e as transições entre configuração salva, padrão e confirmações precisam de testes de migração e reinicialização do service worker.
**Recomendação:** testar instalação limpa, atualização da versão anterior, reinício do service worker e estado seguro após falha. Preferir estado inicial conservador e explícito.

## Itens que não devem ser apagados sem rastreamento

- `EXTENSION_SOURCES` e `EXTENSION_FILES`: papéis diferentes no empacotamento.
- Funções de cálculo de ciclo e período: podem representar modos distintos.
- Arquivos da extensão referenciados por imports `?raw`: remoção quebra a geração do pacote.

## Plano de validação recomendado

1. Instalar dependências com `bun install --frozen-lockfile`, usando o `bun.lock` existente.
2. Executar `bunx tsc --noEmit`.
3. Executar `bun run lint`.
4. Executar `bun run test`.
5. Executar `bun run build`.
6. Validar manifesto MV3 e consistência entre arquivos empacotados.
7. Testar bridge em página local isolada com mensagens válidas, inválidas e origem inesperada.
8. Fazer teste de instalação/atualização da extensão em ambiente isolado.
9. Registrar resultados, versões, logs e limitações antes de aprovar release.

## Limitações desta auditoria

- Inspeção estática de arquivos, sem execução local do repositório.
- Não foram verificados segredos ou configurações privadas do ambiente de deploy.
- Não foi feita validação funcional de corretoras ou de execução de operações.
- Não há evidência de que todas as funcionalidades estejam aprovadas.
- Nenhum arquivo foi excluído. O shim HTTP foi alterado na branch de auditoria; a branch principal permanece intocada.

## Status

**Auditoria estática parcial concluída. Correção do shim implementada; testes do shim e do cálculo de ciclo adicionados; workflow de CI criado. Build, lint e testes ainda não foram executados/aprovados. Os módulos de execução da extensão e a lógica de sinais não foram alterados.**
