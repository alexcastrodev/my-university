---
version: 1.1
updatedAt: 2026-12-24
title: "Qualidade de Teste e Código Testável"
summary: O que a cobertura de código mede de verdade, uma configuração comum do Surefire que desliga a verificação do JaCoCo em silêncio e como escrever código fácil de testar.
---
## Objective

Ter muitos testes não significa estar protegido. Esta lição mostra o que o número de cobertura mede de verdade, uma configuração comum que **desliga a sua verificação sem avisar** e como escrever código fácil de testar.

## Use Cases

- Encontrar código importante que nenhum teste executa.
- Descobrir por que o CI aceita uma cobertura baixa.
- Decidir o que mudar em uma classe difícil de testar.

## Deep Dive

Rodei os exemplos com JaCoCo 0.8.16, JUnit 6.1 e Java 25.

### O que a cobertura mede

A cobertura diz quais linhas **foram executadas** durante os testes. Ela não diz se alguém conferiu o resultado. Este teste cobre 100% dos caminhos de `priceFor` e não verifica nada:

```java
@Test
void withoutAssert() {
  Shipping.priceFor(6000);
  Shipping.priceFor(3000);
  Shipping.priceFor(1);
}
```

Se o método devolvesse qualquer outro número, o teste continuaria passando. Portanto:

- **Cobertura baixa é uma informação útil:** aquele código não tem teste.
- **Cobertura alta não prova nada.** Para medir a qualidade das verificações, use testes de mutação (veja `mutation-testing-with-pit`).

### Gerar o relatório

```xml
<plugin>
  <groupId>org.jacoco</groupId>
  <artifactId>jacoco-maven-plugin</artifactId>
  <version>0.8.16</version>
  <executions>
    <execution>
      <goals><goal>prepare-agent</goal></goals>
    </execution>
    <execution>
      <id>report</id>
      <phase>test</phase>
      <goals><goal>report</goal></goals>
    </execution>
  </executions>
</plugin>
```

Depois do `mvn test`, abra `target/site/jacoco/index.html`. Olhe primeiro as classes com dinheiro, permissões e datas.

Prefira o número de **branches** (caminhos) ao de linhas. Em `return total >= 2000 ? 499 : 999;`, um teste já cobre a linha, mas só um dos dois caminhos.

### A verificação que não roda

Muitos projetos exigem um mínimo, com o goal `check`. Criei um projeto com 33% dos caminhos cobertos e um mínimo de 80%:

| Configuração do Surefire | Resultado |
|---|---|
| nenhuma | `Coverage checks have not been met`, e o build falha |
| `<argLine>-Xmx512m</argLine>` | **`BUILD SUCCESS`** |

O JaCoCo entra pela propriedade `argLine`. Quem define outro `argLine` a apaga, não há dados, e o JaCoCo só diz:

```text
Skipping JaCoCo execution due to missing execution data file
```

A correção é manter o valor anterior:

```xml
<argLine>@{argLine} -Xmx512m</argLine>
```

Confira hoje: procure `Skipping JaCoCo` no log do seu CI.

### Código fácil de testar

Uma classe é difícil de testar quando ela mesma procura o que precisa:

```java
class Coupon {
  boolean isValid(String code) {
    var row = new JdbcTemplate(Database.current()).queryForMap("select ...", code);
    return LocalDate.now().isBefore((LocalDate) row.get("expires"));
  }
}
```

Para testar essa regra, você precisa de um banco e do dia certo. Separe a regra e receba os valores:

```java
record Coupon(String code, LocalDate expires) {
  boolean isValidOn(LocalDate day) {
    return day.isBefore(expires);
  }
}
```

Agora o teste tem uma linha. A consulta vai para outra classe, testada com um banco real.

| Sinal na classe | O que fazer |
|---|---|
| `LocalDate.now()`, `Random`, `UUID` no meio da regra | receber o valor, ou um `Clock` |
| `new` de algo que usa rede ou banco | receber no construtor |
| recebe um objeto grande e usa um campo | receber só o campo |
| o teste precisa de cinco mocks | a classe faz coisas demais |

## Trade-offs

- **Uma meta de cobertura muda o comportamento.** Com 90% rígidos, aparecem testes sem verificação. Prefira não deixar cair o número do código novo.
- **Não teste o que não tem regra.** Getters, records e configuração não precisam de um teste próprio.
- **Não mude o design só para o teste.** Tornar público um método privado é sinal de que a regra pertence a outra classe.

## Documentation Links

- [JaCoCo: site oficial](https://www.jacoco.org) (doc)
- [PIT (Pitest): teste de mutação para Java](https://pitest.org) (doc)
- [JUnit in Action, 3rd Ed., Cap. 6, "Test quality," pp. 101-121 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
