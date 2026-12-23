---
version: 1.0
updatedAt: 2026-12-23
title: "SQL com tipos usando jOOQ"
summary: "A coluna mudou de nome e o build quebrou na linha certa. Três formas de buscar uma lista dentro de outra, medidas, e o método que compila na edição gratuita e só falha ao rodar."
---
## Objective

Um relatório com seis filtros opcionais. Em JPA vira uma `Specification` que ninguém entende. No `JdbcClient` vira uma string montada com `if`, e uma coluna que mudou de nome só é descoberta quando alguém abre a tela.

O **jOOQ** lê o esquema do seu banco e gera classes Java a partir dele: `BOOK.TITLE` é um campo, com tipo. Você escreve SQL, em Java, e o compilador confere os nomes e os tipos.

Este conceito mostra onde ele ajuda, compara três formas de buscar uma lista dentro de outra, e mostra duas armadilhas: uma de segurança, e uma que só aparece ao rodar.

## Use Cases

- **Buscas com filtros opcionais.**
- **Relatórios**: funções de janela, agrupamentos, o que o JPQL não alcança.
- **Um banco que já existe**, com o próprio esquema, que a aplicação não controla.
- **Ao lado do JPA**: JPA para mudar dados, jOOQ para as leituras difíceis.

## Deep Dive

### O esquema vira código

No build, o gerador se conecta a um banco que já tem as migrações aplicadas e escreve as classes. Aí a condição com filtros opcionais é uma lista comum:

```java
List<String> search(DSLContext db, String title, String country, BigDecimal max) {
    var where = new ArrayList<Condition>();
    if (title != null) where.add(BOOK.TITLE.containsIgnoreCase(title));
    if (country != null) where.add(BOOK.author().COUNTRY.eq(country));
    if (max != null) where.add(BOOK.PRICE.le(max));

    return db.select(BOOK.TITLE).from(BOOK).where(where)
            .orderBy(BOOK.ID).limit(3).fetch(BOOK.TITLE);
}
```

Uma lista vazia significa sem filtro. `BOOK.author()` segue a chave estrangeira, e o jOOQ escreve o `join` sozinho.

### A coluna que mudou de nome

Mudei `title` para `name` no banco, e gerei de novo:

```text
J.java:[8,42] cannot find symbol
  symbol:   variable TITLE
```

O erro veio com a linha, em cada lugar que usa a coluna, antes do deploy. Com SQL em uma string, a mesma mudança compila.

Para isso valer algo, o gerador tem que ler o esquema **que as migrações criam**, em todo build: um PostgreSQL descartável, o Flyway, e depois o gerador. Se alguém gera à mão e esquece, o compilador confere contra uma fotografia velha.

### Uma lista dentro de outra

1.000 autores, com 20 livros cada. Com `multiset`, a lista de dentro vem na mesma consulta, já no tipo certo:

```java
record BookView(int id, String title, BigDecimal price) {}
record AuthorView(int id, String name, List<BookView> books) {}

List<AuthorView> authors = db.select(AUTHOR.ID, AUTHOR.NAME,
        multiset(select(BOOK.ID, BOOK.TITLE, BOOK.PRICE).from(BOOK)
                .where(BOOK.AUTHOR_ID.eq(AUTHOR.ID)).orderBy(BOOK.ID))
            .convertFrom(r -> r.map(mapping(BookView::new))))
    .from(AUTHOR).orderBy(AUTHOR.ID)
    .fetch(mapping(AuthorView::new));
```

Comparei com as duas formas comuns. As três devolvem exatamente o mesmo:

| Forma | Consultas | Tempo |
|---|---|---|
| uma consulta por autor (N+1) | 1.001 | 71,8 ms |
| `multiset` | 1 | 28,8 ms |
| `join`, agrupando em Java | 1 | **11,1 ms** |

O banco estava na mesma máquina. Com uma rede de 1 ms no meio, a primeira linha ganha 1 segundo.

O `multiset` **não é o mais rápido**: o banco monta um JSON para cada autor, e o jOOQ o lê. O que ele poupa é o código de agrupar. E ganha quando há **duas** listas: um autor com 20 livros e 10 prêmios volta do `join` como 200 linhas, e de dois `multiset` como 1.

### Com Spring

O `spring-boot-starter-jooq` entrega o `DSLContext`, já configurado. Ele participa do `@Transactional`: gravei uma linha com o jOOQ e outra com o `JdbcClient`, no mesmo método, e lancei uma exceção. As duas foram desfeitas. E os erros chegam traduzidos, como `DuplicateKeyException`.

### Armadilha 1: SQL em texto ainda é injeção

Os campos e valores do jOOQ vão como parâmetros. Mas ele aceita pedaços de SQL em texto, para o que não cobre, e ali a proteção acaba:

```java
condition("title = '" + title + "'")   // 20.000 linhas com: x' or '1'='1
condition("title = ?", title)          // 0 linhas
```

Com a forma comum, buscar por `' or 1=1 --` não devolveu nada, como deveria. Procure no projeto por `condition("`, `field("` e `execute("` com um `+`.

### Armadilha 2: compila, e não roda

Eu queria os 2 livros mais caros de cada país, e usei `qualify`, que existe na biblioteca. Compilou. Ao rodar, no PostgreSQL:

```text
DataAccessException: SQL transformation Settings.transformQualify required.
SQL transformations are a commercial only feature.
```

A edição gratuita tem métodos que só funcionam na paga, ou em um banco que tenha aquele recurso. A solução foi a forma tradicional, um `row_number()` em uma subconsulta, filtrado por fora. Ou seja: **toda consulta precisa de um teste que a rode**, no banco de verdade. O compilador confere nomes e tipos, e não se o banco aceita.

## Trade-offs

- **A licença depende do banco.** PostgreSQL, MySQL, MariaDB e SQLite estão na edição gratuita, nas versões mais recentes. Oracle e SQL Server precisam da paga. Confira antes de começar.
- **O build fica mais pesado.** Precisa de um banco, ou de classes geradas no repositório, com alguém cuidando para que estejam em dia.
- **Não substitui o JPA em tudo.** Não há controle de mudanças, nem cascata. Para salvar um agregado com os filhos, o JPA escreve menos.
- **Misturar exige cuidado.** O jOOQ não vê o que o Hibernate ainda não mandou ao banco. Na mesma transação, chame `flush()` antes de ler.
- **Você precisa saber SQL.** É a razão da ferramenta, e também o requisito.
- **Para cinco consultas simples, o `JdbcClient` basta.** O jOOQ compensa quando as consultas são muitas, ou mudam bastante.

## Documentation Links

- [jOOQ manual: Code generation](https://www.jooq.org/doc/latest/manual/code-generation/) - doc
- [jOOQ manual: MULTISET value constructor](https://www.jooq.org/doc/latest/manual/sql-building/column-expressions/multiset-value-constructor/) - doc
- [Spring Boot: SQL Databases, Using jOOQ](https://docs.spring.io/spring-boot/reference/data/sql.html) - doc
