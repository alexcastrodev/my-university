---
version: 1.1
updatedAt: 2026-12-24
title: "Confiabilidade e Tolerância a Falhas: Faults vs. Failures"
description: "Um serviço de recomendações que não respondia levou uma loja inteira a zero. Com um limite de tempo, passaram 59% dos pedidos. Com um disjuntor, 96%. Como um defeito pequeno vira uma parada, e como impedir."
difficulty: Beginner
readingTime: 5
tags:
  - Tolerância a Falhas
  - Fundamentos
  - Confiabilidade
  - Sistemas Distribuídos
prerequisites:
  - Arquitetura cliente-servidor básica
related:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: CAP Theorem
    slug: cap-theorem
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
  - label: Chaos Engineering
    slug: chaos-engineering
---

## Visão Geral

A página de uma loja mostra o produto e, embaixo, recomendações. O serviço de recomendações travou: aceitava a conexão e nunca respondia. Simulei a loja, com 50 pedidos por vez, por 5 segundos:

| A loja | Pedidos atendidos |
|---|---|
| Recomendações normais | 1.940 |
| Travadas, sem limite de tempo | **0** |
| Travadas, com limite de 200 ms | 1.150 |
| Travadas, com limite e disjuntor | **1.860** |

O produto estava pronto em todos os casos. Sem limite, os primeiros 50 pedidos esperaram para sempre, e ocuparam todas as vagas. A parte menos importante derrubou a mais importante.

Um **defeito** é uma parte que quebra. Uma **falha** é o sistema parar para o usuário. Defeitos sempre acontecem. O trabalho é não deixar um virar o outro. Os testes são em Node.js 24.

## Três Defesas

```mermaid
flowchart LR
    P["Pedido"] --> D{"Circuito aberto?"}
    D -->|"sim"| F["Página sem recomendações"]
    D -->|"não"| C["Chamar, até 200 ms"]
    C -->|"respondeu"| O["Página completa"]
    C -->|"timeout"| F
```

1. **Um limite de tempo em toda chamada pela rede.** Muitas bibliotecas vêm sem nenhum, ou com minutos.
2. **Uma resposta alternativa.** Sem recomendações, mostre a página sem elas. Decida para cada dependência: ela é essencial ou opcional?
3. **Um disjuntor.** Depois de 10 falhas seguidas, pare de chamar por 2 segundos. Os 200 ms de cada pedido somem, e o outro serviço tem paz para se recuperar.

Mais detalhes em [Resiliência](circuit-breakers-and-bulkheads).

## A Aritmética das Partes

**Em fila**, os defeitos se somam. Cinco serviços com 99,9%, todos essenciais, dão 99,5%: de 43 minutos para **216 minutos** parados por mês.

**Em paralelo**, eles se multiplicam. Duas cópias com 99% dão 99,99%. Mas só se falharem por motivos diferentes:

| Duas cópias de 99% | Juntas |
|---|---|
| Defeitos independentes | 99,990% |
| 10% dos defeitos em comum | **99,892%** |

Um décimo em comum, e o ganho quase some. E as causas em comum são as de sempre: o mesmo rack, a mesma configuração errada, a mesma versão com o mesmo erro, o mesmo certificado vencido.

É por isso que o defeito mais perigoso não é o disco. É **o que é igual em todo lugar**, e chega a todo lugar ao mesmo tempo.

## Pessoas

A maioria das grandes paradas vem de uma mudança feita por alguém: uma configuração, uma versão, um comando. Culpar a pessoa não evita a próxima. O que ajuda:

- Liberar para 1% primeiro, e poder voltar em um minuto.
- Comandos que mostram o que vão fazer antes de fazer.
- Depois de um incidente, perguntar "o que permitiu isso?", e não "quem?".

## O Backup

Cópias não protegem de tudo. Um `DELETE` errado é copiado para todas em milissegundos. Só um backup de antes salva você.

E um backup nunca restaurado é uma esperança. Restaure uma vez por mês, automaticamente, e meça quanto demora.

## Quanto Basta

100% não existe, e cada nove custa muito mais. O próprio celular do usuário não tem 99,99%. Escolha uma meta pelo que o usuário percebe: veja [SLOs](slos-slis-and-error-budgets).

E lembre que alguns defeitos têm de ser **evitados**, porque não têm cura: dados vazados não voltam.

## Trade-offs

- **Limite curto**: libera rápido, e cancela respostas lentas que chegariam.
- **Mais cópias**: toleram a perda de uma máquina, e não o mesmo erro em todas.
- **Uma resposta sem uma parte**: continua vendendo, e esconde o problema. Meça quantas vezes foi usada.

## Perguntas de Entrevista

- Como um serviço opcional parou a loja inteira?
- O que o disjuntor acrescenta ao limite de tempo?
- Por que duas cópias não multiplicam os noves na prática?
- Contra o que uma cópia do banco não protege?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 2, "Defining Nonfunctional Requirements", seção "Reliability and Fault Tolerance"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Google SRE Book — "Embracing Risk"](https://sre.google/sre-book/embracing-risk/) — SLOs, orçamentos de erro, e por que 100% de confiabilidade é o alvo errado
- [Google SRE Book — "Postmortem Culture: Learning from Failure"](https://sre.google/sre-book/postmortem-culture/) — o que "sem culpa" realmente significa na prática
- [AWS — "Summary of the Amazon S3 Service Disruption in the Northern Virginia (US-EAST-1) Region"](https://aws.amazon.com/message/41926/) — uma revisão de incidente real de um operador digitando errado um comando de runbook, e as mudanças de ferramentas que se seguiram
