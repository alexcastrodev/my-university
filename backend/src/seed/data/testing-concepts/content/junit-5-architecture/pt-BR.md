---
version: 1.1
updatedAt: 2026-12-24
title: "Arquitetura do JUnit 5"
summary: Como o JUnit encontra e roda testes de tipos diferentes, como migrar do JUnit 4 sem perder nenhum e o que muda no JUnit 6.
---
## Objective

O JUnit é dividido em partes: uma encontra e inicia os testes, e outras sabem rodar cada tipo. Isso explica como testes antigos, de JUnit 4, e novos convivem no mesmo projeto, e por que alguns testes antigos **param de rodar sem um erro** durante uma migração. Esta lição mostra como migrar sem perder nenhum.

## Use Cases

- Migrar um projeto do JUnit 4 aos poucos.
- Descobrir por que o número de testes caiu depois de uma atualização.
- Passar do JUnit 5 para o JUnit 6.

## Deep Dive

Testei com JUnit 6.1 e Maven Surefire 3.2, 3.5, 3.6 e 3.7.

### As três partes

```mermaid
flowchart LR
    M["Maven, Gradle, IDE"] --> P["JUnit Platform: encontra e inicia"]
    P --> J["Jupiter: testes novos"]
    P --> V["Vintage: testes de JUnit 3 e 4"]
    P --> O["outros: Cucumber, jqwik"]
```

A Platform não sabe o que é `@Test`. Ela pergunta a cada **engine** quais testes ele reconhece. Duas consequências:

- Tipos diferentes de teste rodam juntos, em um único relatório.
- **Se nenhum engine reconhece um teste, ele não roda, e isso não é um erro.**

### A migração em quatro passos

**1. Anote quantos testes rodam hoje.** É o número mais importante da migração:

```bash
mvn test | grep "Tests run" | tail -1
```

**2. Acrescente os dois engines.** O `junit-jupiter` para os novos e o Vintage para os antigos:

```xml
<dependency>
  <groupId>org.junit.vintage</groupId>
  <artifactId>junit-vintage-engine</artifactId>
  <scope>test</scope>
</dependency>
```

**3. Converta uma classe de cada vez,** e compare o número.

**4. Remova o Vintage e a dependência `junit:junit`.** Sem eles, um `import org.junit.Test` esquecido vira um erro de compilação, e não um teste que some.

### Como os testes somem

Coloquei um teste de JUnit 4 em um projeto com Jupiter e **sem** Vintage:

| Surefire | O teste antigo rodou? | Resultado do build |
|---|---|---|
| 3.2.5 | **não** | `BUILD SUCCESS` |
| 3.5.4 | **não** | `BUILD SUCCESS` |
| 3.6.1 e 3.7.0 | sim | `BUILD SUCCESS` |

Outro caso: uma classe de JUnit 4 que não é `public` não rodou, nem com o Vintage. No Jupiter, o `public` não é necessário.

### O que muda no código

| JUnit 4 | Jupiter |
|---|---|
| `org.junit.Test` | `org.junit.jupiter.api.Test` |
| `@Before`, `@After` | `@BeforeEach`, `@AfterEach` |
| `@BeforeClass`, `@AfterClass` | `@BeforeAll`, `@AfterAll` |
| `@Ignore` | `@Disabled` |
| `@Test(expected = X.class)` | `assertThrows(X.class, ...)` |
| `@RunWith(...)` | `@ExtendWith(...)` |
| `TemporaryFolder` | `@TempDir` |
| `@Category` | `@Tag` |
| `assertEquals("mensagem", a, b)` | `assertEquals(a, b, "mensagem")` |

Cuidado com a última linha: a mensagem mudou de posição. Com três textos, o código antigo **compila** e compara os valores errados.

O OpenRewrite faz a maior parte disso automaticamente, com a receita `org.openrewrite.java.testing.junit5.JUnit4to5Migration`. Compare o número de testes do mesmo jeito.

### Do JUnit 5 para o 6

- Ele exige Java 17.
- Todas as partes agora têm o mesmo número de versão.
- O Vintage está depreciado: use só durante a migração.

Com o Spring Boot 4, você não escolhe a versão: ele já traz o JUnit 6.

## Trade-offs

- **Não misture os dois em uma classe.** Um `@Before` do JUnit 4 em um teste do Jupiter é ignorado, e o campo fica `null`.
- **Você não precisa migrar tudo agora.** O Vintage funciona. Migre uma classe quando precisar mudá-la, e marque uma data para terminar.
- **Use o BOM.** O `junit-bom` mantém as partes na mesma versão. Versões diferentes dão erros difíceis de entender.

## Documentation Links

- [JUnit 5 User Guide: Arquitetura](https://docs.junit.org/current/user-guide/#overview-what-is-junit-5) (doc)
- [JUnit 5 User Guide: Migrando do JUnit 4](https://docs.junit.org/current/user-guide/#migrating-from-junit4) (doc)
- [JUnit in Action, 3rd Ed., Cap. 3, "JUnit architecture," pp. 47-62 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
- [JUnit in Action, 3rd Ed., Cap. 4, "Migrating from JUnit 4 to JUnit 5," pp. 63-86 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
