---
version: 1.1
updatedAt: 2026-12-24
summary: "A busca funcionou com 65.535 ids, e quebrou com 65.536. Uma lista dentro de um IN tem limite, e ele só aparece quando o sistema cresce. Como buscar muitos ids de uma vez, duas vezes mais rápido."
title: Limites da Cláusula IN no JPQL e Carregamento por Várias Chaves Primárias
---
## Objective

Esta consulta funciona na sua máquina, nos testes, e por anos em produção:

```java
em.createQuery("select b from Book b where b.id in :ids", Book.class)
    .setParameter("ids", ids)
    .getResultList();
```

Até o dia em que a lista cresce. No PostgreSQL:

| Ids na lista | Resultado |
|---|---|
| 65.535 | Funciona |
| 65.536 | **`PreparedStatement can have at most 65,535 parameters`** |

Cada id vira um `?` na consulta, e o número de `?` tem limite. No Oracle, o limite da lista foi de 1.000 por décadas.

Esta lição mostra como buscar muitos de uma vez sem depender desse limite.

## Use Cases

- Carregar registros a partir de ids que vieram de outro sistema.
- Relatórios com muitos filtros.
- Qualquer lista cujo tamanho depende do usuário.

## Deep Dive

Rodei com Hibernate 7.4 e PostgreSQL 18, em uma tabela com 70 mil livros. Os tempos são o melhor de 5 execuções.

### Pela chave primária: `findMultiple`

```java
List<Book> books = em.unwrap(Session.class).findMultiple(Book.class, ids);
```

| | 65.535 ids | 70.000 ids |
|---|---|---|
| `in :ids` | 124 ms | Erro |
| `findMultiple` | **54 ms** | **54 ms** |

No PostgreSQL, o Hibernate manda a lista inteira como um **único** parâmetro, um array. É por isso que não há limite, e que é mais rápido.

Dois detalhes sobre a resposta:

- Ela vem na **mesma ordem** dos ids que você pediu.
- Um id que não existe vem como `null` na lista. Não esqueça de tratar.

Em código antigo você vai ver `byMultipleIds(...).multiLoad(ids)`. Faz o mesmo, mas está obsoleto.

### Por outra coluna: divida em partes

```java
List<Book> books = isbns.stream()
    .gather(Gatherers.windowFixed(10_000))
    .flatMap(part -> em.createQuery("select b from Book b where b.isbn in :isbns", Book.class)
        .setParameter("isbns", part)
        .getResultStream())
    .toList();
```

Medi com 70 mil ids:

| Tamanho de cada parte | Consultas | Tempo |
|---|---|---|
| 1.000 | 70 | 454 ms |
| 10.000 | 7 | **133 ms** |

Partes pequenas demais saem caras: há mais idas ao banco, e antes de cada consulta o Hibernate confere todos os objetos já carregados.

### Se os ids vieram do banco, não os traga

A melhor solução muitas vezes é não ter a lista. Em vez de buscar os ids e mandar de volta:

```java
select b from Book b
where b.id in (select i.book.id from OrderItem i where i.order.id = :orderId)
```

É uma consulta só, sem limite nenhum.

### A lista vazia

| Consulta | Com uma lista vazia |
|---|---|
| `in :ids` | Não devolve nada |
| `not in :ids` | Devolve **tudo**: os 70 mil |

O segundo faz sentido, mas surpreende: um filtro "menos estes" sem ninguém dentro não filtra.

## Trade-offs

- **O `findMultiple` é do Hibernate**: ele não está no padrão JPA. Se você trocar de provedor, vai ter que mudar.
- **Carregar 70 mil objetos gasta memória**: se você só precisa dos nomes, busque só os nomes. Se vai processar tudo, faça em páginas.
- **Limite o que vem de fora**: uma lista enviada pelo usuário precisa de um tamanho máximo, por segurança também.
- **Os outros bancos**: só medi o PostgreSQL. Cada um tem o seu limite.

## Documentation Links

- [Hibernate ORM User Guide — Natural Id and Multiple Identifier Loading](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#pc-loading) — doc
- [Hibernate ORM API — MultiIdentifierLoadAccess](https://docs.jboss.org/hibernate/orm/current/javadocs/org/hibernate/MultiIdentifierLoadAccess.html) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
