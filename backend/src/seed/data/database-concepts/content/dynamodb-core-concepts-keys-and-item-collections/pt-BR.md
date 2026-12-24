---
version: 1.1
updatedAt: 2026-12-24
title: "Conceitos Centrais do DynamoDB: Chaves Primárias, Partições, e Item Collections"
summary: Partition key, sort key e os dois tipos de índice, com os limites de uma única chave.
---
## Objective

Tudo no DynamoDB depende de dois campos: a partition key, que diz **onde** o item está, e a sort key, que diz **em que ordem**. Esta lição explica os dois, os dois tipos de índice, e os limites que aparecem quando uma chave recebe demais.

## Use Cases

- Escolher a chave de uma tabela nova.
- Saber qual índice usar.
- Entender um erro de limite (`Throttling`) com a tabela meio vazia.

## Deep Dive

Rodei os exemplos no *DynamoDB Local*.

### Os nomes

| Nome | Em SQL seria |
|---|---|
| Tabela | tabela |
| Item | linha, mas cada um pode ter campos diferentes |
| Atributo | coluna |
| Chave primária | chave primária: identifica um item |
| Item collection | os itens com a mesma partition key |

### Os dois tipos de chave

| | Simples | Composta |
|---|---|---|
| Campos | `PK` | `PK` e `SK` |
| Buscas | um item por vez | um item, ou vários da mesma `PK`, em ordem |
| Boa para | sessão, cache | quase todo o resto |

O par `PK` e `SK` não pode se repetir: gravar de novo com o mesmo par **substitui** o item, sem aviso.

### Onde o item fica

O DynamoDB calcula um número (*hash*) a partir da partition key, e ele decide o lugar físico. Nomes parecidos vão para lugares diferentes. O desenho abaixo ilustra a ideia, e não é o cálculo real:

```viz
type: formula
capacity = 4
slot = (capacity - 1) & spread(hash(item))
---
ACTOR#Tom Hanks
ACTOR#Natalie Portman
ACTOR#Julia Roberts
ACTOR#Meryl Streep
ACTOR#Tim Allen
ACTOR#Keanu Reeves
```

Por isso a busca precisa da `PK` exata: "todos os atores cujo nome começa com Tom" não é possível por ela. Na `SK`, é.

### Limites de uma partição

| | Por segundo |
|---|---|
| Escritas de até 1 KB | 1.000 |
| Leituras de até 4 KB, fortes | 3.000 |

A tabela cresce sem limite, mas uma chave não. Se todas as escritas vão para `PK = "TODAY"`, elas param em 1.000, não importa quanto você pague. É a *hot partition*. Escolha uma `PK` com muitos valores e tráfego bem distribuído: usuário, pedido, aparelho.

### Os dois índices

| | Global (GSI) | Local (LSI) |
|---|---|---|
| Chaves | quaisquer | mesma `PK`, outra `SK` |
| Quando criar | a qualquer momento | **só junto com a tabela** |
| Leitura forte | erro | aceita |
| Limite | | 10 GB por partition key |
| Por tabela | 20 | 5 |

Use o global. O local não pode ser removido depois, e o limite de 10 GB para as escritas de um cliente grande.

O índice só tem os itens que contêm as chaves dele, e aceita valores repetidos. Se ele não acompanha as escritas, é a **tabela** que começa a recusar: tenha com o índice o mesmo cuidado com chave quente.

### Projeção

Um índice copia os campos que você escolhe: `KEYS_ONLY`, `INCLUDE` ou `ALL`. Menos cópia, menos custo. Mas, se você precisa de outro campo, é mais uma leitura na tabela.

## Trade-offs

- **A chave da tabela não muda.** Para trocá-la, é uma tabela nova e uma cópia dos dados.
- **Tamanho do item:** o limite é 400 KB, com os nomes dos campos. Guarde arquivos no S3, e o endereço aqui.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 2, "Core Concepts in DynamoDB", p. 40-50](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, DynamoDB Core Components (tables, items, attributes, primary keys, secondary indexes)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html) - doc
- [AWS Documentation, Partitions and Data Distribution](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.Partitions.html) - doc
- [AWS Documentation, Improving Data Access with Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/SecondaryIndexes.html) - doc
- [AWS Documentation, Service, Account, and Table Quotas in DynamoDB (400KB item limit, 10GB item collection limit)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotasHowItWorks.html) - doc
- [AWS Documentation, Designing Partition Keys to Distribute Your Workload Evenly](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) - doc
- [AWS Documentation, Query API Reference (KeyConditionExpression)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Query.html) - doc
