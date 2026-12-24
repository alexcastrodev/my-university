---
version: 1.1
updatedAt: 2026-12-24
title: "Testando JPA e Hibernate"
summary: Por que um teste de JPA pode passar sem ler o banco, como resolver com flush e clear e como contar as consultas de uma lista.
---
## Objective

Com JPA, um teste pode passar **sem ler nada do banco**. O Hibernate guarda os objetos na memória e devolve o mesmo. Esta lição mostra como evitar isso com dois comandos e como contar as consultas para achar lentidão.

## Use Cases

- Verificar que uma entidade é salva e lida corretamente.
- Testar uma coluna única ou obrigatória.
- Descobrir que uma lista faz uma consulta por item.

## Deep Dive

Rodei tudo com Spring Boot 4.2.1, Hibernate e PostgreSQL 17.

### O Hibernate adia e lembra

- **Ele adia:** o `save` pode só anotar a mudança. O SQL vai depois, no `flush`.
- **Ele lembra:** o `findById` de um objeto que já está na memória devolve esse objeto, sem uma consulta.

Em produção, salvar e ler acontecem em pedidos diferentes. No teste, estão na mesma transação. Por isso o teste engana.

### O que medi

| Teste | Sem `flush` e `clear` | Com eles |
|---|---|---|
| e-mail repetido em uma coluna única | **passa** | falha: `DataIntegrityViolationException` |
| crédito `10.999` em uma coluna com 2 casas decimais | lê `10.999` | lê `11.00` |

Na primeira coluna, o teste verificou a memória do Java.

### O teste correto

```java
@DataJpaTest
@Import(Database.class)
class CustomersTest {
  @Autowired Customers customers;
  @Autowired TestEntityManager em;

  @Test
  void keepsTwoDecimalPlaces() {
    var ana = new Customer("ana@example.com", "Ana");
    ana.setCredit(new BigDecimal("10.999"));
    customers.save(ana);

    em.flush();   // envia o SQL
    em.clear();   // esquece os objetos na memória

    var read = customers.findById(ana.getId()).orElseThrow();
    assertEquals(new BigDecimal("11.00"), read.getCredit());
  }
}
```

A regra: **prepare, `flush`, `clear` e só então leia**. Para verificar só um erro do banco, o `saveAndFlush` basta.

O primeiro caso depende de como o id é gerado. Com `SEQUENCE`, o `save` espera. Com `IDENTITY`, o `insert` vai na hora, porque só o banco sabe o id. Não dependa disso: chame o `flush`.

### Conte as consultas

Salvei 20 clientes com um endereço cada, e o código percorria a lista lendo os endereços:

```java
var statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
statistics.clear();

customers.findAll().forEach(c -> c.getAddresses().size());

assertEquals(1, statistics.getPrepareStatementCount());   // eram 21
```

Uma consulta para a lista e uma para **cada** cliente: 21. Com 1.000 clientes, 1.001. A solução é buscar tudo junto, com `@EntityGraph` ou `join fetch`. O teste impede que o problema volte.

Ligue `spring.jpa.properties.hibernate.generate_statistics=true` nos testes.

### O que testar

- Os seus `@Query` e os nomes de métodos com várias condições.
- As regras da tabela: único, obrigatório, tamanho.
- O que é apagado junto com o pai.

Você não precisa testar o `save` e o `findById`: eles são do Spring.

## Trade-offs

- **O `@DataJpaTest` desfaz tudo no fim.** É bom para consultas, mas esconde erros de transação (veja `database-testing-prerequisites-and-transactions`).
- **Com `@ServiceConnection`, o teste usa o PostgreSQL do container,** mesmo com o H2 no projeto. Confirmei com `select version()`.
- **A contagem de consultas é sensível.** Use só nas listas importantes.

## Lab

