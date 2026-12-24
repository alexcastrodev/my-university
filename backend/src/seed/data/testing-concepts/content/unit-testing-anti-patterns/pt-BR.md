---
version: 1.1
updatedAt: 2026-12-24
title: "Anti-Padrões de Teste Unitário: Métodos Privados, Conhecimento de Domínio Vazado, e Tempo"
summary: Seis hábitos que fazem testes passarem com um erro ou falharem sem um, como copiar a fórmula para o teste, e o que fazer no lugar.
---
## Objective

Alguns hábitos criam testes que mentem: passam com um erro ou falham sem um. Esta lição mostra seis deles, com o que fazer no lugar de cada um.

## Use Cases

- Revisar um pull request com testes.
- Descobrir por que um teste passou e o erro chegou à produção.
- Fazer um teste parar de depender do dia e da hora.

## Deep Dive

Rodei os exemplos com JUnit 6.1.

### 1. Copiar a fórmula para o teste

```java
int sum = 10000;
int net = sum > 10000 ? sum * 90 / 100 : sum;
assertEquals(net + net * 20 / 100, checkout.total(items));
```

O desconto deveria começar **em** 10.000, mas o código tem `>` no lugar de `>=`. O teste tem o mesmo erro, porque foi copiado. O resultado, que eu confirmei: ele **passa com o erro e falha quando alguém corrige o código**.

Escreva o número esperado, calculado à mão ou dado por quem conhece a regra: `assertEquals(10800, ...)`.

### 2. Testar um método privado

Com reflexão, ou tornando o método público "só para o teste". Ele quebra em qualquer reorganização, mesmo sem um erro. Teste o método público que o usa. Se o privado tem muitas regras, ele merece uma classe própria.

### 3. Criar um getter só para o teste

Se ninguém mais precisa do campo, o teste está olhando dentro do objeto. Verifique o efeito: depois do `promote()`, o `discount()` devolve 5%?

### 4. Depender da hora atual

Um `Instant.now()` dentro da regra torna impossível testar o limite exato. Receba um `Clock`:

```java
record Token(Instant expires) {
  boolean isValid(Clock clock) {
    return clock.instant().isBefore(expires);
  }
}

@Test
void expiresAtTheExactInstant() {
  var now = Instant.parse("2026-12-24T10:00:00Z");
  var clock = Clock.fixed(now, ZoneOffset.UTC);

  assertTrue(new Token(now.plusSeconds(1)).isValid(clock));
  assertFalse(new Token(now).isValid(clock));
}
```

Em produção, passe `Clock.systemUTC()`. A mesma ideia serve para números aleatórios: receba um `RandomGenerator`.

### 5. Ter código de teste em produção

```java
if (!isTestEnvironment) {
  mailer.send(email);
}
```

A linha mais importante é justamente a que o teste não roda, e uma configuração errada a desliga para clientes reais. Use uma interface: a real em produção, um substituto no teste.

### 6. Esperar com `Thread.sleep`

Dois segundos podem ser demais no seu computador e pouco no CI. Espere pela **condição**, com o Awaitility:

```java
await().atMost(Duration.ofSeconds(5)).until(() -> repository.count() == 1);
```

Ele continua assim que a condição é verdadeira. Outras causas estão em `flaky-tests-causes-and-fixes`.

### Uma lista rápida para a revisão

| Se você vê | Pergunte |
|---|---|
| um cálculo no valor esperado | é igual ao do código? |
| `setAccessible(true)` | que método público mostra esse efeito? |
| `now()` na regra | o que acontece à meia-noite? |
| `sleep` | que condição estamos esperando? |
| `if` ou `for` no teste | há dois testes aqui? |

## Trade-offs

- **Em código antigo, use o que for possível.** Um teste por reflexão é melhor do que nenhum antes de uma mudança grande. Apague-o depois.
- **Um método com visibilidade de pacote pode ser testado diretamente** quando é uma parte real com regra própria. O problema é testar detalhes, e não a visibilidade.
- **Um cálculo no valor esperado é aceitável para propriedades,** como "o total nunca é negativo". Ele não repete a fórmula.

