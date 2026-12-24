---
version: 1.1
updatedAt: 2026-12-24
title: "Escritas no MongoDB: Inserts, Operadores de Update, Upserts, e Deletes"
summary: Inserir, mudar e apagar no MongoDB, e os três detalhes que perdem dados.
---
## Objective

Inserir, mudar e apagar no MongoDB é simples, mas três detalhes perdem dados: o `replaceOne` apaga os campos que você não enviou, uma inserção em lote para no meio, e um `undefined` em um filtro apaga o que não devia. Esta lição mostra cada um acontecendo.

## Use Cases

- Mudar só um campo de um documento.
- Inserir muitos documentos, alguns repetidos.
- Aumentar um contador sem perder contagens.

## Deep Dive

Rodei tudo com MongoDB 8.3, no `mongosh`.

### Mudar um campo, ou trocar tudo

O documento era `{ _id: 1, name: "ana", email: "e", age: 3 }`:

| Comando | Como ficou |
|---|---|
| `replaceOne({ _id: 1 }, { age: 4 })` | `{ _id: 1, age: 4 }`: **o nome e o e-mail sumiram** |
| `updateOne({ _id: 1 }, { $set: { age: 4 } })` | só `age` mudou |

Use `updateOne` com `$set`. O `save` do Spring Data MongoDB faz o primeiro: ler, mudar na memória e salvar tudo também apaga o que outra pessoa mudou nesse meio-tempo.

### Operadores

```javascript
db.customers.updateOne({ _id: 1 }, { $set: { name: "Bia" } })
db.pages.updateOne({ url: "/home" }, { $inc: { views: 1 } }, { upsert: true })
db.users.updateOne({ _id: 1 }, { $push: { logins: { $each: [new Date()], $slice: -5 } } })
```

O `$inc` soma no banco, então dois pedidos simultâneos contam dois. O `$push` com `$slice: -5` guarda só os cinco últimos. O `upsert` cria o documento se ele não existe; coloque um índice único no campo, porque sem ele dois pedidos simultâneos podem criar dois.

O `updateOne` muda **um**, mesmo que o filtro ache três. Para todos, `updateMany`.

### Não achar não é erro

Um `update` para alguém que não existe não dá erro. Olhe a resposta:

```javascript
const r = db.customers.updateOne({ _id: 99 }, { $set: { name: "Leo" } })
r.matchedCount   // 0: ninguém com esse _id
```

Isso também serve para proteger uma regra, sem transação: retire só se houver saldo.

```javascript
db.accounts.updateOne({ _id: "a", balance: { $gte: 100 } }, { $inc: { balance: -100 } })
```

### Inserir muitos

Inseri três, e o segundo era repetido:

| | Gravados |
|---|---|
| Padrão | **1**: para no primeiro erro |
| `{ ordered: false }` | 2: continua com os outros |

Nos dois há um erro para tratar. O que foi gravado antes não é desfeito.

### O filtro com `undefined`

`deleteMany({ name: undefined })` tratou `undefined` como `null` e **apagou todos os documentos sem o campo `name`**. Se o valor vem de um pedido, verifique antes. E antes de um `deleteMany`, execute um `countDocuments` com o mesmo filtro.

### Ler e mudar junto

```javascript
db.counters.findOneAndUpdate({ _id: "invoice" }, { $inc: { n: 1 } }, { returnDocument: "after", upsert: true })
```

Sem o `returnDocument: "after"`, a resposta é o documento **antes** da mudança.

## Trade-offs

- **O `drop()` é bem mais rápido que o `deleteMany({})`,** mas também apaga os índices e a validação.
- **Para dados que vencem,** um índice TTL apaga sozinho.
- **Cada comando é atômico em um documento.** Para dois documentos, veja `mongodb-multi-document-transactions`.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020), Chapter 3, "Creating, Updating, and Deleting Documents", p. 29-51](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) - doc
- [MongoDB Documentation, Insert Documents](https://www.mongodb.com/docs/manual/tutorial/insert-documents/) - doc
- [MongoDB Documentation, Update Documents](https://www.mongodb.com/docs/manual/tutorial/update-documents/) - doc
- [MongoDB Documentation, db.collection.findOneAndUpdate() (returnDocument vs. returnNewDocument)](https://www.mongodb.com/docs/manual/reference/method/db.collection.findOneAndUpdate/) - doc
- [MongoDB Documentation, $setOnInsert](https://www.mongodb.com/docs/manual/reference/operator/update/setOnInsert/) - doc
- [mongosh Documentation, Compatibility Changes with Legacy mongo Shell (deprecated insert/update/remove/save)](https://www.mongodb.com/docs/mongodb-shell/reference/compatibility/) - doc
- [MongoDB Documentation, Operational Limits (16 MB BSON document, 100,000 writes per batch)](https://www.mongodb.com/docs/manual/reference/limits/) - doc
