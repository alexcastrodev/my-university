---
version: 1.0
updatedAt: 2026-12-23
title: "Testes instáveis: causas e correções"
summary: "As três causas que respondem por 77% dos testes que falham às vezes, a correção de cada uma medida em execução, e por que repetir até passar pode esconder um defeito real."
---
## Objective

Lidar com o teste que passa e falha sem ninguém mudar o código. Quase todos os casos vêm de três causas: esperar um tempo fixo, uma corrida entre threads, e depender da ordem dos testes. Cada uma tem uma correção conhecida, e "rodar de novo" não é uma delas.

## Use Cases

- O pipeline falha, alguém roda de novo, e passa.
- Um teste passa sozinho e falha junto com os outros.
- Decidir se um teste instável deve ser corrigido, isolado ou apagado.

## Deep Dive

### De onde eles vêm

Luo et al. estudaram 201 commits que corrigem testes instáveis em 51 projetos de código aberto, e classificaram 161 deles:

| Causa | Parte |
|---|---|
| esperar por algo assíncrono | 45% |
| concorrência | 20% |
| dependência da ordem dos testes | 12% |

Mais dois achados mudam a forma de lidar com eles:

- **78% já são instáveis na primeira vez em que são escritos.** O melhor momento de achar um é na revisão, rodando o teste novo muitas vezes.
- **24% das correções mudaram o código testado, e 94% dessas corrigiram um defeito real.** Desligar o teste pode esconder um defeito no produto.

### Causa 1: uma espera fixa

```java
// envia um e-mail em outra thread, o que leva de 20 a 60 ms
var done = service.send();
Thread.sleep(50);
assertTrue(done.get());
```

Em 100 repetições, 17 falharam. Aumentar para 500 ms reduz as falhas e atrasa toda execução. Espere pela **condição**, não pelo tempo:

```java
await().atMost(Duration.ofSeconds(5)).untilTrue(done);   // Awaitility
```

100 repetições, 0 falhas. O limite de 5 segundos só é usado quando algo está quebrado de verdade.

### Causa 2: uma corrida

O código ou o teste compartilha dados entre threads sem proteção. Não use a repetição para investigar. Uma ferramenta que controla a ordem acha a sequência e a mostra (veja `testing-concurrent-code-with-lincheck`).

### Causa 3: a ordem dos testes

```java
class OrderTest {
    static final List<String> cart = new ArrayList<>();   // compartilhado por todos

    @Test void startsEmpty() { assertTrue(cart.isEmpty()); }
    @Test void adds()        { cart.add("book"); assertEquals(1, cart.size()); }
    @Test void totals()      { assertEquals(0, cart.stream().mapToInt(String::length).sum()); }
}
```

Na ordem padrão do JUnit, tudo passa, todos os dias. Em ordem aleatória, falhou em 3 de 6 sementes. Para expor esse tipo de problema antes que outra pessoa o encontre:

```properties
# src/test/resources/junit-platform.properties
junit.jupiter.testmethod.order.default=org.junit.jupiter.api.MethodOrderer$Random
```

Para poder repetir uma ordem, escolha a semente no pipeline e imprima-a: `-Djunit.jupiter.execution.order.random.seed=$BUILD_NUMBER`. Se você não escolher, o JUnit só a registra no log no nível `CONFIG`, que costuma estar desligado. A correção é tirar o `static`, ou limpar o estado no `@BeforeEach`. O mesmo vale para um banco: cada teste cria os dados de que precisa.

### Outras causas

- **Relógio**: o teste falha à meia-noite, no fim do mês, ou em outro fuso. Injete um `Clock` e use `Clock.fixed(...)`.
- **Rede**: uma chamada a um serviço real. Troque por um servidor local.
- **Porta fixa**: dois pipelines na mesma máquina. Use a porta 0 e pergunte qual foi escolhida.
- **Ordem de um `HashMap` ou de um `SELECT` sem `ORDER BY`**: compare sem ordem, ou defina uma.

### Procure de propósito

```java
@RepeatedTest(100)
void newTest() { ... }
```

Faça isso com cada teste assíncrono novo, antes do merge. É barato: as 100 repetições acima levam poucos segundos.

### Repetição automática: com cuidado

```
mvn test -Dsurefire.rerunFailingTestsCount=5
Tests run: 100, Failures: 0, Errors: 0, Skipped: 0, Flakes: 32
BUILD SUCCESS
```

O build fica verde com 32 execuções instáveis. Usada sozinha, essa opção esconde o problema. Usada com um relatório dos `Flakes`, ela deixa o time trabalhar enquanto os corrige.

### Uma política que funciona

1. O teste falhou sem mudança: abra uma tarefa na hora, com o log e a semente.
2. Tire-o do pipeline obrigatório, mas mantenha-o rodando à parte (`@Tag("flaky")`).
3. Dê um prazo. Quando vencer, corrija ou apague.
4. Ao corrigir, pergunte primeiro: **o defeito está no teste ou no produto?**

## Trade-offs

- **Isolar tem custo.** Enquanto o teste está fora, ninguém protege aquele comportamento. Sem prazo, o isolamento é para sempre.
- **A ordem aleatória derruba suítes antigas.** Ligue classe por classe.
- **Menos testes pela interface.** Quanto mais peças um teste atravessa, mais motivos ele tem para falhar sem culpa (veja `test-pyramid-strategy`).

## Documentation Links

- [JUnit User Guide: Test Execution Order](https://docs.junit.org/current/user-guide/#writing-tests-test-execution-order) - doc
- [Awaitility](https://github.com/awaitility/awaitility) - doc
- [Maven Surefire: Rerun Failing Tests](https://maven.apache.org/surefire/maven-surefire-plugin/examples/rerun-failing-tests.html) - doc
- [Luo et al., "An Empirical Analysis of Flaky Tests", FSE 2014](https://doi.org/10.1145/2635868.2635920) - paper
