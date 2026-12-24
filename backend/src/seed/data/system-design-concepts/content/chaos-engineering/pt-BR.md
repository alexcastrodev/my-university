---
version: 1.1
updatedAt: 2026-12-24
title: "Engenharia do Caos"
description: "Acreditávamos que o cache era opcional. Pausamos o Redis por 5 segundos, e as respostas foram de 0 para 4.541 ms. Três opções no cliente, e viraram 116 ms. Como fazer um experimento que acha isso antes dos seus usuários."
difficulty: Advanced
readingTime: 5
tags:
  - Resiliência
  - SRE
  - Confiabilidade
  - Sistemas Distribuídos
  - Testes
prerequisites:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Multi-Region Architecture and Disaster Recovery"
    slug: multi-region-architecture-and-disaster-recovery
---

## Visão Geral

O código tinha um `try/catch` em volta do Redis e, se falhasse, lia do banco. Todos concordavam: "se o cache cair, a aplicação continua". Testei. Com 200 pedidos por segundo passando, **pausei** o Redis por 5 segundos:

| | Mediana no primeiro segundo da pausa |
|---|---|
| Esperávamos | cerca de 15 ms (o tempo do banco) |
| Aconteceu, com as opções padrão | **4.541 ms** |
| Depois de três opções | **116 ms** |

O `catch` nunca foi executado. O cliente não deu erro: ele esperou. É para isso que serve a **engenharia do caos**: provocar um defeito pequeno, de propósito, para descobrir se o que acreditamos é verdade.

Fiz os testes com o Redis 8, o `ioredis` 5 e o Node.js 24.

## O Que Estava Errado

```javascript
const redis = new Redis(url, {
  commandTimeout: 100,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
});

async function getProduct(id) {
  try {
    const cached = await redis.get(`product:${id}`);
    if (cached) return JSON.parse(cached);
  } catch {
    // The cache is optional: continue to the database.
  }
  return findInDatabase(id);
}
```

- **`commandTimeout`**: sem ele, um comando espera o tempo que for.
- **`enableOfflineQueue: false`**: por padrão, com a conexão caída, o cliente **guarda** os comandos para mandar depois.
- **`maxRetriesPerRequest`**: por padrão são 20 tentativas.

Ninguém lê essas linhas na documentação antes do primeiro incidente. O experimento leu por nós.

## Desligado e Travado São Diferentes

| Mediana no primeiro segundo | Padrão | Ajustado |
|---|---|---|
| Redis **desligado** | 4.829 ms | 15 ms |
| Redis **pausado** | 4.541 ms | 116 ms |

Quando está desligado, a conexão é recusada na hora, e o código ajustado vai direto ao banco. Quando está travado, cada pedido espera o limite inteiro. Teste os dois. Na vida real, lento é mais comum que morto.

## Um Experimento Tem Quatro Partes

```mermaid
flowchart LR
    H["Hipótese: sem cache, até 50 ms"] --> F["Defeito: pausar o Redis por 5 s"]
    F --> M["Medir: tempo e erros"]
    M -->|"confirmada"| C["Mais confiança"]
    M -->|"errada"| X["Corrigir e repetir"]
    X --> F
```

1. **O que é normal**, em um número que o usuário sente: pedidos por minuto, tempo de resposta.
2. **Uma hipótese** com um número. "Vai continuar bem" não pode ser provado errado.
3. **Um defeito**, que poderia acontecer.
4. **Um botão de parar**, e quem pode apertar, definidos antes.

Sem hipótese, é só quebrar coisas.

## Por Onde Começar

Não em produção. O experimento acima cabe em um script com `docker pause` e `docker stop`, no seu computador, e pode rodar a cada mudança do código.

| Defeito | O que costuma achar |
|---|---|
| Pausar uma dependência | limite de tempo faltando |
| Desligar um servidor | pedidos cortados no meio |
| Somar 300 ms à rede | chamadas em série, uma por uma |
| Encher o disco | logs sem limite |
| Trocar o líder do banco | conexões que nunca voltam |
| Vencer um certificado | ninguém foi avisado |

Vá para produção só quando os ambientes anteriores passarem, com uma parte pequena dos usuários, em horário de trabalho e com a equipe olhando. Se você **já sabe** que vai falhar, não teste: corrija.

## A Pergunta Seguinte

Confirmado que funciona sem o cache, resta outra: o **banco** aguenta todo o tráfego que o cache segurava? No teste, 200 por segundo passaram a ir para ele. Se o cache atende 95% de 10 mil pedidos por segundo, o banco vai de 500 para 10 mil. É outra hipótese, e outro experimento.

## Trade-offs

- **Em testes**: seguro e automático, e não tem o tráfego real nem a configuração real.
- **Em produção**: mostra a verdade, e pode causar um incidente real.
- **Vale mais** em sistemas com muitas partes. Com um servidor e um banco, comece por restaurar o backup.

## Perguntas de Entrevista

- Por que o `catch` nunca foi executado?
- Por que uma dependência travada é pior que uma desligada?
- O que torna uma hipótese testável?
- A aplicação sobreviveu sem o cache. O que ainda falta testar?

## Referências

- [Principles of Chaos Engineering](https://principlesofchaos.org/) — manifesto da comunidade, originalmente escrito por engenheiros da Netflix
- Casey Rosenthal & Nora Jones, [*Chaos Engineering: System Resiliency in Practice*](https://www.oreilly.com/library/view/chaos-engineering/9781492043850/) (O'Reilly, 2020)
- [The Netflix Simian Army](https://netflixtechblog.com/the-netflix-simian-army-16e57fbab116) — Netflix Technology Blog
- [Netflix/chaosmonkey](https://github.com/Netflix/chaosmonkey) — Netflix, repositório GitHub
- [REL12-BP05 Conduct game days regularly](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/rel_testing_resiliency_game_days_resiliency.html) — AWS Well-Architected Framework, Reliability Pillar
