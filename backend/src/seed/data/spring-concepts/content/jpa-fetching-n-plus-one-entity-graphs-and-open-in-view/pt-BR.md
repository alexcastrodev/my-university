---
version: 1.0
updatedAt: 2026-12-23
title: "JPA: N+1, entity graphs e open-in-view"
summary: "Por que uma tela vira 101 consultas, como corrigir com join fetch, @EntityGraph, lote ou projeção, e por que o open-in-view, ligado por padrão no Spring Boot, esconde o problema e segura conexões do pool. Tudo medido no PostgreSQL 18."
---
## Objective

`author.getBooks()` parece a leitura de um campo. No JPA pode ser uma ida ao banco. Quando está dentro de um laço, uma tela vira cem consultas, e nada no código mostra isso. Em 2014, Chen e colegas estudaram antipadrões de desempenho em sistemas que usam mapeamento objeto-relacional. Concluíram que os desenvolvedores escrevem esse código sem enxergar o efeito no banco, e que corrigir os casos encontrados melhorou o tempo de resposta em até 98%.

Este concept cobre o mais comum deles, o N+1, as formas de corrigir, e uma configuração do Spring Boot que o esconde e ainda segura conexões com o banco: o open-in-view. Tudo foi medido com Spring Boot 4.2.1, Hibernate 7.4 e PostgreSQL 18, com 100 autores e 5 livros cada.

## Use Cases

- **Uma listagem que fica lenta conforme os dados crescem**, embora cada consulta seja rápida.
- **`LazyInitializationException`** ao transformar uma entidade em JSON.
- **Um pool de conexões que se esgota** com o banco ocioso.
- **Revisar um pull request** que acrescenta um relacionamento a uma entidade devolvida por um endpoint.

## Deep Dive

### N+1, contado

```java
@Transactional(readOnly = true)
public int countBooks() {
    int total = 0;
    for (Author author : authors.findAll()) {   // 1 consulta
        total += author.books.size();           // +1 consulta por autor
    }
    return total;
}
```

| Forma | Consultas | Tempo |
|---|---|---|
| lazy, no laço | **101** | 35 ms |
| lazy com lote de 50 | 3 | 5 ms |
| `join fetch` | 1 | 9 ms |
| `@EntityGraph` | 1 | 7 ms |
| projeção | 1 | 6 ms |

O banco estava na mesma máquina. Com 1 ms de rede em cada viagem, a primeira linha ganha mais 100 ms, e as outras quase nada.

### Enxergue antes de corrigir

Conte as consultas, em vez de confiar na leitura do código. `spring.jpa.properties.hibernate.generate_statistics=true` liga os contadores, e um teste pode proteger o resultado:

```java
Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
stats.clear();
library.countBooks();
assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
```

### join fetch e @EntityGraph

```java
@Query("select a from Author a left join fetch a.books")
List<Author> findAllWithBooks();

@EntityGraph(attributePaths = "books")
@Query("select a from Author a")
List<Author> findAllGraph();
```

Geram o mesmo tipo de consulta. O primeiro é escrito na consulta, o segundo é uma declaração que também funciona em métodos derivados, como `findByName`. Nos dois, a decisão pertence à **consulta**. Mudar o mapeamento para `FetchType.EAGER` carregaria os livros em todas as telas, inclusive nas que não os mostram.

Duas coleções ao mesmo tempo não funcionam quando ambas são `List`:

```
MultipleBagFetchException: cannot simultaneously fetch multiple bags: [Author.awards, Author.books]
```

Trocar para `Set` faz o erro sumir e deixa um produto cartesiano: 5 livros vezes 3 prêmios são 15 linhas por autor. Busque uma coleção com `join fetch` e a outra em lote.

### Lote, a rede de proteção

```properties
spring.jpa.properties.hibernate.default_batch_fetch_size=50
```

Com uma linha e nenhuma mudança no código, o laço passou de 101 consultas para 3: uma para os autores, e uma para cada 50 coleções. Vale ter em toda aplicação, porque limita o estrago do N+1 que ninguém percebeu.

### Paginação com join fetch

