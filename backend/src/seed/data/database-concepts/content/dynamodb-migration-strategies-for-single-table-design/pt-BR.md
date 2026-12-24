---
version: 1.1
updatedAt: 2026-12-24
title: "Estratégias de Migração para um Single-Table Design Vivo"
summary: Como mudar uma tabela do DynamoDB em produção sem parar, e o erro que apaga mudanças dos usuários.
---
## Objective

A aplicação mudou, e precisa de uma busca nova. No DynamoDB, isso pode significar passar por todos os itens. No meu teste, uma migração feita do jeito errado apagou 18 das 410 mudanças que os usuários fizeram enquanto isso. Esta lição mostra quando uma migração é necessária, e como fazê-la sem parar.

## Use Cases

- Acrescentar uma busca nova a uma tabela em produção.
- Acrescentar um tipo novo de item.
- Mudar o formato de dados que já existem.

## Deep Dive

Rodei tudo no *DynamoDB Local*, com 5.000 itens.

### Eu preciso migrar?

```mermaid
flowchart TD
    A{"A busca nova usa<br/>uma chave que já existe?"} -->|sim| B["Só código"]
    A -->|não| C{"O campo já existe<br/>nos itens?"}
    C -->|sim| D["Crie o índice"]
    C -->|não| E["Crie o índice, grave nos novos,<br/>e preencha os antigos"]
```

Só o último pede para mexer nos itens antigos. Um campo novo e opcional não precisa: trate a falta dele ao ler (`post.likes ?? 0`).

### Criar um índice

Ele pode ser criado com a tabela funcionando. Se os itens já têm o campo, o DynamoDB preenche sozinho: criei um por `email`, e os itens antigos apareceram. Um por vez: pedir dois deu erro.

Enquanto ele não fica `ACTIVE`, não use.

### Preencher os itens antigos

Nesta ordem:

1. A aplicação começa a gravar os campos novos nos itens novos.
2. O script preenche os antigos.
3. A aplicação começa a ler pelo índice novo.

Se você inverte o 1 e o 2, os itens criados entre os dois ficam de fora.

```javascript
import { paginateScan } from "@aws-sdk/lib-dynamodb"

for await (const page of paginateScan({ client: db }, {
  TableName: "app",
  FilterExpression: "#type = :post AND attribute_not_exists(GSI1PK)",
  ExpressionAttributeNames: { "#type": "Type" },
  ExpressionAttributeValues: { ":post": "Post" }
})) {
  for (const post of page.Items) {
    await db.send(new UpdateCommand({
      TableName: "app",
      Key: { PK: post.PK, SK: post.SK },
      UpdateExpression: "SET GSI1PK = :pk, GSI1SK = :sk",
      ConditionExpression: "attribute_exists(PK)",
      ExpressionAttributeValues: { ":pk": `AUTHOR#${post.author}`, ":sk": post.createdAt }
    }))
  }
}
```

O `attribute_not_exists(GSI1PK)` deixa parar e recomeçar. O `attribute_exists(PK)` impede recriar um item que foi apagado nesse tempo.

### O erro que apaga dados

Com a aplicação mudando itens ao mesmo tempo, comparei dois jeitos de gravar:

| O script usa | Mudanças feitas | Mudanças guardadas |
|---|---|---|
| `Put` do item inteiro | 410 | **392** |
| `Update` só dos campos novos | 408 | 408 |

Com `Put`, o script lê, alguém muda, e o script grava a cópia antiga por cima. Use sempre `Update`.

### Ir mais rápido, sem atrapalhar

Divida a leitura com `Segment` e `TotalSegments`: 8 partes levaram 1,7 segundo, contra 2,8 de uma. Na nuvem, limite a velocidade do script, e olhe os alarmes da tabela.

Também há um custo: o script lê a tabela inteira, e paga por cada escrita, e de novo no índice. Calcule antes.

### Mudar a chave da tabela

Não é possível no lugar. Crie outra tabela, e:

1. Ligue o stream da antiga, com uma Lambda que copia cada mudança para a nova.
2. Copie os dados existentes, sem sobrescrever o que a Lambda já gravou.
3. Compare as contagens, e amostras.
4. Passe as leituras, e depois as escritas.

### Antes de começar

Ligue o *Point-in-time recovery*: ele devolve a tabela a qualquer segundo dos últimos 35 dias, em uma tabela nova.

## Trade-offs

- **O SQL faz isso em uma linha.** Se você migra todo mês, o desenho ou a escolha do banco precisa ser revisto.
- **Teste com uma cópia.** Um erro no script passa por milhões de itens em minutos.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 15, "Strategies for Migrations", p. 254-268](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Managing Global Secondary Indexes in DynamoDB (online index creation, backfilling phases)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.OnlineOps.html) - doc
- [AWS Documentation, Detecting and Correcting Index Key Violations in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.OnlineOps.ViolationDetection.html) - doc
- [AWS Documentation, Importing Amazon S3 Data into a New DynamoDB Table](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataImport.HowItWorks.html) - doc
- [AWS Documentation, Working with Scans (Parallel Scan, TotalSegments/Segment)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Scan.html#Scan.ParallelScan) - doc
- [AWS Documentation, Capturing Table Activity with DynamoDB Streams](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.html) - doc
