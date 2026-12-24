---
version: 1.1
updatedAt: 2026-12-24
title: "O Que Mudou no DynamoDB Desde 2020"
summary: O que mudou no DynamoDB até 2026, e quais conselhos antigos você pode deixar de seguir.
---
## Objective

Muitos textos e livros sobre DynamoDB são de 2020, e alguns conselhos não valem mais. Esta lição reúne o que mudou até dezembro de 2026, e o que cada novidade permite deixar de fazer.

## Use Cases

- Ler um artigo antigo sobre DynamoDB sem seguir um conselho morto.
- Revisar uma tabela criada há anos.
- Saber se você ainda precisa de outro serviço ao lado.

## Deep Dive

Esta lição vem da documentação da AWS. Testei a primeira novidade no *DynamoDB Local*; as outras só existem na nuvem.

### Chaves com vários campos no índice (novembro de 2025)

Antes, para buscar por região **e** estado, você criava um campo com os dois colados: `EU#OPEN`. Agora um índice aceita até quatro campos na partition key, e quatro na sort key.

No meu teste, duas regras apareceram como erros:

- Todos os campos da partition key são obrigatórios na busca.
- Os da sort key vão da esquerda para a direita: não dá para pular um.

A chave da **tabela** continua com um campo em cada. Veja `dynamodb-filtering-strategies-sparse-indexes-composite-sort-keys`.

### Busca por significado (agosto de 2026)

Uma tabela pode ter um índice de vetores, para textos ou imagens parecidos. Antes, era preciso copiar os dados para outro serviço.

```javascript
const result = await db.send(new SearchVectorsCommand({
  TableName: "products",
  IndexName: "byMeaning",
  SearchVector: vector,
  TopK: 5,
  SearchConditionExpression: "category = :c",
  ExpressionAttributeValues: { ":c": "shoes" }
}))
```

- Precisa do modo *on-demand*.
- O índice é atualizado com um pequeno atraso.
- Até 4.096 dimensões, 5 índices por tabela e 100 resultados por busca.
- A configuração do índice não pode ser mudada: crie outro.

### Os mesmos dados em várias regiões, sem atraso (junho de 2025)

As tabelas globais copiam os dados entre regiões. Antes, sempre com um atraso de cerca de um segundo. Agora há a opção de consistência forte (MRSC): uma escrita só é confirmada quando outra região a tem.

| | Comum | Forte (MRSC) |
|---|---|---|
| Ler em outra região | pode vir atrasado | o mais recente |
| Regiões | as que você quiser | **exatamente três**, próximas entre si |
| Transações e TTL | sim | **não** |
| Escrever | rápido | mais lento: vai até outra região |

Desde dezembro de 2026, uma tabela que já tem dados pode ser convertida. Antes, precisava estar vazia.

### Mais barato

- O *on-demand* caiu pela metade em novembro de 2024, e hoje é o modo recomendado. O conselho "use provisioned, porque on-demand é sete vezes mais caro" é antigo.
- A classe *Standard-IA* (2021) cobra menos pelo armazenamento e mais pelo acesso. Serve para tabelas em que o armazenamento é a maior parte da conta.

### Menos código seu

| Antes | Agora |
|---|---|
| Streams e uma Lambda para copiar para o Redshift ou o OpenSearch | integração pronta, *zero-ETL* |
| Um papel em cada conta para compartilhar uma tabela | uma política na própria tabela (2024) |
| No máximo 25 itens em uma transação | 100 (2022) |
| Ler de novo para saber por que uma condição falhou | `ReturnValuesOnConditionCheckFailure` devolve o item |

### O que não mudou

O limite de 400 KB por item, 1 MB por página, 1.000 escritas por segundo em uma partição, e a regra principal: conhecer as buscas antes de criar a tabela.

## Trade-offs

- **Novo não quer dizer necessário.** Uma tabela antiga com campos colados funciona, e não há motivo para refazê-la.
- **Confira a sua região** e a versão do seu SDK antes de contar com uma novidade.

## Documentation Links

- [AWS Documentation, DynamoDB table classes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.TableClasses.html) - doc
- [AWS What's New, Amazon DynamoDB Standard-Infrequent Access table class (Dec 2021)](https://aws.amazon.com/about-aws/whats-new/2021/12/amazon-dynamodb-standard-infrequent-access-table-class/) - doc
- [AWS Documentation, Using resource-based policies for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/access-control-resource-based.html) - doc
- [AWS What's New, Amazon DynamoDB now supports resource-based policies (Mar 2024)](https://aws.amazon.com/about-aws/whats-new/2024/03/amazon-dynamodb-resource-based-policies/) - doc
- [AWS What's New, General availability of Amazon DynamoDB zero-ETL integration with Amazon Redshift (Oct 2024)](https://aws.amazon.com/about-aws/whats-new/2024/10/amazon-dynamodb-zero-etl-integration-redshift/) - doc
- [AWS What's New, Amazon DynamoDB zero-ETL integration with Amazon OpenSearch Service (Nov 2023)](https://aws.amazon.com/about-aws/whats-new/2023/11/amazon-dynamodb-zero-etl-integration-amazon-opensearch-service) - doc
- [AWS Documentation, Global tables: multi-active, multi-Region replication](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html) - doc
- [AWS What's New, Amazon DynamoDB global tables with multi-Region strong consistency generally available (Jun 2025)](https://aws.amazon.com/about-aws/whats-new/2025/06/amazon-dynamo-db-global-tables-multi-region-strong-consistency-generally-available/) - doc
