---
version: 1.0
updatedAt: 2026-12-23
title: "Testando código concorrente com Lincheck"
summary: "Uma condição de corrida que aparece de 0 a 3 vezes em 20 mil execuções, encontrada em 1 segundo com a sequência exata de passos que a causa."
---
## Objective

Testar código usado por várias threads sem depender da sorte. Uma condição de corrida pode aparecer uma vez em 20 mil execuções. O Lincheck controla a ordem em que as threads avançam, procura a ordem que quebra o código, e a mostra passo a passo.

## Use Cases

- Duas compras ao mesmo tempo vendem a mesma última unidade.
- Um defeito de concorrência aparece em produção e ninguém consegue reproduzir.
- Provar que a correção de uma corrida funciona, e não só que ela "parou de acontecer".

## Deep Dive

### Uma corrida que se esconde bem

```java
public class Stock {
    private final ConcurrentHashMap<String, Integer> items = new ConcurrentHashMap<>();

    public boolean take(String sku) {
        int left = items.getOrDefault(sku, 0);
        if (left == 0) return false;
        items.put(sku, left - 1);
        return true;
    }
}
```

Cada operação do mapa é segura. A **sequência** não é: entre o `getOrDefault` e o `put`, outra thread pode ler o mesmo valor.

### O teste comum quase sempre passa

Um teste com uma unidade em estoque e duas threads, repetido 20 mil vezes, em quatro execuções:

| Execução | Falhas em 20.000 |
|---|---|
| 1 | 3 |
| 2 | 1 |
| 3 | **0** |
| 4 | 1 |

Ele levou quase 3 segundos em cada vez, e em uma delas aprovou o código errado. Em um pipeline, isso vira um teste que "falha às vezes", e alguém acaba desligando.

### O mesmo teste com Lincheck

```java
@Test
void oneUnitIsSoldOnce() {
    Lincheck.runConcurrentTest(() -> {
        var stock = new Stock();
        stock.add("a", 1);
        var sold = new AtomicInteger();
        Runnable buy = () -> { if (stock.take("a")) sold.incrementAndGet(); };
        var t1 = new Thread(buy);
        var t2 = new Thread(buy);
        t1.start(); t2.start();
        join(t1); join(t2);              // join() sem a exceção verificada
        assertEquals(1, sold.get());
    });
}
```

Em 1 segundo ele achou a falha e imprimiu a ordem que a causa. Em resumo:

```
expected: <1> but was: <2>
The following interleaving leads to the error:

Thread 1                                    Thread 2
items.getOrDefault("a", 0): 1
items.put("a", 0): 1
  switch
                                            items.getOrDefault("a", 0): 1
                                            items.put("a", 0)
```

A thread 1 parou no meio do `put`, e a thread 2 ainda leu 1. Já não é um palpite: é uma sequência para ler.

### A correção

```java
public boolean take(String sku) {
    boolean[] ok = {false};
    items.computeIfPresent(sku, (k, left) -> {
        ok[0] = left > 0;
        return left > 0 ? left - 1 : left;
    });
    return ok[0];
}
```

`computeIfPresent` lê e grava em uma só operação atômica para aquela chave. O mesmo teste passou em 0,9 segundo.

### Como funciona

O Lincheck instrumenta o código e controla qual thread roda em cada acesso à memória compartilhada. Em vez de esperar o sistema operacional produzir uma ordem ruim, ele experimenta ordens diferentes, até um limite. Essa técnica se chama **bounded model checking** (verificação de modelos com limite). Segundo o paper, a ferramenta encontrou defeitos novos em bibliotecas conhecidas, inclusive uma corrida na própria biblioteca padrão do Java.

### Configuração

```xml
<dependency>
  <groupId>org.jetbrains.lincheck</groupId>
  <artifactId>lincheck</artifactId>
  <version>4.0</version>
  <scope>test</scope>
</dependency>
```

No JDK 21 ou mais novo, acrescente `-XX:+EnableDynamicAgentLoading` à JVM dos testes, porque a ferramenta instala um agente durante a execução. O pacote mudou na versão 3: exemplos antigos usam `org.jetbrains.kotlinx.lincheck`.

### E o jcstress?

É a ferramenta do OpenJDK para o nível mais baixo: `volatile`, reordenação, visibilidade. Use se você escreve a sua própria estrutura sem travas. Para código de aplicação, o Lincheck é mais simples e mostra o caminho até a falha.

## Trade-offs

- **É para pedaços pequenos.** Duas ou três threads e poucas operações. A quantidade de ordens cresce muito rápido.
- **O código precisa ser determinístico fora as threads.** Hora, números aleatórios e rede dentro do teste atrapalham.
- **Passar não é uma prova.** A busca tem um limite. É muito mais forte que um laço, mas não cobre toda ordem possível.
- **Ele não enxerga o banco.** Uma corrida entre duas transações se resolve com isolamento, travas ou restrições (veja `postgresql-mvcc-vacuum-and-isolation-levels`).
- **Não compartilhar é mais barato que testar.** Objetos imutáveis e uma só thread responsável por cada dado evitam o problema.

## Documentation Links

- [Lincheck: repository and documentation](https://github.com/JetBrains/lincheck) - doc
- [Java SE 25: ConcurrentHashMap](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html) - doc
- [jcstress: Java Concurrency Stress tests](https://github.com/openjdk/jcstress) - doc
- [Koval et al., "Lincheck: A Practical Framework for Testing Concurrent Data Structures on JVM", CAV 2023](https://doi.org/10.1007/978-3-031-37706-8_8) - paper
