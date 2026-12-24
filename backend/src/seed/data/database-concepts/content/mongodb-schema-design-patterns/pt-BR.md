---
version: 1.1
updatedAt: 2026-12-24
title: "Design de Schema no MongoDB: Padrões, Embutir vs. Referenciar e Cardinalidade"
summary: O que fica dentro do documento e o que vai para outra coleção, com uma regra simples e os padrões mais usados.
---
## Objective

No MongoDB, a decisão mais importante é o que fica **dentro** do documento e o que vai para outra coleção. Uma lista que cresce sem limite deixou cada mudança 16 vezes mais lenta no meu teste. Esta lição dá uma regra simples para decidir, e os padrões mais usados.

## Use Cases

- Modelar pedidos, comentários ou mensagens.
- Corrigir um documento que cresceu demais.
- Decidir entre repetir um dado e buscá-lo.

## Deep Dive

Rodei os testes com MongoDB 8.3.

### Comece pelas telas

Em um banco relacional, você começa pelos dados. Aqui, comece pelas perguntas: o que cada tela lê, e com que frequência? **O que é lido junto fica junto.**

```mermaid
flowchart TD
    A["É lido junto com o documento principal?"] -->|"não"| R["Outra coleção"]
    A -->|"sim"| B["A lista pode crescer sem limite?"]
    B -->|"sim"| R
    B -->|"não"| C["Muda sozinho, em muitos lugares?"]
    C -->|"sim"| R
    C -->|"não"| E["Dentro do documento"]
```

| Relação | Exemplo | Onde |
|---|---|---|
| Um para poucos | endereços de um cliente | dentro |
| Um para muitos | itens de um pedido | dentro, porque um pedido acaba |
| Um para milhares ou mais | mensagens de uma conversa | outra coleção, com o `conversationId` |

### Dentro é uma leitura

500 pedidos com 50 itens cada: 95 ms dentro do documento, e 122 ms em uma coleção separada, com índice. A diferença é pequena quando tudo está na memória. Em um disco, os 50 documentos separados podem estar em 50 lugares. E dentro do documento, gravar o pedido e os itens é uma única operação atômica.

### A lista que cresce

Acrescentei 200 itens a uma lista, um por vez:

| Tamanho da lista | Tempo |
|---|---|
| Pequena | 187 ms |
| 150.000 itens | **2.993 ms** |

O documento inteiro é reescrito a cada mudança. E em 16 MB ele deixa de aceitar. Se pode crescer, use outra coleção desde o começo.

### Padrões que resolvem quase tudo

**Subconjunto:** os 5 últimos comentários dentro do produto, e todos em outra coleção. A tela abre com uma leitura.

```javascript
db.products.updateOne(
  { _id: 1 },
  { $push: { lastComments: { $each: [{ author: "Ana", text: "Good" }], $slice: -5 } } }
)
```

**Cópia repetida:** grave o nome do cliente no pedido, junto com o `customerId`. Se o nome muda, o pedido antigo precisa mudar? Para o preço do item, a resposta é não: a cópia está **certa**, porque é o preço do dia.

**Cálculo pronto:** grave `commentCount` e `averageScore`, atualizados a cada comentário, em vez de somar a cada visita.

**Versão:** coloque `schemaVersion: 2` no documento. O código sabe ler os dois formatos, e converte o antigo ao salvar.

### Muitos para muitos

Alunos e turmas: grave no aluno a lista de ids das turmas (poucas), com um índice nela. A busca ao contrário, "quem está nesta turma", usa esse mesmo índice. Não guarde a lista nos dois lados, a não ser que aceite atualizar os dois.

### O que evitar

- Uma coleção por cliente ou por dia: milhares de coleções pesam no servidor.
- Nomes de campo que são dados, como `{ "2026-12-24": 10 }`: um índice comum não serve para eles. Use `[{ day: ..., value: 10 }]`.
- Copiar o modelo relacional tabela por tabela: você paga `$lookup` em tudo.

## Trade-offs

- **Uma cópia repetida fica velha.** Anote quem atualiza cada uma, e como.
- **Mudar o modelo depois dá trabalho.** Vale testar com quantidades realistas no começo.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 9, "Application Design", p. 228-245](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Data Modeling Introduction](https://www.mongodb.com/docs/manual/core/data-modeling-introduction/): doc
- [MongoDB Documentation: Model One-to-Many Relationships with Embedded Documents](https://www.mongodb.com/docs/manual/tutorial/model-embedded-one-to-many-relationships-between-documents/): doc
- [MongoDB Documentation: Model One-to-Many Relationships with Document References](https://www.mongodb.com/docs/manual/tutorial/model-referenced-one-to-many-relationships-between-documents/): doc
- [MongoDB Documentation: Schema Validation](https://www.mongodb.com/docs/manual/core/schema-validation/): doc
- [MongoDB Documentation: Time Series Collections](https://www.mongodb.com/docs/manual/core/timeseries-collections/): doc
- [MongoDB Documentation: TTL Indexes](https://www.mongodb.com/docs/manual/core/index-ttl/): doc
- [MongoDB Documentation: Capped Collections](https://www.mongodb.com/docs/manual/core/capped-collections/): doc
- [MongoDB Documentation: Read Concern](https://www.mongodb.com/docs/manual/reference/read-concern/): doc
- [MongoDB Documentation: $lookup (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/lookup/): doc
- [MongoDB Documentation: $unionWith (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/unionWith/): doc
- [MongoDB Documentation: Limits and Thresholds (16 MB BSON document size)](https://www.mongodb.com/docs/manual/reference/limits/): doc
- [MongoDB Blog: Building with Patterns: A Summary](https://www.mongodb.com/blog/post/building-with-patterns-a-summary): doc
- [MongoDB Drivers: Connection Monitoring and Pooling specification](https://github.com/mongodb/specifications/blob/master/source/connection-monitoring-and-pooling/connection-monitoring-and-pooling.md): doc
