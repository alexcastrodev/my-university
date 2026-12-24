---
version: 1.1
updatedAt: 2026-12-24
title: "O Discurso de Elevador do Cassandra: Distribuído, Descentralizado e de Onde Ele Veio"
summary: O que é o Cassandra, o que ele faz bem quando um servidor cai e quando é um exagero.
---
## Objective

O Cassandra é um banco feito para escrever muito, o tempo todo, sem parar quando um servidor cai. No meu teste, com um de três nós fora, ele continuou gravando e lendo. Em troca, só busca pela chave. Esta lição diz o que ele é, para quem, e quando é um exagero.

## Use Cases

- Decidir se o seu projeto precisa do Cassandra.
- Explicá-lo a um time em poucos minutos.
- Comparar com PostgreSQL e DynamoDB.

## Deep Dive

Rodei os exemplos com Cassandra 5.0.

### O que ele é

- **Todos os nós são iguais.** Não há um principal: qualquer um recebe escritas.
- **Os dados são divididos** pela partition key, e cada pedaço tem cópias em vários nós (em geral 3).
- **Você escolhe, em cada pedido,** quantas cópias precisam responder.
- **Para crescer, acrescente nós.** O dobro de nós, cerca do dobro da capacidade.

### O que ele faz bem

Parei nós de um grupo de três, com três cópias de cada dado:

| Nós fora | Com a maioria (`QUORUM`) | Com uma cópia (`ONE`) |
|---|---|---|
| 0 | funciona | funciona |
| 1 | **funciona** | funciona |
| 2 | erro | funciona, com menos garantia |

Não há espera pela escolha de um novo líder, porque não há líder. No MongoDB, a mesma falha fez as escritas esperarem 11 segundos.

### O que ele não faz

```sql
SELECT * FROM readings WHERE country = 'PT';
```

```text
Cannot execute this query as it might involve data filtering
and thus may have unpredictable performance
```

A busca sem a chave é recusada. Também não há `JOIN`. Parece SQL, mas você precisa conhecer as buscas antes, e criar uma tabela para cada uma.

### Casos bons e ruins

| Bom | Ruim |
|---|---|
| Medidas, mensagens, histórico de eventos | Relatórios com filtros livres |
| Muito mais escritas do que um servidor aceita | Menos de algumas centenas de GB |
| Usuários em vários continentes | Estoque e saldo, com muitas transações |
| Dados que vencem sozinhos (TTL) | Filas: apagar muito o deixa lento |

### Compare

| | Cassandra | DynamoDB | PostgreSQL |
|---|---|---|---|
| Quem cuida | você | AWS | você, ou um serviço |
| Onde roda | em qualquer lugar | AWS | em qualquer lugar |
| Buscas novas | uma tabela nova | um índice novo | uma linha nova |
| Escrever em várias regiões | sim, nativo | sim, tabelas globais | difícil |

### O custo real

A produção começa com três nós, com 32 GB de memória cada, e alguém que saiba operá-los: reparos toda semana, discos pela metade para sobrar espaço para a compactação. Se os seus dados cabem em um PostgreSQL, use PostgreSQL.

## Trade-offs

- **Dado repetido é a regra:** a mesma informação em duas ou três tabelas, e a sua aplicação as mantém iguais.
- **O ScyllaDB** fala a mesma linguagem, e pode precisar de menos máquinas.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 2, "Introducing Cassandra", p. 15-35](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Avinash Lakshman and Prashant Malik, "Cassandra: A Decentralized Structured Storage System" (LADIS 2009)](https://www.cs.cornell.edu/projects/ladis2009/papers/lakshman-ladis2009.pdf) - doc
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) - doc
- [Chang et al., "Bigtable: A Distributed Storage System for Structured Data" (OSDI 2006)](https://research.google.com/archive/bigtable-osdi06.pdf) - doc
- [Apache Cassandra Documentation, Architecture Overview](https://cassandra.apache.org/doc/latest/cassandra/architecture/overview.html) - doc
- [IBM Newsroom, IBM to Acquire DataStax, Deepening watsonx Capabilities (February 2025)](https://newsroom.ibm.com/2025-02-25-ibm-to-acquire-datastax,-deepening-watsonx-capabilities-and-addressing-generative-ai-data-needs-for-the-enterprise) - doc