## Lab

Neste lab você recebe `Membership`, `TaxCalculator` e `Receipt` **prontos e funcionando**. Não há código de produção para escrever: o seu trabalho é escrever testes que evitam, de propósito, três anti-padrões do artigo: testar estado privado, vazar conhecimento de domínio para o valor esperado do teste e depender direto do relógio do sistema. A ideia central é sentir que o jeito "óbvio" de escrever cada um desses testes é justamente o errado, e que o código de produção já foi desenhado para permitir o jeito certo.

**O cenário**

Três classes pequenas, cada uma ilustrando um dos anti-padrões.

- `Membership`: começa `STANDARD`. `upgrade()` muda para `PREMIUM`, e `discountRate()` devolve 0 ou 0.15 conforme o nível. O campo `level` é privado e SEM getter, de propósito. `renew(Clock)` grava `renewedAt` usando o relógio recebido por parâmetro (nada de `Clock.systemDefaultZone()` por dentro), e `getRenewedAt()` o devolve.
- `TaxCalculator`: cálculo puro, sem I/O, com taxa de 8% e arredondamento para 2 casas.
- `Receipt`: formata subtotal, imposto e total numa string, usando um `TaxCalculator`.
- `AntiPatternsTest`: três grupos `@Nested`, um por anti-padrão, cada um com um comentário explicando a armadilha.

**O que você vai fazer, passo a passo**

1. **Sem testar estado privado (TODO-00).** Em `WhenTestingUpgrade`, crie um `new Membership()` e confira `discountRate()` igual a `BigDecimal.ZERO`. Chame `upgrade()` e confira `discountRate()` igual a `new BigDecimal("0.15")`. Não adicione nem use getter para `level`: assertar pelo que um chamador de verdade observa mantém o teste vivo mesmo que a representação interna mude.
2. **Sem vazar conhecimento de domínio (TODO-01).** Em `WhenComputingTax`, adicione um `@CsvSource` com linhas `subtotal, expectedTax` calculadas à mão, cobrindo no mínimo 10.00, 25.50, 100.00 e 0.00. Nunca derive o esperado com `subtotal.multiply(RATE)` dentro do teste: isso copiaria a fórmula do `TaxCalculator` (e o bug dela, se houver) e o teste jamais o pegaria.
3. **Sem depender do relógio (TODO-02).** Em `WhenRenewing`, monte `Clock.fixed(Instant.parse("2020-01-01T00:00:00Z"), ZoneOffset.UTC)`, chame `membership.renew(fixedClock)` e confira que `getRenewedAt()` é exatamente esse `Instant`. Comparar com `Instant.now()` deixaria o teste não determinístico.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que cada um dos três testes seria mais fácil de escrever do jeito errado, e o que no código de produção (o getter ausente, a taxa isolada, o `Clock` por parâmetro) tornou o jeito certo possível.

**Desafios opcionais**

- **TODO-03:** teste `Receipt.summarize()` com um `TaxCalculator` real (sem mock, porque ele não tem I/O e dublá-lo só adicionaria indireção) e com a string esperada escrita à mão: `"Subtotal: 50.00, Tax: 4.00, Total: 54.00"`.

**Pré-requisitos:** fundamentos de JUnit 5 (`@Test`, `@Nested`, `@ParameterizedTest`) e ler `Membership`, `TaxCalculator` e `Receipt` em `src/main/java`, reparando quais campos têm getter e quais não.

**Como rodar:** clone o repositório, entre em `testing-concepts/unit-testing-anti-patterns` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/unit-testing-anti-patterns test`). Os métodos de teste começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 11 "Unit testing anti-patterns", pp. 259-273
- [java.time.Clock: Java SE Platform API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/time/Clock.html)
- [Mockito: CALLS_REAL_METHODS / mocking parcial](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html)
