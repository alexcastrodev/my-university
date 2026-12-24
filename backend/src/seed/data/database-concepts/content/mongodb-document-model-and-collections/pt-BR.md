---
version: 1.1
updatedAt: 2026-12-24
title: "O Modelo de Documento: Documentos, Collections, e ObjectIds"
summary: Documentos, coleções e tipos no MongoDB, os erros que ele aceita em silêncio e como exigir um formato.
---
## Objective

O MongoDB guarda documentos, parecidos com JSON, sem exigir que você declare os campos. É cômodo, e também aceita um campo com erro de digitação em silêncio. Esta lição mostra o modelo, os tipos, e como exigir um formato quando você precisa.

## Use Cases

- Decidir se o MongoDB serve para uma aplicação.
- Guardar dinheiro e datas no tipo certo.
- Impedir documentos com campos faltando.

## Deep Dive

Rodei tudo com MongoDB 8.3.

### Um documento

```javascript
db.orders.insertOne({
  customer: { id: 7, name: "Ana" },
  items: [
    { product: "keyboard", quantity: 1, price: NumberDecimal("49.90") },
    { product: "mouse", quantity: 2, price: NumberDecimal("19.90") }
  ],
  createdAt: new Date()
})
```

Um pedido e os itens dele ficam juntos, e uma leitura traz tudo. Em um banco relacional seriam duas ou três tabelas.

| Relacional | MongoDB |
|---|---|
| Tabela | Coleção |
| Linha | Documento |
| Coluna | Campo, que pode faltar ou ser uma lista |
| `join` | Dados dentro do documento, ou `$lookup` |

A coleção é criada na primeira inserção.

### Os erros que ninguém avisa

| O que fiz | O que aconteceu |
|---|---|
| Escrevi `emial` no lugar de `email` | aceito |
| Procurei em `db.usres`, que não existe | uma lista vazia, sem erro |
| Guardei `5` em um documento e `"5"` em outro | cada busca acha só um deles |

### Exija um formato

```javascript
db.createCollection("customers", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["email"],
      properties: { email: { bsonType: "string" } }
    }
  }
})
```

Agora a inserção com `emial` dá `Document failed validation`. Comece pelos campos que quebrariam a aplicação, e deixe o resto livre.

### Tipos que importam

`0.1 + 0.2` com um número comum deu `0.30000000000000004`. Para dinheiro, use `NumberDecimal("0.1")` (o resultado foi exatamente `0.3`), ou centavos inteiros.

Guarde datas como `Date`, e não como texto: só assim as comparações de tempo e a expiração automática funcionam.

### O `_id`

Todo documento tem um, e ele não se repete. Se você não envia, é criado um `ObjectId`, que carrega dentro a hora da criação:

```javascript
db.orders.findOne()._id.getTimestamp()
```

Pode ser outro valor, como um e-mail ou um UUID. Ele não é segredo: não use como proteção de um link.

### O limite

Um documento vai até **16 MB**. Parece muito, mas uma lista que cresce para sempre chega lá, e fica lenta bem antes (veja `mongodb-schema-design-patterns`).

### Quando escolher

| O MongoDB vai bem | Um banco relacional vai melhor |
|---|---|
| Dados lidos juntos, como um catálogo ou um formulário | muitas relações cruzadas em todas as direções |
| Campos que variam de item para item | regras entre tabelas, garantidas pelo banco |

O PostgreSQL com `jsonb` serve para muitos casos no meio.

## Trade-offs

- **"Sem esquema" não é verdade.** O esquema existe no seu código, e os documentos antigos continuam no formato antigo.
- **Os nomes dos campos se repetem em cada documento.** A compressão resolve quase tudo: não encurte os nomes para economizar espaço.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020), Chapter 1-2, "Introduction" and "Getting Started", p. 24-49](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) - doc
- [MongoDB Documentation, Documents](https://www.mongodb.com/docs/manual/core/document/) - doc
- [MongoDB Documentation, ObjectId](https://www.mongodb.com/docs/manual/reference/method/ObjectId/) - doc
- [MongoDB Documentation, Databases and Collections](https://www.mongodb.com/docs/manual/core/databases-and-collections/) - doc
- [MongoDB Documentation, BSON Types](https://www.mongodb.com/docs/manual/reference/bson-types/) - doc
- [MongoDB Documentation, Limits and Thresholds (namespace and database name limits)](https://www.mongodb.com/docs/manual/reference/limits/) - doc
- [MongoDB Documentation, Schema Validation](https://www.mongodb.com/docs/manual/core/schema-validation/) - doc
- [mongosh Documentation, Compatibility Changes with the Legacy mongo Shell](https://www.mongodb.com/docs/mongodb-shell/reference/compatibility/) - doc
