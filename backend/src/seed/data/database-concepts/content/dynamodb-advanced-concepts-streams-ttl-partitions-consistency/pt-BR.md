---
version: 1.1
updatedAt: 2026-12-24
title: "Conceitos Avançados do DynamoDB: Streams, TTL, Partições, e Consistência"
summary: Avisos de cada mudança, dados que vencem, leitura forte e partições ocupadas no DynamoDB.
---
## Objective

Quatro recursos que aparecem em quase todo projeto real: receber um aviso de cada mudança, apagar dados velhos sozinho, escolher a força da leitura, e entender uma partição ocupada. O que mais engana é o segundo: um item vencido pode continuar aparecendo nas buscas **por dias**.

## Use Cases

- Mandar um e-mail quando um pedido é criado.
- Expirar sessões e códigos.
- Decidir entre leitura forte e eventual.

## Deep Dive

Rodei os exemplos no *DynamoDB Local*. O que só existe na nuvem vem da documentação da AWS.

### Streams: um aviso de cada mudança

```mermaid
flowchart LR
    A["Aplicação"] -->|"escreve"| T["Tabela"]
    T -->|"cada mudança, em ordem"| S["Stream<br/>24 horas"]
    S --> L["Lambda"]
    L --> E["Manda e-mail, atualiza<br/>a busca, limpa o cache"]
```

Criei um item, mudei, repeti a mesma mudança, e apaguei:

| Fiz | Evento |
|---|---|
| Criar | `INSERT` |
| Mudar de 1 para 2 | `MODIFY`, com o valor antigo e o novo |
| Gravar 2 de novo | **nenhum** |
| Apagar | `REMOVE` |

As mudanças do mesmo item chegam em ordem. Dois cuidados:

- A Lambda **pode receber o mesmo aviso duas vezes**. Ela precisa poder repetir sem estrago: antes de mandar o e-mail, registre que ele foi mandado.
- Se um aviso sempre falha, ele bloqueia os seguintes. Configure um limite de tentativas, e uma fila para os que falharam.

É o jeito certo de fazer duas coisas: se a aplicação grava e *depois* manda o e-mail, ela pode cair entre as duas.

### TTL: apagar sozinho

Escolha um campo, e coloque nele a data de vencimento, em **segundos**:

```javascript
const session = {
  PK: "SESSION#abc", SK: "SESSION",
  ttl: Math.floor(Date.now() / 1000) + 3600
}
```

É de graça. Mas a documentação diz "em alguns dias", e não na hora. Enquanto isso, o item aparece. **Confira ao ler**:

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :pk",
  FilterExpression: "#ttl > :now",
  ExpressionAttributeNames: { "#ttl": "ttl" },
  ExpressionAttributeValues: { ":pk": "SESSION#abc", ":now": Math.floor(Date.now() / 1000) }
}))
```

Dois erros silenciosos: `Date.now()` sem dividir por 1000 dá uma data milhares de anos à frente, e o item **nunca vence**; e uma data gravada como texto é ignorada.

### Leitura forte ou eventual

O DynamoDB guarda três cópias. A leitura comum pode ir a uma que ainda está atrasada.

| | Eventual (a padrão) | Forte (`ConsistentRead: true`) |
|---|---|---|
| Vê a última escrita | quase sempre | sempre |
| Preço (item de até 4 KB) | 0,5 | 1 |
| Em um índice global | a única | erro |

Use a forte quando você decide algo com o valor. Mas, para impedir um erro de concorrência, ela não basta: use `ConditionExpression`.

### Partição ocupada

Cada chave tem um teto de 1.000 escritas e 3.000 leituras por segundo. O DynamoDB separa sozinho os itens muito usados, mas um único item não passa disso.

Para contar visualizações de um vídeo viral, divida o contador: escreva em `VIDEO#1#0` a `VIDEO#1#9`, ao acaso, e some os dez ao ler.

## Trade-offs

- **O stream guarda 24 horas.** Se a Lambda fica parada mais tempo, os avisos se perdem.
- **Uma exclusão por TTL também vai para o stream,** marcada como feita pelo serviço: serve para arquivar no S3.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 3, "Advanced Concepts", p. 45-61](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Change Data Capture for DynamoDB Streams](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.html) - doc
- [AWS Documentation, DynamoDB Streams and AWS Lambda Triggers](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.Lambda.html) - doc
- [AWS Documentation, Using Time to Live (TTL) in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html) - doc
- [AWS Documentation, Partitions and Data Distribution](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.Partitions.html) - doc
- [AWS Documentation, DynamoDB Read Consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html) - doc
- [AWS Documentation, Global Tables: Consistency Modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/V2globaltables_HowItWorks.html#V2globaltables_HowItWorks.consistency-modes) - doc
