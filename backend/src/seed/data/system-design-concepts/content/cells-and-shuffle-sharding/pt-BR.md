---
version: 1.0
updatedAt: 2026-12-23
title: "Células e shuffle sharding"
description: "Um cliente envia uma requisição que derruba todo servidor em que toca. Em uma simulação, dar a cada cliente um par sorteado entre 8 servidores reduziu quem fica sem serviço de 25% para 3,6%, e 5 entre 100, a praticamente zero. Como dividir para uma falha não chegar a todos."
difficulty: Advanced
readingTime: 7
tags:
  - Resiliência
  - Escalabilidade
  - Sistemas Distribuídos
  - Arquitetura
prerequisites:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
  - label: "Metastable Failures and Load Shedding"
    slug: metastable-failures-and-load-shedding
  - label: "Multi-Region Architecture and Disaster Recovery"
    slug: multi-region-architecture-and-disaster-recovery
---

## Visão Geral

Oito servidores iguais atrás de um balanceador sobrevivem à perda de um. Não sobrevivem a uma requisição que **derruba quem a atende**: o cliente repete, o balanceador manda para o próximo servidor, e em segundos os oito caíram.

A redundância protege contra falhas independentes. Contra uma falha que segue o cliente (uma requisição envenenada, um abuso, um registro corrompido), o que protege é **limitar quantos servidores cada cliente alcança**. A medida é o raio de impacto: quantos clientes sentem o problema de um.

## Três Formas de Dividir

Um cliente derruba todos os servidores que usa. A simulação contou, entre 20 mil clientes, quantos ficaram **sem nenhum** servidor bom:

| Divisão | Sem serviço | Com parte dos servidores |
|---|---|---|
| todos nos 8 | 100% | 0% |
| 4 grupos fixos de 2 | 25% | 0% |
| **par sorteado entre 8** | **3,6%** | 43% |
| 20 grupos fixos de 5, entre 100 | 5% | 0% |
| **5 sorteados entre 100** | **0,000%** | 23% |

As duas últimas linhas usam os mesmos 100 servidores e dão os mesmos 5 a cada cliente. Só muda a forma de escolher.

## Shuffle Sharding

Com grupos fixos, quem está no grupo do problema perde tudo. Com um sorteio, dois clientes raramente recebem **os mesmos** servidores. Com 8 servidores em pares há 28 combinações, então 1 em 28 (3,6%) divide os dois. Com 5 entre 100, há mais de 75 milhões.

```java
static List<Server> shard(String customerId, List<Server> servers, int size) {
    var copy = new ArrayList<>(servers);
    Collections.shuffle(copy, new Random(stableHash(customerId)));
    return copy.subList(0, size);
}
```

O mesmo cliente recebe sempre os mesmos servidores. Quando a lista de servidores muda, esta versão simples move quase todos. O rendezvous hashing (para cada servidor, calcule `hash(cliente, servidor)` e fique com os maiores) move só os afetados.

O Route 53, o DNS da AWS, usa a técnica com 2.048 servidores virtuais, 4 para cada domínio. São 730 bilhões de combinações, o bastante para cada domínio ter a sua. Um ataque a um domínio não atinge outro por completo.

## Só Funciona Se o Cliente Repete

43% dos clientes da terceira linha perderam um dos seus dois servidores. Se a requisição falha e ninguém tenta o outro, ela se perde:

| Divisão | Requisições perdidas **sem** repetir |
|---|---|
| 4 grupos fixos de 2 | 25,0% |
| par sorteado entre 8 | **25,0%** |

Exatamente igual. O shuffle sharding não reduz o total do estrago: espalha em pedaços pequenos, que uma repetição resolve. Sem um timeout curto, health checks e uma repetição **dentro do shard**, não há ganho.

A repetição não pode sair do shard. Se o balanceador, querendo ajudar, manda a requisição envenenada para os outros servidores, acabou o isolamento.

## Vários Problemas ao Mesmo Tempo

| 3 clientes ruins | Sem serviço |
|---|---|
| 4 grupos fixos de 2 | 60% |
| par sorteado entre 8 | 29% |
| 20 grupos fixos de 5, entre 100 | 14% |
| 5 sorteados entre 100 | **0,003%** |

Com poucos servidores, o ganho acaba rápido. A técnica melhora com o número de servidores, não só com o tamanho do shard.

## Células

O shuffle sharding isola servidores **sem estado**. Mas se todos usam o mesmo banco, o banco é a falha de todos.

Uma **célula** é uma cópia completa do sistema, com aplicação, fila e banco, para uma parte dos clientes. Nenhuma célula chama outra. Na frente há só um roteador fino, que sabe onde cada cliente mora.

```mermaid
flowchart LR
  C[Clientes] --> R[Roteador: cliente para célula]
  R --> A[Célula 1: app, fila, banco]
  R --> B[Célula 2: app, fila, banco]
  R --> D[Célula 3: app, fila, banco]
```

O que se ganha, além do isolamento:

- **Deploy por célula.** Uma versão ruim atinge 1 célula, e para ali.
- **Um limite conhecido.** Você testa uma célula até o máximo. Para crescer, acrescenta células, em vez de descobrir um limite novo em produção.
- **Lugar para clientes grandes**, com uma célula só deles.

E o que se paga: operar N bancos, mover clientes entre células sem parar, e consultas que cruzam todos. O roteador é a única coisa em comum, então precisa ser a parte mais simples: uma tabela em memória, que continua funcionando se a sua fonte cair.

## Por Onde Começar

1. **Limite por cliente** (rate limit, número de conexões). Resolve a maioria dos vizinhos barulhentos, e é barato.
2. **Filas ou pools separados** para quem pode prejudicar os outros.
3. **Shuffle sharding** nos workers e filas sem estado.
4. **Células**, quando uma queda de todos custa mais do que operar várias cópias.

## Trade-offs

- **Menos compartilhamento, mais capacidade ociosa.** Cada shard precisa de folga para os seus próprios picos. Um cliente grande pode não caber em 2 servidores.
- **É mais difícil de diagnosticar.** "1% dos clientes com erro" não aparece na média geral. Meça por shard e por célula.
- **Não protege contra o que é comum**: uma configuração enviada para todo lugar de uma vez, um certificado vencido, o DNS.
- **Células quase vazias custam caro.** Com 3 células, cada falha ainda atinge um terço. Começa a valer com muitas.

## Perguntas de Entrevista

- Uma requisição derruba o processo que a atende. Por que acrescentar servidores não ajuda?
- Com shuffle sharding, falha o mesmo número de requisições que com grupos fixos. Onde está o ganho?
- Como você moveria um cliente de uma célula para outra sem pará-lo?
- O roteador das células é um ponto único de falha. Como torná-lo aceitável?

## Referências

- [Colm MacCárthaigh, "Workload isolation using shuffle-sharding", Amazon Builders' Library](https://aws.amazon.com/builders-library/workload-isolation-using-shuffle-sharding/)
- [AWS Well-Architected: Reducing the Scope of Impact with Cell-Based Architecture](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/reducing-scope-of-impact-with-cell-based-architecture.html)
- [Slack Engineering: Slack's Migration to a Cellular Architecture](https://slack.engineering/slacks-migration-to-a-cellular-architecture/)
