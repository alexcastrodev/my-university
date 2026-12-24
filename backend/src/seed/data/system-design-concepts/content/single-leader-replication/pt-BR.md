---
version: 1.1
updatedAt: 2026-12-24
title: "Replicação de Líder Único"
description: "O primário confirmou 59.168 pagamentos e morreu. A réplica que assumiu tinha 58.941. O que a replicação assíncrona perde, quanto custa a síncrona, e por que o primário antigo é perigoso quando volta."
difficulty: Intermediate
readingTime: 6
tags: [Replicação, Sistemas Distribuídos, Modelos de Consistência, Tolerância a Falhas]
prerequisites: ["CAP Theorem"]
related:
  - {label: "CAP Theorem", slug: cap-theorem}
  - {label: "Consensus and Coordination Services", slug: consensus-and-coordination-services}
  - {label: "Multi-Leader and Leaderless Replication", slug: multi-leader-and-leaderless-replication}
---

## Visão Geral

Matei um primário PostgreSQL no meio de uma carga de pagamentos. Ele tinha confirmado **59.168** aos clientes. A réplica que assumiu o lugar dele tinha **58.941**. 227 pessoas receberam "pagamento confirmado", e o pagamento não existe.

Nada estava quebrado: é a configuração padrão. Esta lição mostra como um primário copia dados para as réplicas e o que você escolhe ao configurar.

Fiz o teste com o PostgreSQL 18 e um atraso de 20 ms em cada direção entre os dois servidores.

## Como Funciona

1. Toda escrita vai para o **líder** (ou primário).
2. O líder manda seu log de mudanças para os **seguidores** (ou réplicas).
3. Cada seguidor aplica as mudanças na mesma ordem.

As leituras podem ir a qualquer um. Como só um servidor recebe escritas, não há conflito entre duas escritas. PostgreSQL, MySQL, MongoDB e cada partição do Kafka funcionam assim.

Isso aumenta a capacidade de leitura e protege da perda de uma máquina. **Não** aumenta a capacidade de escrita: para isso, veja [Sharding](sharding-strategies-rebalancing-and-secondary-indexes).

## Esperar a Réplica ou Não

```mermaid
sequenceDiagram
    participant C as Cliente
    participant L as Líder
    participant F as Réplica
    C->>L: pagar
    L->>L: grava
    L-->>C: ok, se assíncrona
    L->>F: manda a mudança
    F-->>L: recebi
    L-->>C: ok, se síncrona
```

| | Assíncrona (padrão) | Síncrona |
|---|---|---|
| Tempo mediano de uma escrita | 0,4 ms | 84 ms |
| Confirmadas, antes da queda | 59.168 | 264 |
| Perdidas na troca de servidor | **227** | **0** |
| Com a réplica parada | continua | **a escrita espera, sem fim** |

A síncrona esperou a viagem pela rede, e às vezes duas. Entre servidores da mesma cidade, uma viagem leva cerca de 1 ms e a diferença é pequena. Entre continentes, é o que a tabela mostra, ou pior.

Veja a última linha: com uma réplica síncrona só, a queda dela para as escritas. Use duas, e espere qualquer uma delas:

```sql
ALTER SYSTEM SET synchronous_standby_names = 'ANY 1 (s1, s2)';
SELECT pg_reload_conf();
```

Você também pode escolher por transação: `SET LOCAL synchronous_commit = off` para o que pode se perder, como uma visita a uma página.

## Trocar o Líder

Quando o líder morre, uma réplica assume o lugar dele. Isso se chama **failover**, e tem três perigos:

**1. Perder as últimas escritas**, como no teste.

**2. Dois líderes.** Liguei o antigo de novo. Ele aceitou uma escrita, e o novo também. Dali em diante, são dois bancos diferentes. Isso se chama *split brain*. O antigo precisa ser impedido de voltar sozinho, ou voltar como réplica.

**3. Alarme falso.** Ninguém consegue distinguir um servidor morto de um lento. Com um limite curto, um líder sobrecarregado é trocado no pior momento.

Não escreva essa automação. Use o Patroni, o serviço da sua nuvem, ou um banco com [consenso](consensus-and-coordination-services). E teste a troca antes de precisar dela.

## A Réplica Está Atrasada

A réplica recebe a mudança um pouco depois. Três coisas estranhas podem acontecer com o usuário:

| O que o usuário vê | Solução |
|---|---|
| Ele comenta, e o comentário não aparece | ler do líder por alguns segundos depois de gravar |
| O comentário aparece e, ao recarregar, some | ler sempre da mesma réplica |
| A resposta aparece antes da pergunta | manter as duas no mesmo shard |

Os detalhes e as medições estão em [Separação de Leituras e Escritas](read-write-splitting-and-cqrs-lite).

## O Que Viaja no Log

- **Físico**: os bytes do disco. Simples e completo, e exige a mesma versão dos dois lados.
- **Lógico**: "a linha 7 mudou para isto". Funciona entre versões diferentes, então serve para atualizar o banco com pouca parada. Também é a base do [CDC](change-data-capture).

Sistemas antigos mandavam o próprio comando SQL. Com `now()` ou `random()`, cada réplica ficava com um valor diferente.

## Trade-offs

- **Assíncrona** é rápida, e perde as últimas escritas em uma queda.
- **Síncrona** não perde, e depende da réplica e da rede.
- **Uma réplica não é um backup.** Um `DELETE` sem `WHERE` chega lá em milissegundos.

## Perguntas de Entrevista

- Como um pagamento confirmado ao cliente pode sumir?
- O que acontece com as escritas se a única réplica síncrona cair?
- O que é split brain, e como evitá-lo?
- Por que adicionar réplicas não ajuda quem escreve muito?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 6, "Replication", seção "Single-Leader Replication"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [PostgreSQL Documentation — Log-Shipping Standby Servers and Streaming Replication](https://www.postgresql.org/docs/current/warm-standby.html)
- [PostgreSQL Documentation — Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html)
- [MySQL 8.4 Reference Manual — Replication Formats (statement-based vs. row-based)](https://dev.mysql.com/doc/refman/8.4/en/replication-formats.html)
