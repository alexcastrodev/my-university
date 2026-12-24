---
version: 1.1
updatedAt: 2026-12-24
title: "Índices no MongoDB: B-Trees, Prefixos Compostos e o Planejador de Consultas"
summary: Como escolher e verificar um índice no MongoDB, e por que a ordem dos campos muda tudo.
---
## Objective

Sem um índice, o MongoDB lê a coleção inteira a cada busca. Com o certo, no meu teste, ele leu 60 documentos no lugar de 300.000. A ordem dos campos dentro do índice muda muito o resultado. Esta lição mostra como escolher e como verificar.

## Use Cases

- Descobrir por que uma busca está lenta.
- Criar um índice para um filtro com ordenação.
- Garantir que um e-mail não se repita.

## Deep Dive

Rodei tudo com MongoDB 8.3 e 300.000 pedidos.

### Antes e depois

```javascript
db.orders.createIndex({ user: 1 })
db.orders.find({ user: 42 }).explain("executionStats").executionStats
```

| | Documentos lidos | Tempo |
|---|---|---|
| Sem índice (`COLLSCAN`) | 300.000 | 54 ms |
| Com ele (`IXSCAN`) | **60** | 1 ms |

No plano, compare `totalDocsExamined` com `nReturned`: devem ser próximos.

### Como ele é guardado

O índice é uma árvore com os valores em ordem. Siga a inserção de `42, 17, 63, 8, 55, 91, 70`:

```viz
type: btree
node root keys=42 | insert(42): o índice está vazio, então 42 vira a raiz: um nó de B-tree, uma página do WiredTiger.
node root keys=17,42 | insert(17): 17 vem antes de 42 na ordem e a raiz tem espaço (2 de 3 chaves), então ele simplesmente entra no lugar, em ordem.
node root keys=17,42,63 | insert(63): raiz = [17, 42, 63], agora CHEIA com 2t-1 = 3 chaves.
remove root | insert(8): a raiz está CHEIA, então divida-a ANTES de descer nela.
node root2 keys=42 | A mediana 42 é promovida para uma raiz nova. Esta é a única forma de o índice ficar mais alto: pelo topo, nunca pelas folhas, e é por isso que toda folha fica na mesma profundidade.
node n17 keys=17 parent=root2 index=0 | As chaves abaixo da mediana viram o filho da esquerda.
node n63 keys=63 parent=root2 index=1 | As chaves acima da mediana viram o filho da direita.
node n17 keys=8,17 parent=root2 index=0 | Agora termine o insert(8): 8 é menor que 42, então desça à esquerda em [17], que tem espaço -> insira 8.
node n63 keys=55,63 parent=root2 index=1 | insert(55): 55 é maior que 42, então desça à direita em [63], que tem espaço -> insira 55.
node n63 keys=55,63,91 parent=root2 index=1 | insert(91): desça à direita em [55, 63] -> insira 91. Essa folha agora está CHEIA.
remove n63 | insert(70): 70 desceria à direita, mas [55, 63, 91] está CHEIA. Divida-a primeiro.
node root2 keys=42,63 | A mediana 63 é promovida para a raiz, que tinha só 1 chave e, portanto, tem espaço: a divisão para aqui em vez de se propagar mais para cima.
node n55 keys=55 parent=root2 index=1 | [55] fica como filho do meio, cobrindo as chaves estritamente entre 42 e 63.
node n91 keys=91 parent=root2 index=2 | [91] vira o novo filho mais à direita, cobrindo as chaves acima de 63.
node n91 keys=70,91 parent=root2 index=2 | Agora termine o insert(70): 70 é maior que 63, então desça no filho mais à direita -> insira 70.
```

Como está em ordem, ele serve para igualdade, para faixas e para ordenar.

### A ordem dos campos: igualdade, ordenação, faixa

```javascript
db.orders.createIndex({ status: 1, at: -1, total: 1 })

db.orders.find({ status: "paid", total: { $gt: 900 } }).sort({ at: -1 }).limit(20)
```

| Índice | Entradas lidas |
|---|---|
| Nenhum | 300.000 documentos |
| `status, total, at` | 9.900, e ainda ordena na memória |
| `status, at, total` | **206**, e para ao completar 20 |

Primeiro os campos comparados com igualdade, depois o do `sort`, e por fim o da faixa (`$gt`, `$lt`). Com os dois criados, o MongoDB escolheu o melhor sozinho.

Um índice `{ a, b, c }` também serve para `a` e para `a, b`. Ele não serviu para uma busca só por `at`, o segundo campo: leu tudo.

### Quando o índice não ajuda

| Busca | Entradas lidas |
|---|---|
| `/^Nome29999/` | 12 |
| `/29999$/` | **300.000** |
| `/^nome29999/i` | **300.000** |
| `{ user: { $ne: 42 } }` | 299.941 |

### Único

Com `unique: true`, dois usuários **sem** e-mail já conflitam: o campo que falta conta como `null`. A solução é um índice parcial:

```javascript
db.users.createIndex(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $exists: true } } }
)
```

Um índice parcial também é pequeno: use para "só os pedidos abertos". A busca precisa repetir a condição do filtro, ou o índice é ignorado.

### Quanto custa

Inserir 20.000 documentos levou de 101 a 104 ms sem índices, e de 145 a 224 ms com cinco. Veja quais ninguém usa:

```javascript
db.orders.aggregate([{ $indexStats: {} }])
```

Antes de apagar, esconda (`db.orders.hideIndex("user_1")`) por alguns dias: voltar atrás é imediato.

## Trade-offs

- **Os índices em uso devem caber na memória.** Se não, cada busca vai ao disco.
- **Uma coleção pequena não precisa.** Com algumas centenas de documentos, ler tudo é rápido.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 5, "Indexes", p. 96-153](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Indexes](https://www.mongodb.com/docs/manual/indexes/): doc
- [MongoDB Documentation: Compound Indexes](https://www.mongodb.com/docs/manual/core/index-compound/): doc
- [MongoDB Documentation: The ESR (Equality, Sort, Range) Rule](https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/): doc
- [MongoDB Documentation: Analyze Query Performance and explain Results](https://www.mongodb.com/docs/manual/reference/explain-results/): doc
- [MongoDB Documentation: Partial Indexes](https://www.mongodb.com/docs/manual/core/index-partial/): doc
- [MongoDB Documentation: WiredTiger Storage Engine](https://www.mongodb.com/docs/manual/core/wiredtiger/): doc
