---
version: 1.1
updatedAt: 2026-12-24
title: "Rastreamento Distribuído e Observabilidade"
description: "O carrinho levou 268 ms, e cada chamada era rápida. O rastreamento mostrou 8 em fila. Juntas, 36 ms. Como seguir um pedido por muitos serviços, e por que guardar 1% deles perdeu todos os 124 erros."
difficulty: Advanced
readingTime: 5
tags:
  - Observabilidade
  - Sistemas Distribuídos
  - Microsserviços
  - Monitoramento
  - Confiabilidade
prerequisites:
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
  - label: "The API Gateway"
    slug: api-gateway
related:
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Designing a Metrics Monitoring and Alerting System"
    slug: metrics-monitoring-and-alerting-system
---

## Visão Geral

A página do carrinho está lenta. A equipe dos preços mostra o gráfico dela: "respondemos em 30 ms". É verdade. A equipe do carrinho também não acha nada.

O rastreamento de **um** pedido mostrou o que nenhum gráfico mostra:

| | Tempo |
|---|---|
| Carrinho, pedindo 8 preços **um depois do outro** | 268 ms |
| Carrinho, pedindo os 8 **juntos** | **36 ms** |

Ninguém era lento. O problema estava na **forma** das chamadas, e só aparece quando alguém vê o pedido inteiro.

## Três Sinais

| Sinal | Responde | Exemplo |
|---|---|---|
| **Métricas** | algo está errado? | os erros subiram para 3% |
| **Rastreamentos** | onde? | na chamada aos preços |
| **Logs** | por quê? | "connection refused" |

Use nessa ordem. E ponha o número do rastreamento nos logs, para pular de um ao outro.

## Como Funciona

Cada pedaço de trabalho é um **span**: nome, início, duração e quem chamou. Todos os do mesmo pedido têm o mesmo **número de rastreamento**. Ele viaja entre os serviços em um cabeçalho, definido pelo W3C:

`traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`

A segunda parte é o rastreamento. A terceira, o span que chamou.

```mermaid
flowchart TB
    A["carrinho 268 ms"] --> B["preço 1, 32 ms"]
    A --> C["preço 2, 30 ms"]
    A --> D["... até 8"]
```

Para ver que não há mágica, este é o mecanismo inteiro em Node.js:

```javascript
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

const current = new AsyncLocalStorage();
const id = (bytes) => randomBytes(bytes).toString('hex');

export function handle(req, work) {
  const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-/.exec(req.headers.traceparent ?? '');
  const caller = { traceId: match?.[1] ?? id(16), spanId: match?.[2] };
  return current.run(caller, work);
}

export async function span(name, work) {
  const parent = current.getStore();
  const mine = { traceId: parent.traceId, spanId: id(8), parentId: parent.spanId };
  const start = performance.now();
  try {
    return await current.run(mine, work);
  } finally {
    console.log(JSON.stringify({ name, ...mine, ms: Math.round(performance.now() - start) }));
  }
}

export function call(url) {
  const { traceId, spanId } = current.getStore();
  return fetch(url, { headers: { traceparent: `00-${traceId}-${spanId}-01` } });
}
```

O `AsyncLocalStorage` lembra em que pedido cada pedaço de código está, sem passar como parâmetro. No teste, os 9 spans de dois serviços saíram com o mesmo rastreamento.

**Em produção, não escreva isso.** Use o OpenTelemetry, que faz automaticamente para HTTP, bancos e filas na maioria das linguagens, e envia para qualquer ferramenta: Jaeger, Grafana Tempo, Sentry, Datadog.

## Quais Guardar

Guardar todos é caro. Simulei 100 mil pedidos, com 124 erros e 196 lentos:

| | Guardados | Erros guardados | Lentos guardados |
|---|---|---|---|
| Sortear 1% no **começo** | cerca de 1.000 | **0** | 4 |
| Decidir no **fim** | 1.339 | **124** | **196** |

O sorteio no começo não sabe o que vai acontecer. Decidir no fim guarda todo erro, todo lento e 1% do resto, por quase o mesmo volume. Precisa de um coletor (o OpenTelemetry Collector faz) que segure os spans na memória por alguns segundos.

Com pouco tráfego, guarde 100% e siga em frente.

## Onde o Rastreamento Se Quebra

- **Filas**: ponha o `traceparent` na mensagem. Senão começa um rastreamento novo do outro lado.
- **Um serviço sem instrumentação** no meio, que não repassa o cabeçalho.
- **Relógios**: se diferem, o filho parece começar antes do pai.

## O Que Pôr em Cada Span

O que você gostaria de filtrar em um incidente: cliente, versão, região, tipo de pagamento. Rastreamentos aceitam valores que variam muito. Métricas não: uma métrica com o número do usuário cria uma série para cada um, e a fatura explode.

E nunca senhas, tokens ou dados pessoais. O texto do SQL vai sem os valores.

## Trade-offs

- **Rastreamentos**: mostram o caminho, e custam armazenamento e algum processamento.
- **Amostrar no começo**: barato, e perde os raros. **No fim**: guarda o que importa, e precisa de mais uma peça.
- **Uma aplicação só** também ganha: consultas repetidas em um laço aparecem à primeira vista.

## Perguntas de Entrevista

- Como a página pode ser lenta se todos os serviços são rápidos?
- O que viaja no cabeçalho `traceparent`?
- Por que o sorteio de 1% não guardou nenhum erro?
- Por que não pôr o número do usuário em uma métrica?

## Referências

- [Sigelman, Barroso, Burrows, et al. — "Dapper, a Large-Scale Distributed Systems Tracing Infrastructure" (Google Technical Report, 2010)](https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/)
- Charity Majors, Liz Fong-Jones, George Miranda, [*Observability Engineering*](https://www.oreilly.com/library/view/observability-engineering/9781492076445/) (O'Reilly, 2022)
- [OpenTelemetry Documentation — Traces](https://opentelemetry.io/docs/concepts/signals/traces/)
- [OpenTelemetry Documentation — Sampling](https://opentelemetry.io/docs/concepts/sampling/)
- [W3C Recommendation — Trace Context](https://www.w3.org/TR/trace-context/)