Neste lab você recebe `Country` e `CountryRepository` **prontos e funcionando** (um repositório Spring Data JPA não tem corpo de método: o Spring gera a implementação a partir da assinatura e do `@Query`). Seu trabalho é escrever testes com `@DataJpaTest` e `TestEntityManager` que provam que as consultas geradas estão certas e que expõem um comportamento mais sutil: o contexto de persistência guarda as escritas em buffer e só as manda ao banco quando faz flush.

**O cenário**

Um catálogo de países mapeado com JPA.

- `Country`: entidade com `id` (`GenerationType.IDENTITY`), `name` e `codeName`, com `setName` para mutar o nome.
- `CountryRepository`: `findByCodeName` (devolve `Optional`) e `searchByNameFragment`, uma consulta JPQL com `LIKE %:fragment%`.
- `CountryRepositoryTest`: o `setUp()` já grava France, Finland e Germany com `persistAndFlush` e limpa o contexto de persistência. Também existe o helper `readNameFromDatabaseDirectly(id)`, que consulta o banco com um `JdbcTemplate` puro, ignorando o Hibernate. É ele que deixa o teste ver o que de fato está gravado, independente do que o contexto de persistência acredita.

**O que você vai fazer, passo a passo**

1. **Achar por código (TODO-00).** `findByCodeName("FR")` deve devolver um `Optional` presente com um `Country` de nome "France".
2. **Código inexistente (TODO-01).** `findByCodeName("XX")` devolve um `Optional` vazio, sem lançar exceção. Compare com o `CountryDao` do lab de JDBC, que lançava.
3. **Busca por trecho (TODO-02).** `searchByNameFragment("ranc")` deve devolver exatamente um país, "France", o que prova que o `LIKE` casa um trecho em qualquer posição, e não só prefixo ou nome exato.
4. **O exercício principal: flush (TODO-03).** Busque a France com `entityManager.find(Country.class, franceId)` e chame `setName("New France")`, sem `save`/`persist`, confiando no dirty checking. Logo em seguida, confira que `readNameFromDatabaseDirectly(franceId)` AINDA devolve "France": o setter só mudou a entidade em memória, e o Hibernate não mandou o UPDATE. Chame `entityManager.flush()` e confira que agora o helper devolve "New France".
5. **IDENTITY e o id imediato (TODO-04).** Faça `entityManager.persist(new Country("Spain", "ES"))`, sem `persistAndFlush`, e confira que `getId()` já não é nulo sem nenhum flush seu. Com IDENTITY, só o auto-incremento do banco gera o id, então o Hibernate precisa executar o INSERT na hora, ao contrário de uma estratégia adiada como SEQUENCE.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que a leitura direta ainda via o valor antigo antes do flush e quando o Hibernate faz flush sozinho, e por que o INSERT acontece já no `persist()` com IDENTITY.

**Desafios opcionais**

- **TODO-05:** salve um novo país com `countryRepository.save(new Country("Italy", "IT"))` e confira que `count()` agora é 4 (os 3 do `setUp()` mais o novo).

**Pré-requisitos:** o lab `testing-jdbc-and-spring-jdbc` (ou base equivalente de teste JDBC/H2) e ler `Country` e `CountryRepository` em `src/main/java`, reparando no `GenerationType.IDENTITY`.

**Como rodar:** clone o repositório, entre em `testing-concepts/testing-jpa-hibernate` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/testing-jpa-hibernate test`). Os métodos de teste começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Migração da Jakarta Persistence (JPA): de `javax` para `jakarta` (guia de migração do Hibernate 6 ORM)](https://docs.jboss.org/hibernate/orm/6.0/migration-guide/migration-guide.html) (doc)
- [Data JPA & `@DataJpaTest`: referência do Spring Boot](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html#testing.spring-boot-applications.autoconfigured-spring-data-jpa) (doc)
- [Testcontainers for Java: documentação oficial](https://java.testcontainers.org/) (doc)
- [`@ServiceConnection` (integração com Testcontainers): referência do Spring Boot](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html) (doc)
- [JUnit in Action, 3rd Ed., Cap. 19.4-19.6, "Testing database applications" (Hibernate, Spring Hibernate), pp. 388-397 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
