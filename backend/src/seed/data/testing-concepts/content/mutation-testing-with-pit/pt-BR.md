---
version: 1.0
updatedAt: 2026-12-23
title: "Testes de mutação com PIT"
summary: "Uma classe com 100% de cobertura cujos testes só percebem 5 de 14 defeitos plantados, como ler os mutantes sobreviventes, e como usar isso no pipeline sem travar o time."
---
## Objective

Descobrir se os testes perceberiam um defeito. A cobertura diz quais linhas rodaram. O teste de mutação altera o código de propósito, um defeito pequeno por vez, e mostra quais defeitos nenhum teste percebeu.

## Use Cases

- A cobertura está em 100% e defeitos continuam chegando à produção.
- Revisar os testes de uma regra com dinheiro, limites ou permissões.
- Decidir qual teste falta, em vez de escrever mais testes ao acaso.

## Deep Dive

### 100% de cobertura, 36% dos defeitos encontrados

```java
public long cost(long total, int kg, boolean member) {
    if (total < 0 || kg <= 0) throw new IllegalArgumentException("invalid order");
    if (total >= 10_000) return 0;      // frete grátis
    long cost = 1_000 + kg * 50L;
    if (kg > 30) cost += 1_500;         // pesado
    if (member) cost = cost / 2;
    return cost;
}
```

```java
@Test void free()        { assertEquals(0, s.cost(20_000, 5, false)); }
@Test void paid()        { assertTrue(s.cost(5_000, 5, false) > 0); }
@Test void heavyMember() { assertTrue(s.cost(5_000, 40, true) > 0); }
@Test void invalid()     { /* assertThrows para os dois casos */ }
```

O JaCoCo mostra 11 de 11 linhas e 10 de 10 desvios. O PIT mostra:

```
Line Coverage (for mutated classes only): 11/11 (100%)
Generated 14 mutations Killed 5 (36%)
```

Nove defeitos sobreviveram. Entre eles: trocar `kg * 50` por `kg / 50`, não cobrar a taxa de peso de ninguém, e multiplicar o preço de membro por 2 em vez de dividir. Os testes executam essas linhas, mas `> 0` aceita quase qualquer valor.

### Vocabulário

- **Mutante**: uma cópia do código com uma mudança pequena, como `>=` virar `>`.
- **Morto (killed)**: algum teste falhou. É o que queremos.
- **Sobrevivente (survived)**: todos os testes passaram com o defeito dentro.
- **Test strength**: mutantes mortos sobre os mutantes que algum teste executou.

### Configuração

```xml
<plugin>
  <groupId>org.pitest</groupId>
  <artifactId>pitest-maven</artifactId>
  <version>1.31.1</version>
  <configuration>
    <targetClasses><param>com.shop.pricing.*</param></targetClasses>
    <mutationThreshold>80</mutationThreshold>
  </configuration>
  <dependencies>
    <dependency>
      <groupId>org.pitest</groupId>
      <artifactId>pitest-junit5-plugin</artifactId>
      <version>1.2.3</version>
    </dependency>
  </dependencies>
</plugin>
```

```
mvn test-compile org.pitest:pitest-maven:mutationCoverage
```

O PIT altera o bytecode em memória, então não recompila o projeto para cada mutante, e roda só os testes que passam pela linha alterada. Com JUnit 5 ou 6, o `pitest-junit5-plugin` é obrigatório.

### Um sobrevivente aponta o teste que falta

| Sobrevivente | Teste que falta |
|---|---|
| `>=` virou `>` no limite de 10.000 | exatamente 10.000, e 9.999 |
| `>` virou `>=` nos 30 kg | exatamente 30, e 31 |
| `*` virou `/` | comparar o valor exato |

Um teste parametrizado, com os limites e os valores exatos, resolve todos:

```java
@ParameterizedTest
@CsvSource({
    "10000,  5, false,    0",
    " 9999,  5, false, 1250",
    " 5000, 30, false, 2500",
    " 5000, 31, false, 4050",
    " 5000, 40, true,  2250",
    "    0,  1, false, 1050" })
void cost(long total, int kg, boolean member, long expected) {
    assertEquals(expected, s.cost(total, kg, member));
}
```

Agora o PIT mata 14 de 14. A cobertura de linhas é a mesma de antes, 100%.

### No pipeline

Com `mutationThreshold`, o build falha:

```
Mutation score of 36 is below threshold of 80
```

Comece com um só pacote importante e com um limite um pouco abaixo do valor atual.

### O que diz a pesquisa

Just et al. compararam mutantes com 357 falhas reais de 5 projetos de código aberto. A capacidade de detectar mutantes tem correlação com a de detectar falhas reais, independentemente da cobertura.

Petrovic et al. descrevem como o Google usa isso em grande escala: altera **só o código modificado na revisão**, descarta mutantes irrelevantes e limita a quantidade por linha. Ninguém lê um relatório com milhares de sobreviventes.

## Trade-offs

- **Leva tempo.** Esta classe levou 4 segundos. Um sistema inteiro pode levar horas. Escolha os pacotes com regras, e deixe de fora controllers, configuração e DTOs.
- **100% não é meta.** Alguns mutantes são **equivalentes**: a mudança não altera nenhum comportamento visível, e nenhum teste consegue matá-los.
- **Só funciona com testes rápidos e estáveis.** Um teste que falha às vezes mata mutantes por acaso (veja `flaky-tests-causes-and-fixes`).
- **Não encontra requisito que falta.** Se ninguém escreveu a regra, não há linha para alterar.

## Documentation Links

- [PIT: mutation testing for Java](https://pitest.org/) - doc
- [PIT: Maven quick start](https://pitest.org/quickstart/maven/) - doc
- [Just et al., "Are Mutants a Valid Substitute for Real Faults in Software Testing?", FSE 2014](https://doi.org/10.1145/2635868.2635929) - paper
- [Petrovic et al., "Practical Mutation Testing at Scale: A View from Google", IEEE TSE](https://doi.org/10.1109/tse.2021.3107634) - paper
