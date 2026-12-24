---
version: 1.1
updatedAt: 2026-12-24
title: Read/Write Splitting e CQRS-Lite
description: "Gravar no primário e ler logo em seguida na réplica não encontrou a linha em 472 de 500 tentativas. Três formas de resolver, e quando um resumo pronto transforma 55 ms em 0,3 ms."
difficulty: Advanced
readingTime: 6
tags:
  - Sistemas Distribuídos
  - Consistência de Dados
  - CQRS
  - Replicação de Banco de Dados
  - Escalabilidade
prerequisites:
  - CAP Theorem
  - Fundamentos de replicação de banco de dados
  - Consistência eventual
related:
  - The Transactional Outbox Pattern
  - PostgreSQL Quorum Voting and Connection Indirection
  - PostgreSQL Split-Brain Prevention
  - Change Data Capture (CDC)
---

## Visão Geral

Gravei uma linha no banco primário e a procurei logo em seguida na réplica, na mesma máquina, sem carga nenhuma. Em **472 de 500** tentativas, a linha não estava lá. O usuário salva, a página recarrega, e o que ele salvou sumiu.

Separar leituras e escritas é mandar as escritas ao primário e parte das leituras a réplicas. Ajuda quando há muito mais leituras. Esta lição mostra o preço e como pagar menos.

Fiz os testes com o PostgreSQL 18.

## Antes de Criar uma Réplica

Siga esta ordem, porque cada passo é mais caro que o anterior:

1. **Um índice** para a consulta lenta.
2. **Um cache** para o que se repete muito.
3. **Um resumo pronto**, para consultas que somam muitas linhas.
4. **Uma réplica.**
5. **Outro tipo de banco**, como um motor de busca.

Uma réplica copia **todas** as escritas. Então ela não ajuda se o problema é escrever demais.

## O Atraso

```mermaid
sequenceDiagram
    participant U as Usuário
    participant P as Primário
    participant R as Réplica
    U->>P: salva
    P-->>U: salvo
    U->>R: lê
    R-->>U: não encontrado
    P->>R: a cópia chega
```

A réplica recebe a mudança depois da confirmação. Normalmente são poucos milissegundos. Com muita carga ou uma consulta longa na réplica, podem ser minutos.

| Ler logo depois de salvar | Não encontrou |
|---|---|
| Réplica na mesma máquina, sem carga | 472 de 500 |
| Réplica atrasada 200 ms | 50 de 50 |
| Esperando a posição do log | 0 de 20 |

## Três Soluções

**1. Leia do primário o que o usuário acabou de mudar.** Por exemplo, por 5 segundos depois de uma escrita. É a mais simples, e resolve a maioria dos casos.

**2. Espere a réplica chegar lá.** Depois de salvar, pergunte a posição ao primário. Na réplica, espere até ela passar:

```sql
-- no primário, depois do commit
SELECT pg_current_wal_insert_lsn();

-- na réplica, repita até devolver true
SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn;
```

**3. Não leia.** A resposta da escrita já tem os dados. Devolva-os e mostre na tela.

E nunca decida algo importante com uma leitura da réplica. "Ainda tem estoque?" precisa ser perguntado ao primário, na mesma transação que vende.

Uma réplica recusa escritas, com `cannot execute INSERT in a read-only transaction`. No Spring, marque as leituras com `@Transactional(readOnly = true)` e escolha a conexão por isso.

## CQRS-Lite: Um Modelo para Ler

Tabelas boas para escrever nem sempre são boas para ler. Você pode manter um segundo formato, pronto para a tela, **no mesmo banco**. Somei 2 milhões de vendas por produto:

| | Tempo |
|---|---|
| Somar a cada pedido | 55 ms |
| Ler o resumo pronto | 0,3 ms |
| Atualizar o resumo | 56 ms |

```sql
CREATE MATERIALIZED VIEW sales_by_product AS
SELECT product_id, sum(amount) AS total, count(*) AS quantity
FROM sales GROUP BY product_id;

CREATE UNIQUE INDEX ON sales_by_product (product_id);
REFRESH MATERIALIZED VIEW CONCURRENTLY sales_by_product;
```

Com `CONCURRENTLY`, quem está lendo não espera, e o índice único é obrigatório. O resumo fica velho até a próxima atualização: rode a cada minuto, por exemplo.

Esta é a versão leve do CQRS: um modelo para escrever e outro para ler, sem um segundo sistema. A versão completa aparece em [Event Sourcing e CQRS](event-sourcing-and-cqrs).

## Quando um Segundo Banco Vale a Pena

Quando a pergunta é de um tipo que o seu não responde bem: busca em texto com erros de digitação, ou análise de bilhões de linhas. Aí você vai precisar manter os dois iguais, com [CDC](change-data-capture).

Usar um segundo banco só para buscar por chave não compensa. Um índice ou um cache faz isso.

## Trade-offs

- **Réplica**: mais leituras, e a possibilidade de ver dado antigo.
- **Resumo pronto**: leitura muito rápida, e um tempo para atualizar.
- **Cada cópia é mais uma coisa** para acompanhar. Crie um alerta para o atraso da réplica.

## Perguntas de Entrevista

- Por que um usuário pode não encontrar o que acabou de salvar?
- Cite duas formas de resolver isso sem esperar a réplica.
- Por que uma réplica não ajuda um sistema que escreve demais?
- Quando uma view materializada é melhor que uma réplica?

## Referências

- Martin Fowler, ["CQRS"](https://martinfowler.com/bliki/CQRS.html) (bliki)
- microservices.io — [Pattern: CQRS](https://microservices.io/patterns/data/cqrs.html)
- [PostgreSQL Documentation — High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html)
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/) (O'Reilly, 2017) — Capítulo 5, "Replication"
