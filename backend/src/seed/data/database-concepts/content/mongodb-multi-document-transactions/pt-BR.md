---
version: 1.1
updatedAt: 2026-12-24
title: "Transações no MongoDB: ACID Entre Documentos, Coleções e Shards"
summary: Transações no MongoDB: quando você não precisa, como usar e a regra que elas não protegem.
---
## Objective

Uma mudança em um documento é sempre completa. Para dois documentos, você precisa de uma transação, e o MongoDB tem. Mas, no meu teste, duas transações ao mesmo tempo deixaram um hospital **sem nenhum médico de plantão**, sem nenhum erro. Esta lição mostra como usar, e o que elas não protegem.

## Use Cases

- Transferir um valor entre duas contas.
- Gravar um pedido e baixar o estoque juntos.
- Tratar um erro `WriteConflict`.

## Deep Dive

Rodei tudo com MongoDB 8.3.

### Primeiro, veja se precisa

Isto já é atômico, sem transação:

```javascript
db.orders.insertOne({ customer: 7, items: [{ p: 1 }, { p: 2 }], total: 50 })
db.stock.updateOne({ _id: 1, quantity: { $gte: 2 } }, { $inc: { quantity: -2 } })
```

Se os dados que mudam juntos ficam no mesmo documento, você não precisa de transação. É o principal motivo para modelar assim.

### Uma transação

```javascript
const session = db.getMongo().startSession()
const accounts = session.getDatabase("bank").accounts

session.withTransaction(() => {
  const r = accounts.updateOne({ _id: "a", balance: { $gte: 10 } }, { $inc: { balance: -10 } })
  if (r.modifiedCount === 0) throw new Error("no balance")
  accounts.updateOne({ _id: "b" }, { $inc: { balance: 10 } })
})
```

Se algo lança um erro, nada é gravado. Antes do commit, quem lê de fora vê o valor antigo: no meu teste, 100, e só depois 90.

Ela precisa de um *replica set*, mesmo de um nó só. Sem isso, o erro é `This MongoDB deployment does not support retryable writes`. No Atlas já há um. Na sua máquina, inicie com `--replSet` e execute `rs.initiate()`.

### O conflito

```mermaid
sequenceDiagram
    participant A as Transação 1
    participant M as MongoDB
    participant B as Transação 2
    A->>M: muda a conta a
    B->>M: muda a conta a
    M-->>B: WriteConflict, na hora
    A->>M: commit
    B->>M: começa de novo
```

A segunda não espera: recebe o erro `WriteConflict`, com a etiqueta `TransientTransactionError`, que quer dizer "tente tudo de novo". O `withTransaction` faz isso sozinho. Por isso a função pode executar **mais de uma vez**: não envie e-mails nem chame outros sistemas nela.

### O que ela não protege

Regra: sempre deve haver um médico de plantão. Há dois. Cada um, na sua transação, conta dois e sai:

| | Resultado |
|---|---|
| Transação 1 | commit aceito |
| Transação 2 | commit aceito |
| Médicos de plantão | **0** |

Cada um mudou um documento **diferente**, então não houve conflito. Para proteger, faça os dois escreverem no mesmo lugar, como um contador no documento do plantão:

```javascript
shifts.updateOne({ _id: "night", onDuty: { $gt: 1 } }, { $inc: { onDuty: -1 } })
```

### Limites

- **60 segundos** no máximo, por padrão. Acima disso, ela é cancelada.
- Curta, e com poucos documentos: enquanto está aberta, o servidor guarda as versões antigas.
- Passe a sessão para **cada** operação. A que vai sem a sessão fica fora da transação, sem aviso.

## Trade-offs

- **Se quase tudo precisa de transação,** o modelo ou a escolha do banco merece uma revisão.
- **Entre serviços, ela não serve.** Para isso, veja o padrão saga.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 8, "Transactions", p. 199-206](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Transactions](https://www.mongodb.com/docs/manual/core/transactions/): doc
- [MongoDB Documentation: Production Considerations (Transactions)](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/): doc
- [MongoDB Documentation: Production Considerations (Sharded Clusters)](https://www.mongodb.com/docs/manual/core/transactions-sharded-clusters/): doc
- [MongoDB Documentation: Limits and Thresholds (16 MB BSON document size)](https://www.mongodb.com/docs/manual/reference/limits/): doc
- [MongoDB Documentation: Driver Compatibility Reference](https://www.mongodb.com/docs/drivers/): doc
- [MongoDB Documentation: Read Concern](https://www.mongodb.com/docs/manual/reference/read-concern/): doc
- [MongoDB Documentation: Write Concern](https://www.mongodb.com/docs/manual/reference/write-concern/): doc
