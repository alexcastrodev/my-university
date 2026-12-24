---
version: 1.1
updatedAt: 2026-12-24
summary: "De 400 transações, 325 morreram com deadlock. Com uma linha de configuração, nenhuma. E salvar 10 mil registros caiu de 2 segundos para 117 ms. O que fazem o order_inserts e o order_updates."
title: Ordenando Inserts e Updates para Evitar Deadlocks
---
## Objective

Estas três linhas resolvem dois problemas de quem usa JPA com Hibernate:

```properties
spring.jpa.properties.hibernate.jdbc.batch_size=50
spring.jpa.properties.hibernate.order_inserts=true
spring.jpa.properties.hibernate.order_updates=true
```

| | Sem | Com |
|---|---|---|
| Salvar 5 mil autores e 5 mil livros, alternando | 2.348 ms | **117 ms** |
| 400 transações atualizando os mesmos 2 livros | **325 falharam** | 0 falharam |

Esta lição mostra o que cada linha faz, e o caso em que elas não mudam nada.

## Use Cases

- Importar muitos registros.
- Erros `deadlock detected` que aparecem de vez em quando.
- Diminuir a carga no banco sem mudar o código.

## Deep Dive

Rodei com Spring Boot 4.2, Hibernate 7.4 e PostgreSQL 18, na mesma máquina. Cada tempo é o do meio entre 5 execuções.

### Salvando mais rápido

O `batch_size` agrupa comandos, para mandar vários de uma vez. Mas ele só consegue agrupar comandos para a **mesma tabela**. E o código costuma alternar:

```java
for (Order order : orders) {
    em.persist(order.author());
    em.persist(order.book());
}
```

Autor, livro, autor, livro: cada troca de tabela fecha o grupo. Veja o resultado:

| Configuração | Tempo |
|---|---|
| Nada | 2.348 ms |
| Só `batch_size=50` | 2.002 ms |
| `batch_size=50` + `order_inserts` | **117 ms** |

O `batch_size` sozinho quase não ajudou. O `order_inserts` coloca todos os autores primeiro, e depois todos os livros. E aí os grupos ficam cheios.

### Quando não muda nada: `IDENTITY`

```java
@GeneratedValue(strategy = GenerationType.IDENTITY)   // 2.134 ms: nunca agrupa
@GeneratedValue(strategy = GenerationType.SEQUENCE)   // 117 ms
```

Com `IDENTITY`, é o banco que cria o número, na hora do `INSERT`. O Hibernate precisa desse número logo, então manda um de cada vez. Se você salva muito, use `SEQUENCE`, com um `allocationSize` grande: eu usei 1.000.

### Atualizando sem deadlock

Um **deadlock** é quando duas transações esperam uma pela outra. Acontece quando elas mexem nas mesmas linhas em ordens contrárias:

```text
Transação 1: trava o livro A, quer o livro B
Transação 2: trava o livro B, quer o livro A
```

O banco percebe e mata uma delas. Fiz 400 transações assim, 8 por vez:

| | Deram certo | Deadlock |
|---|---|---|
| Padrão | 75 | **325** |
| `order_updates=true` | 400 | 0 |

Com o `order_updates`, o Hibernate ordena pelo id antes de mandar. Todos travam o A primeiro, e quem chega depois só espera.

## Trade-offs

- **Ele só ordena o que o Hibernate manda no fim**: o seu próprio SQL, o `SELECT ... FOR UPDATE` e as remoções continuam na ordem do código. Veja [locks no JPA](jpa-optimistic-and-pessimistic-locking).
- **Deadlocks ainda podem acontecer**: em um sistema com vários escrevendo, tenha também uma nova tentativa. Veja [deadlocks no PostgreSQL](/databases/database-concepts/postgresql-deadlocks-and-lock-ordering).
- **Ordenar tem um custo**: pequeno, e não apareceu no meu teste.
- **Milhões de registros**: pense no comando de importação do próprio banco, como o `COPY`.

## Documentation Links

- [Hibernate ORM Configuration Properties — order_inserts / order_updates](https://docs.jboss.org/hibernate/orm/current/userguide/html_single/Hibernate_User_Guide.html#configurations-database-orderInserts) — doc
- [Thorben Janssen — JPQL, Criteria API and Native Queries (Coffee with Thorben)](https://thorben-janssen.com/coffee-with-thorben/) — doc
