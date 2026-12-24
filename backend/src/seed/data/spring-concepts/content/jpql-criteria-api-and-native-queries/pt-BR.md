---
version: 1.2
updatedAt: 2026-12-24
summary: JPQL, Criteria ou SQL nativo, por que trazer só as colunas foi mais de 20 vezes mais rápido, e injeção em JPQL.
title: JPQL, Criteria API e Native Queries: Escolhendo a Abordagem de Consulta Certa
---
## Objective

O JPA tem três jeitos de consultar: JPQL, Criteria e SQL nativo. Mas a escolha que mais muda o tempo é outra: trazer o objeto inteiro ou só as colunas. No meu teste, a segunda foi mais de 20 vezes mais rápida. Esta lição compara as opções e mostra uma injeção que também funciona em JPQL.

## Use Cases

- Escolher como escrever uma consulta nova.
- Acelerar uma lista com muitas linhas.
- Montar uma busca com filtros opcionais.

## Deep Dive

Rodei tudo com Hibernate 7.4 e PostgreSQL 17, com 50.000 produtos.

### JPQL: a escolha padrão

```java
record ProductRow(Long id, String name, int price) {}

List<ProductRow> rows = em.createQuery("""
    select p.id, p.name, p.price
    from Product p
    where p.category = :category
    """, ProductRow.class)
    .setParameter("category", "books")
    .getResultList();
```

Você escreve com os nomes das classes, e ele gera o SQL. Um record recebe as colunas direto.

### Entidade ou só as colunas?

A tabela tem uma descrição de 2.000 caracteres, que a lista não mostra:

| 50.000 linhas | Tempo |
|---|---|
| Entidade | 362 a 492 ms |
| Record com 3 colunas | **13 a 14 ms**, depois da primeira vez |

A entidade traz todas as colunas, e o Hibernate guarda uma cópia de cada uma para descobrir mudanças. Use uma entidade quando for **mudar**, e um record para **mostrar**.

### Injeção também existe em JPQL

Procurei o nome `x' or '1'='1`, que não existe:

| | Achou |
|---|---|
| Juntando o texto: `"... where p.name = '" + name + "'"` | **50.000** |
| Com um parâmetro: `:name` | 0 |

Use sempre parâmetros. Eles servem para **valores**, e não para nomes de colunas: `order by :column` não dá erro e **não ordena**. Para isso, escolha de uma lista fixa, ou use o `Sort` do Spring Data.

### Criteria: filtros opcionais

```java
CriteriaBuilder cb = em.getCriteriaBuilder();
CriteriaQuery<Product> query = cb.createQuery(Product.class);
Root<Product> product = query.from(Product.class);
List<Predicate> filters = new ArrayList<>();
if (category != null) filters.add(cb.equal(product.get("category"), category));
if (minPrice != null) filters.add(cb.greaterThan(product.get("price"), minPrice));
query.where(filters.toArray(new Predicate[0]));
```

É mais longo, e vale a pena quando os filtros mudam a cada pedido. No Spring Data, a `Specification` faz o mesmo com menos código. Para dois ou três filtros fixos, JPQL é mais claro.

### SQL nativo

```java
@NativeQuery("select id, name from product where search @@ to_tsquery(:q)")
List<ProductRow> search(String q);
```

É para o que só o seu banco tem: busca de texto, `jsonb`, `for update skip locked`. Muita coisa já não precisa dele: `union` e `rank() over (...)` funcionaram no JPQL do Hibernate.

Antes de executá-lo, dentro de uma transação, o Hibernate enviou ao banco a minha mudança pendente, então a consulta viu o preço novo.

### Mudar muitas linhas

Para aumentar o preço de 2.500 produtos:

| | Comandos SQL | Tempo |
|---|---|---|
| Carregar, mudar e salvar | 2.501 | 594 ms |
| `update Product p set ...` | **1** | **10 ms** |

O em massa não atualiza os objetos já carregados (veja `hibernate-first-and-second-level-cache`).

### Quando você descobre o erro?

Um nome de campo errado em JPQL dá erro ao criar a consulta: `Could not resolve attribute 'nme'`. Com `@Query` em um repositório do Spring Data, isso acontece quando a aplicação **inicia**. Em SQL nativo, só ao executar. Tenha pelo menos um teste para cada consulta nativa.

## Trade-offs

- **Para relatórios complexos, use SQL direto,** com o `JdbcClient`. Não é uma derrota.
- **Olhe o SQL gerado** nas listas que importam. Uma linha simples de JPQL pode esconder vários `join`s.
- **Não misture os três para a mesma coisa.** Em geral, basta a equipe conhecer bem JPQL e SQL.

## Documentation Links

- [Jakarta Persistence Specification — Jakarta Persistence Query Language (JPQL)](https://jakarta.ee/specifications/persistence/3.2/jakarta-persistence-spec-3.2#a4442) — doc
- [Jakarta Persistence API — CriteriaBuilder](https://jakarta.ee/specifications/persistence/3.2/apidocs/jakarta.persistence/jakarta/persistence/criteria/CriteriaBuilder.html) — doc
- [Hibernate ORM User Guide — Native Queries](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#sql) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
