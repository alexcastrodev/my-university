---
version: 1.1
updatedAt: 2026-12-24
title: "O Que É o DynamoDB, e Quando Usá-lo"
summary: O que o DynamoDB faz bem, quanto custa cada busca e quando o PostgreSQL é uma escolha melhor.
---
## Objective

O DynamoDB é o banco NoSQL da AWS. Você não cuida de servidor: cria uma tabela e paga pelo que lê e grava. Em troca, ele só busca rápido pela chave. Esta lição mostra o que ele faz bem, quanto custa uma busca e quando escolher outro.

## Use Cases

- Escolher o banco de uma aplicação nova na AWS.
- Entender por que a sua tabela está cara.
- Decidir entre DynamoDB e PostgreSQL.

## Deep Dive

Rodei os exemplos com o *DynamoDB Local*, a versão gratuita para a sua máquina. Ele devolve quantas unidades cada operação consome.

### A chave

Cada item tem uma **partition key** (`PK`), que decide onde ele fica, e pode ter uma **sort key** (`SK`), que ordena os itens da mesma partição.

| PK | SK | Outros campos |
|---|---|---|
| `USER#1` | `PROFILE` | nome |
| `USER#1` | `ORDER#2026-12-24` | total, status |

```javascript
import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb"

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}))

const lastOrders = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user AND begins_with(SK, :order)",
  ExpressionAttributeValues: { ":user": "USER#1", ":order": "ORDER#" },
  ScanIndexForward: false,
  Limit: 10
}))
```

É a única busca que é sempre rápida: diga a partição, e pegue um pedaço dela em ordem.

### Quanto custa cada busca

Você paga por unidade de leitura: 4 KB com consistência forte, ou 8 KB sem ela. A tabela tinha 5.050 itens, 50 usuários com 100 pedidos de quase 1 KB:

| Busca | Achou | Unidades |
|---|---|---|
| Um item, pela chave | 1 | 0,5 |
| Os 10 últimos pedidos de um usuário | 10 | 1,5 |
| Tudo de um usuário | 101 | 12 |
| Os pedidos abertos, lendo a tabela (`Scan`) | 100 | **586,5** |
| O mesmo, com um índice | 100 | 12 |

O `Scan` lê, e cobra, a tabela inteira. Com 100 vezes mais dados, vai custar 100 vezes mais. As outras continuam com o mesmo preço.

### O que você não tem

- Junções (`JOIN`), somas ou médias.
- Busca por um campo que não está na chave ou em um índice: tentei sem a `PK`, e deu erro.
- Validação dos campos: só as chaves têm tipo.

### Quando escolher

| Escolha DynamoDB | Escolha PostgreSQL |
|---|---|
| Você conhece as buscas, e são poucas | As buscas ainda estão mudando |
| Acesso por usuário, por sessão, por aparelho | Relatórios, somas, filtros por qualquer campo |
| Tráfego que varia muito, ou funções Lambda | Um time que já sabe SQL |
| Você não quer cuidar de um banco | Você precisa rodar fora da AWS |

Na dúvida, PostgreSQL. Ele aceita buscas novas sem refazer os dados, e atende a maioria das aplicações.

### Como pagar

*On-demand* cobra por pedido, e é o recomendado para começar. *Provisioned* reserva uma capacidade por segundo: é mais barato com tráfego constante, e recusa pedidos quando você passa dela.

## Trade-offs

- **Só existe na AWS.** A API não existe em outro provedor. Sair significa reescrever o acesso aos dados.
- **Proteção contra uma conta alta:** defina um limite máximo na tabela, e um alarme de custo.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 1, "What is DynamoDB?", p. 11-33](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, What Is Amazon DynamoDB?](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html) - doc
- [AWS Documentation, DynamoDB Throughput Capacity: On-Demand vs. Provisioned Mode](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ProvisionedThroughput.html) - doc
- [AWS What's New, Amazon DynamoDB Reduces Prices for On-Demand Throughput and Global Tables (Nov 2024)](https://aws.amazon.com/about-aws/whats-new/2024/11/amazon-dynamo-db-reduces-prices-on-demand-throughput-global-tables/) - doc
- [AWS Documentation, Amazon Keyspaces (for Apache Cassandra)](https://docs.aws.amazon.com/keyspaces/latest/devguide/what-is-keyspaces.html) - doc
- [AWS Documentation, Best Practices for Designing and Architecting with DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html) - doc
