---
version: 1.1
updatedAt: 2026-12-24
title: "Testando JDBC e Spring JDBC"
summary: Como testar SQL com um banco real, os casos que encontram erros e por que uma busca por % pode devolver a tabela inteira.
---
## Objective

Quando você escreve SQL no código, o compilador não o confere. O teste é o primeiro lugar onde a consulta roda de verdade. Esta lição mostra como testar o JDBC puro e as classes do Spring com um banco real, e quais casos encontram erros.

## Use Cases

- Testar uma consulta com filtros e joins.
- Verificar que cada coluna vai para o campo certo.
- Garantir que uma busca aceita qualquer texto do usuário.

## Deep Dive

Rodei tudo com Spring Boot 4.2.1 e PostgreSQL 17.

### O código

```java
@Repository
class CustomerDao {
  record Row(String email, String name) {}

  private final JdbcClient jdbc;

  CustomerDao(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  List<Row> searchByName(String text) {
    return jdbc.sql("select email, name from customers where name like :text")
        .param("text", "%" + text + "%")
        .query(Row.class)
        .list();
  }
}
```

O `JdbcClient` é a forma atual. O `JdbcTemplate` (com `?`) e o `NamedParameterJdbcTemplate` (com `:name`) continuam funcionando e são testados da mesma forma. No JDBC puro, você também abre e fecha a conexão.

### O teste

```java
@JdbcTest
@Import({Database.class, CustomerDao.class})
class CustomerDaoTest {
  @Autowired CustomerDao dao;
  @Autowired JdbcTemplate jdbc;

  @Test
  void findsAPartOfTheName() {
    jdbc.update("insert into customers (id, email, name) values (1, 'a@x.com', 'Ana Lima')");
    jdbc.update("insert into customers (id, email, name) values (2, 'b@x.com', 'Bruno')");

    var found = dao.searchByName("Lima");

    assertEquals(List.of(new CustomerDao.Row("a@x.com", "Ana Lima")), found);
  }
}
```

- O `@JdbcTest` inicia só a parte do banco e desfaz os dados no fim de cada teste.
- As tabelas vêm das suas migrations ou de um `schema.sql`. O `@JdbcTest` não inicia o Hibernate, então o `ddl-auto` não cria nada: a minha primeira execução falhou com `relation "customers" does not exist`.
- `Database` é o PostgreSQL em um container da lição `spring-boot-testing`.
- Insira pelo menos uma linha que **não** deve aparecer. Sem o Bruno, uma consulta sem `where` passaria.
- Compare o objeto inteiro. É isso que revela duas colunas trocadas.

### Quatro casos que encontram erros

| Caso | O que medi |
|---|---|
| nenhuma linha, com `.single()` | lança `EmptyResultDataAccessException`; use `.optional()` se for normal |
| um campo do record que não está no `select` | lança um erro; não vira `null` |
| um parâmetro com o tipo errado | o PostgreSQL recusa |
| o usuário busca por `%` | **devolve todo mundo** |

### A busca por `%`

O `:text` protege contra SQL injection, mas `%` e `_` têm um significado no `like`. Eu tinha dois clientes, `Ana` e `100% off`. A busca por `%` devolveu os dois. Se a busca é de um site público, um único caractere lista a tabela.

```java
String safe = text.replace("!", "!!").replace("%", "!%").replace("_", "!_");
// ... where name like :text escape '!'
```

Com o escape, só `100% off` voltou.

### Por que não o H2

Um H2 na memória inicia mais rápido, mas é outro banco. Em uma lição anterior, ele recusou `on conflict do update`, que o PostgreSQL aceita. E existe o contrário, o pior caso: ele aceitar algo que a produção recusa.

## Trade-offs

- **Um teste por consulta, não por método que só a chama.** Teste as consultas com condições, joins e agrupamentos.
- **Poucas linhas não mostram lentidão.** Para isso, use o `explain analyze` com uma quantidade parecida com a produção.
- **Não teste o texto do SQL.** Compare o que ele devolve. Assim, você pode reescrever a consulta.

## Lab

