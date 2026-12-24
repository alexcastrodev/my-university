---
version: 1.2
updatedAt: 2026-12-24
title: "Consultas no MongoDB: Condicionais, Projeções e Cursores"
summary: Filtros no MongoDB: listas, null, paginação e o login enganado com $ne.
---
## Objective

Uma busca no MongoDB é um objeto, e isso cria surpresas próprias: um filtro em uma lista pode combinar com dois itens diferentes, `null` acha quem não tem o campo, e um login pode ser enganado com `{ "$ne": null }`. Esta lição mostra cada uma com respostas reais.

## Use Cases

- Escrever filtros com listas e campos dentro de campos.
- Paginar sem ficar lento.
- Proteger um login ou uma busca contra injeção.

## Deep Dive

Rodei tudo com MongoDB 8.3.

### O básico

```javascript
db.orders.find(
  { status: "paid", total: { $gte: 100 } },   // filtro
  { _id: 0, status: 1, total: 1 }             // só estes campos
).sort({ total: -1 }).limit(20)
```

Vários campos são unidos com "e". Para "ou" no mesmo campo, use `$in: ["paid", "sent"]`; para campos diferentes, `$or`.

### Campos dentro de campos

O documento tem `addr: { city: "P", zip: 1 }`:

| Filtro | Acha? |
|---|---|
| `{ "addr.city": "P" }` | sim |
| `{ addr: { city: "P", zip: 1 } }` | sim |
| `{ addr: { zip: 1, city: "P" } }` | **não: a ordem conta** |

Use sempre o ponto.

### Listas: a armadilha mais comum

Procuro alguém com nota acima de 8 na matéria `x`:

```javascript
{ grades: [ { subject: "x", score: 5 }, { subject: "y", score: 9 } ] }
```

| Filtro | Acha este documento? |
|---|---|
| `{ "grades.score": { $gt: 8 }, "grades.subject": "x" }` | **sim, errado** |
| `{ grades: { $elemMatch: { score: { $gt: 8 }, subject: "x" } } }` | não |

No primeiro, cada condição pode ser satisfeita por um item diferente. O `$elemMatch` exige o mesmo. Também acontece com números: `[5, 25]` combina com `{ $gt: 10, $lt: 20 }`.

### `null` acha quem não tem

`{ phone: null }` traz os documentos com `null` **e** os que não têm o campo. Para só os primeiros, `{ phone: { $type: "null" } }`; para saber se o campo existe, `$exists`.

### Injeção

Não há SQL, mas há injeção. Se o login passa o corpo do pedido direto:

```javascript
db.users.findOne({ user: body.user, pass: body.pass })
// o atacante envia { "user": "admin", "pass": { "$ne": null } }
```

No meu teste, o filtro achou o administrador **sem a senha**. Verifique que cada valor é um texto antes de usar (`typeof body.pass === "string"`), e guarde senhas com hash, comparadas na aplicação. Não use `$where`, que executa JavaScript.

### Paginação

Em 300.000 documentos, a página 12.501:

| | Entradas lidas no índice |
|---|---|
| `.skip(250000).limit(20)` | 250.020 (62 ms) |
| `.find({ _id: { $gt: last } }).limit(20)` | **20** (menos de 1 ms) |

Sempre com um `sort`: sem ele, a ordem não é garantida.

### Maiúsculas e minúsculas

`{ email: "ana@x" }` não acha `Ana@x`. Grave já em minúsculas, ou use uma collation, que também resolve a ordem dos nomes: sem ela, o resultado foi `Bia, Zé, ana, Árvore`.

```javascript
db.people.find().sort({ name: 1 }).collation({ locale: "pt" })
```

## Trade-offs

- **A resposta vem em lotes.** O `find` devolve um cursor, e o `toArray()` traz tudo para a memória: coloque um `limit`.
- **Uma expressão regular só usa bem o índice se começa com `^`,** e sem a opção `i`.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 4, "Querying", p. 74-93](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Query Documents](https://www.mongodb.com/docs/manual/tutorial/query-documents/): doc
- [MongoDB Documentation: Query and Projection Operators](https://www.mongodb.com/docs/manual/reference/operator/query/): doc
- [MongoDB Documentation: Iterate a Cursor](https://www.mongodb.com/docs/manual/tutorial/iterate-a-cursor/): doc
- [MongoDB Documentation: BSON Comparison Order](https://www.mongodb.com/docs/manual/reference/bson-type-comparison-order/): doc
- [MongoDB Documentation: $where](https://www.mongodb.com/docs/manual/reference/operator/query/where/): doc