Você vai ler que `join fetch` com `Pageable` carrega a tabela inteira e corta em memória. Foi assim por muitos anos. Nesta versão, o SQL foi:

```sql
select ... from (select ... from author order by id offset ? rows fetch first ? rows only) a
left join book b on a.id = b.author_id
```

O limite foi para uma subconsulta, e para uma página de 10 autores foram carregadas 60 entidades (10 autores e 50 livros), e não 600. Em outra versão ou outro banco, confira o SQL. A forma que funciona em qualquer lugar é fazer em dois passos, primeiro a página de ids e depois os dados:

```java
List<Long> ids = authors.findIds(PageRequest.of(0, 10));
List<Author> page = authors.findWithBooks(ids);        // where a.id in :ids
```

### Projeção: muitas vezes a entidade nem é necessária

Para uma tela que mostra o nome e a quantidade de livros, peça isso:

```java
record AuthorRow(String name, long books) {}

@Query("""
    select new com.example.AuthorRow(a.name, count(b))
    from Author a left join a.books b group by a.id, a.name""")
List<AuthorRow> rows();
```

É uma consulta, traz só o que é usado, e não sobra nenhum relacionamento lazy para disparar por acidente. Entidades são para alterar dados.

### Open-in-view

O Spring Boot deixa a sessão aberta até o fim da resposta HTTP, por padrão, e registra na inicialização um aviso que pouca gente lê. O endpoint abaixo funciona por causa disso:

```java
@GetMapping("/authors")
List<Author> all() { return authors.findAll(); }
```

| `spring.jpa.open-in-view` | Consultas | Resposta |
|---|---|---|
| `true` (padrão) | 101, a maioria enquanto escreve o JSON | 200 |
| `false` | 1 | 500, a coleção lazy falha |

Com `true` o N+1 fica escondido. Com `false` ele vira um erro, durante o desenvolvimento, no lugar certo:

```
LazyInitializationException: Cannot lazily initialize collection of role 'Author.books' (no session)
```

Há um segundo efeito, e ele custa mais. A conexão fica com a requisição até o fim. Um endpoint fazia uma consulta curta e depois uma chamada de 300 ms a outro serviço. Para 40 requisições simultâneas e um pool de 10:

| `open-in-view` | Tempo total |
|---|---|
| `true` | 1.259 ms |
| `false` | 335 ms |

Com `true`, as 10 conexões ficaram presas com requisições que já não precisavam delas, e as outras esperaram na fila. O banco não tinha nada para fazer.

```properties
spring.jpa.open-in-view=false
```

Em um projeto novo, desligue no primeiro dia. Em um existente, cada `LazyInitializationException` que aparecer é um N+1 que já estava lá. Corrija com uma das consultas acima, no serviço, e devolva um DTO.

## Trade-offs

- **`join fetch` repete os dados do pai em cada linha.** Com uma coleção de poucos itens é a melhor opção. Com pais largos ou coleções grandes, a carga em lote transfere menos.
- **O lote não chega a 1.** É uma rede de proteção. No caminho crítico, escreva a consulta.
- **A projeção pede mais código.** Um tipo e uma consulta para cada tela, em troca de um custo previsível.
- **Desligar o open-in-view expõe erros.** É o objetivo, e em um sistema antigo pede uma migração gradual, com testes nos endpoints.
- **Não resolva com `EAGER`.** É permanente, vale para todas as consultas, e um `findAll` em JPQL ainda faz N+1 com ele:
  ```java
  @OneToMany(fetch = FetchType.EAGER)   // ainda uma consulta por autor em JPQL
  ```

## Documentation Links

- [Detecting Performance Anti-patterns for Applications Developed Using Object-Relational Mapping (Chen et al., ICSE 2014)](https://doi.org/10.1145/2568225.2568259) - paper
- [Hibernate ORM User Guide: Fetching](https://docs.hibernate.org/orm/7.4/userguide/html_single/#fetching) - doc
- [Spring Data JPA Reference: Query Methods](https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html) - doc
- [Spring Boot Reference: SQL Databases](https://docs.spring.io/spring-boot/reference/data/sql.html) - doc