Neste lab você recebe o `CountryDao` **pronto e funcionando** e uma classe de teste com o banco já preparado. Seu trabalho é escrever os testes que rodam SQL de verdade contra um H2 em memória novo a cada teste, do jeito que o artigo mostra para JDBC puro e para o `JdbcTemplate` do Spring. A ideia central é sentir que, num teste de DAO, o que importa é provar o SQL e o mapeamento de linhas: um `RowMapper` que lê a coluna errada ainda devolve *um* `Country`, e só um assert em todos os campos pega o erro.

**O cenário**

Um DAO pequeno sobre `JdbcTemplate`, sem boilerplate de conexão e de limpeza de recursos.

- `CountryDao`: `findAll()`, `findByCodeName(codeName)`, `findByNameStartingWith(prefix)` e `insert(country)`. Os três primeiros usam placeholders posicionais `?`, mas `findByNameStartingWith` usa `NamedParameterJdbcTemplate` com um `:prefix` nomeado.
- `Country`: um record com `id`, `name` e `codeName`.
- `CountryDaoTest`: o `setUp()` já cria o H2 embarcado, a tabela `country` e três linhas conhecidas (France/FR, Germany/DE, Finland/FI), e o `tearDown()` apaga a tabela. Essa parte está pronta, e cada teste começa com o mesmo estado, sem nada compartilhado.

**O que você vai fazer, passo a passo**

1. **Listar tudo (TODO-00).** Chame `findAll()` e confira que devolve exatamente 3 países, os semeados no `setUp()`.
2. **Conferir o mapeamento (TODO-01).** Chame `findByCodeName("FR")` e faça assert em todos os campos do `Country` (id, name e codeName), não só em "veio uma linha".
3. **Caso sem resultado (TODO-02).** Chame `findByCodeName("XX")` e confira que lança `EmptyResultDataAccessException`. É o `JdbcTemplate` traduzindo um `ResultSet` vazio para a hierarquia não verificada do Spring, e não um `SQLException` cru.
4. **Parâmetro nomeado e LIKE (TODO-03 e TODO-04).** `findByNameStartingWith("F")` deve devolver exatamente 2 (France e Finland, não Germany), o que prova que `:prefix` é de fato ligado ao padrão `LIKE`. Com o prefixo "Z", o resultado deve ser uma lista vazia, nem `null` nem exceção.
5. **Inserir e reler (TODO-05).** Faça `insert(...)` de um novo país (por exemplo id 4, "Spain", "ES") e depois `findByCodeName("ES")`, comparando com o que você inseriu. Isso prova que o insert persistiu, e não só que o método retornou sem lançar.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que cada teste enxerga sempre os mesmos três países, por que o assert de TODO-01 olha todos os campos e que erro de SQL o teste do prefixo "F" pegaria (casar tudo ou nada).

**Desafios opcionais**

- **TODO-06:** consulte `select count(*) from country` direto com o `jdbcTemplate`, sem passar pelo `CountryDao`, como checagem independente de que o `insert()` gravou exatamente uma linha.

**Pré-requisitos:** fundamentos de JUnit 5 (`@Test`, `@BeforeEach`/`@AfterEach`, `assertThrows`) e ler `CountryDao` e `Country` em `src/main/java` antes de escrever qualquer teste.

**Como rodar:** clone o repositório, entre em `testing-concepts/testing-jdbc-and-spring-jdbc` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/testing-jdbc-and-spring-jdbc test`). Os métodos de teste começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Acesso a Dados com JDBC: referência do Spring Framework](https://docs.spring.io/spring-framework/reference/data-access/jdbc.html) (doc)
- [`JdbcTemplate` / `NamedParameterJdbcTemplate`: Spring Framework](https://docs.spring.io/spring-framework/reference/data-access/jdbc/core.html) (doc)
- [Auto-configuração do `@JdbcTest`: referência do Spring Boot](https://docs.spring.io/spring-boot/appendix/test-auto-configuration/index.html) (doc)
- [JUnit in Action, 3rd Ed., Cap. 19.1-19.3, "Testing database applications" (JDBC, Spring JDBC), pp. 373-388 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
