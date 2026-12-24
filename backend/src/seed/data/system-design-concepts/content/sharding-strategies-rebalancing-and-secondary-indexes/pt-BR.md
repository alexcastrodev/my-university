---
version: 1.1
updatedAt: 2026-12-24
title: "Estratégias de Sharding, Rebalanceamento, e Índices Secundários"
description: "Com shards por data, um dos oito recebeu 100% das escritas. Por hash, uma chave famosa pôs 56% em um só. Como escolher a chave, dividir uma quente, mover shards, e quanto custa uma busca sem a chave."
difficulty: Advanced
readingTime: 6
tags:
  - Sharding
  - Sistemas Distribuídos
  - Escalabilidade
  - Modelagem de Dados
prerequisites:
  - Consistent Hashing
related:
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: Distributed ID Generation
    slug: distributed-id-generation
  - label: Polyglot Persistence
    slug: polyglot-persistence
---

## Visão Geral

Dividi uma tabela entre oito servidores, por data. Como toda linha nova é de hoje, **um servidor recebeu 100% das escritas** e sete ficaram parados. Paguei por oito e usei um.

Sharding é dividir os dados entre vários servidores. A parte difícil é escolher pelo que dividir. Esta lição compara as opções.

Os números são de uma simulação com 100 mil escritas e oito shards.

## Antes: Você Precisa?

Sharding dificulta junções, transações e regras de unicidade entre servidores, e é difícil de desfazer. Tente antes:

- **Muitas leituras**: réplicas e cache.
- **Consultas lentas**: índices.
- **Tabela grande**: partições no mesmo servidor, e arquivar o que é antigo.
- **Um servidor maior.** Um PostgreSQL aguenta terabytes.

Divida quando as **escritas** ou o **tamanho** não cabem em uma máquina. Ou para separar clientes, por isolamento ou por lei.

## Por Faixa ou por Hash

```mermaid
flowchart TB
    W["Linhas de hoje"] --> R{"Por data"}
    W --> H{"Por hash"}
    R --> R8["Shard 8: 100%"]
    R --> R1["Shards 1 a 7: parados"]
    H --> HA["Todos: cerca de 12,5% cada"]
```

| | Por faixa (`2026-12`) | Por hash da chave |
|---|---|---|
| Escritas de hoje | 100% em um shard | de 12,4% a 12,6% em cada |
| "Tudo de dezembro" | um shard | todos |
| Risco | uma chave que sempre cresce | perder a ordem |

Dá para juntar os dois: hash do cliente, e ordem por data **dentro** do shard. "Os pedidos do cliente 7 em dezembro" vai a um shard só e vem em ordem. É o que Cassandra e DynamoDB fazem com as duas partes da chave.

**A melhor chave é o que aparece em quase todas as consultas.** Em um sistema para empresas, costuma ser a empresa.

## A Chave Quente

O hash distribui **chaves**, e não trabalho. Simulei uma celebridade com metade de todas as escritas:

| | Shard com mais escritas |
|---|---|
| Hash comum | **56,3%** |
| Celebridade dividida em 100 chaves | 13,3% |

Para dividir, junte um número aleatório à chave: `famous:0` até `famous:99`. O preço é ler as 100 e juntá-las. Faça só para as poucas chaves que precisam.

## Mover Shards

Com `hash % número de servidores`, adicionar um servidor move quase tudo: veja [Hash Consistente](consistent-hashing). A solução comum é criar **muito mais shards que servidores** desde o começo, como 1.000 shards em 10 servidores. Para crescer, mova shards inteiros.

Mover usa rede e disco de servidores que já estão ocupados. Deixe a decisão com uma pessoa, ou limite a velocidade. Um servidor lento confundido com um morto começa uma mudança, que deixa os outros lentos também.

Alguém também precisa saber onde está cada shard: um roteador na frente (`mongos`), o próprio cliente, ou qualquer nó que encaminha.

## Buscar Sem a Chave

Os pedidos estão divididos por cliente, e alguém busca por produto:

| | Índice em cada shard | Índice global |
|---|---|---|
| Gravar | um shard | dois ou mais |
| Buscar | **pergunta a todos** | um shard |
| Está atualizado? | sim | em geral, um pouco atrasado |

Perguntar a todos tem um preço escondido: a resposta espera o mais lento. Se cada shard é lento em 1% das chamadas:

| Shards consultados | Buscas que ficam lentas |
|---|---|
| 1 | 1% |
| 8 | 7,7% |
| 100 | **63,4%** |

Se essa busca é frequente, copie os dados para uma tabela dividida por produto, ou para um sistema de busca.

## Trade-offs

- **Por faixa**: boa para períodos, e fácil de concentrar a carga.
- **Por hash**: equilibrado, e buscas por período vão a todos.
- **Um shard por cliente**: fácil de isolar e de apagar, e o maior cliente pode não caber.

## Perguntas de Entrevista

- Por que dividir por data concentra as escritas?
- Por que o hash não resolve o problema da celebridade?
- O que você tenta antes de dividir?
- Por que uma busca em 100 shards fica lenta em 63% dos casos?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 7, "Sharding"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [MongoDB Manual — Shard Keys: ranged vs. hashed sharding](https://www.mongodb.com/docs/manual/core/sharding-shard-key/)
- [AWS — Using Global Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html)
- [Vitess Docs — Resharding](https://vitess.io/docs/user-guides/configuration-advanced/resharding/)
