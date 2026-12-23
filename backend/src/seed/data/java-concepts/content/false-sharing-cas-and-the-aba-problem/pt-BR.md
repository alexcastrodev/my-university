---
version: 1.0
updatedAt: 2026-12-23
title: "False sharing, CAS e o problema ABA"
summary: "Três custos do código sem travas que não aparecem no código-fonte: variáveis vizinhas que se atrapalham (17 vezes mais lento em um array), o CAS que falha e repete, e o CAS que dá certo quando não devia."
---
## Objective

Entender três custos do código sem travas que não aparecem no código-fonte: duas variáveis independentes que se atrasam (**false sharing**), o compare-and-set que precisa ser repetido (**CAS sob disputa**), e o compare-and-set que dá certo quando devia falhar (**o problema ABA**).

## Use Cases

- Um algoritmo com várias threads fica mais lento quando você acrescenta threads, e não há nenhuma trava nele.
- Escolher entre `AtomicLong` e `LongAdder` para uma métrica.
- Revisar uma estrutura sem travas, ou uma que reaproveita objetos.

## Deep Dive

### False sharing: vizinhos que se atrapalham

O processador não move uma variável por vez entre a memória e o cache. Ele move uma **linha de cache**, de 64 bytes no x86 e 128 nos processadores da Apple. Se duas variáveis estão na mesma linha, e cada thread escreve em uma delas, a linha viaja de núcleo em núcleo a cada escrita, embora nenhum dado seja compartilhado.

```java
class Near {
    volatile long a;    // só a thread 1 escreve
    volatile long b;    // só a thread 2 escreve
}
```

20 milhões de escritas por thread, em um Apple M4 Max com JDK 25:

| Caso | Tempo |
|---|---|
| uma thread sozinha | 5 ms |
| duas threads, `a` e `b` lado a lado | **20 ms** |
| duas threads, `a` e `b` afastados | 5 ms |

Em um array de contadores, um por thread, é pior. Quatro threads, 10 milhões de escritas cada:

| Distância entre os contadores | Tempo |
|---|---|
| 8 bytes (lado a lado) | **206 ms** |
| 128 bytes | 12 ms |

O costumeiro "uma posição do array por thread, então não há disputa" é exatamente o caso ruim.

### Como separar

O mais simples é **não escrever em memória compartilhada dentro do laço**. Acumule em uma variável local e grave uma vez no fim:

```java
long sum = 0;
for (var order : part) sum += order.total();
results[id] = sum;                  // uma escrita por thread
```

Se a thread precisa publicar o tempo todo, deixe espaço entre os valores. Em um array, multiplique o índice:

```java
static final int STRIDE = 16;       // 16 longs = 128 bytes
counters.incrementAndGet(id * STRIDE);
```

O JDK tem a anotação `@Contended`, que faz isso para campos. Mas, fora do próprio JDK, ela precisa de duas opções, e sem a segunda é **ignorada em silêncio**:

| Opções | Tempo de duas threads |
|---|---|
| só `--add-exports java.base/jdk.internal.vm.annotation=ALL-UNNAMED` | 17 ms (ignorada) |
| a mesma, e `-XX:-RestrictContended` | 5 ms |

Como é uma API interna, prefira as classes prontas: o `LongAdder` já a usa por dentro.

### CAS: a tentativa tem preço

`compareAndSet(esperado, novo)` só grava se o valor ainda for o esperado. Se outra thread chegou antes, é preciso ler de novo e repetir:

```java
long old;
do {
    old = value.get();
} while (!value.compareAndSet(old, old + 1));
```

4 milhões de somas, divididas entre as threads:

| Threads | Laço com CAS | Falhas por soma | `AtomicLong` | `LongAdder` |
|---|---|---|---|---|
| 1 | 16 ms | 0 | 7 ms | 19 ms |
| 2 | 60 ms | 0,22 | 14 ms | 10 ms |
| 4 | 143 ms | 0,65 | 26 ms | 5 ms |
| 8 | **233 ms** | **1,39** | 48 ms | **2 ms** |

O trabalho total é o mesmo em todas as linhas. Com 8 threads, cada soma do laço falha 1,39 vez em média, e ele leva 15 vezes mais tempo que com uma thread.

- `incrementAndGet` é mais rápido que o laço porque usa uma só instrução do processador para a soma.
- O `LongAdder` divide o valor entre várias células, longe umas das outras, e as soma na leitura. Ele fica **mais rápido** com mais threads.

Use `LongAdder` para métricas que muitos escrevem e poucos leem. Use `AtomicLong` quando você precisa do valor exato no momento da mudança, como em um número de sequência.

### O problema ABA

O CAS pergunta "o valor ainda é A?". Ele não pergunta "nada aconteceu?". O valor pode ter ido de A para B e voltado para A.

Tome uma pilha em que cada nó aponta para o próximo: `1 -> 2 -> 3`.

1. A thread lenta vai tirar o nó 1. Ela lê `topo = 1` e `próximo = 2`, e pausa.
2. Outra thread tira 1 e 2, e devolve **o mesmo nó 1**. A pilha é `1 -> 3`.
3. A thread lenta acorda e roda `compareAndSet(1, 2)`. O topo é 1, então **dá certo**.

```
pilha: 1 2 3
outra thread tira 1 e 2, devolve o mesmo nó 1: 1 3
CAS da thread lenta: true
depois: 2 3        <- o 2 já tinha saído
```

O nó 2 está de volta na pilha, embora outra pessoa já o esteja usando.

### Por que é raro em Java

Se cada `push` cria **um nó novo**, o problema não acontece. Enquanto a thread lenta guarda uma referência ao nó 1, o coletor de lixo não reaproveita aquela memória, então nenhum outro nó pode ser "igual" a ele. Com 4 threads e 200 rodadas de 8 mil inserções, uma pilha simples assim teve 0 erros.

O problema volta quando **você** reaproveita:

- um pool de objetos ou de nós;
- um índice de array no lugar de uma referência;
- um número ou estado que volta a um valor anterior.

Nesses casos, guarde uma versão junto com o valor:

```java
var top = new AtomicStampedReference<Node>(first, 0);

int[] stamp = new int[1];
Node old = top.get(stamp);
top.compareAndSet(old, old.next, stamp[0], stamp[0] + 1);
```

Repetindo o caso acima com a versão, o CAS da thread lenta devolve `false`. É a mesma ideia da coluna `version` do bloqueio otimista em um banco, que também existe porque "o valor é o mesmo" não quer dizer "ninguém mexeu".

### Como achar esses problemas

- **False sharing** não aparece em um perfil comum: parece código lento. Suspeite quando o tempo piora com mais threads e não há trava. No Linux, `perf c2c` mostra as linhas em disputa.
- **ABA** praticamente não aparece em testes com repetição. Use uma ferramenta que controla a ordem das threads, como o Lincheck.

## Trade-offs

- **O espaçamento desperdiça cache.** 128 bytes para um contador de 8 é bom para 16 contadores, e péssimo para um milhão.
- **O `LongAdder` abre mão da precisão durante a contagem.** `sum()` não é uma foto instantânea enquanto outros escrevem.
- **Sem travas não é sinônimo de mais rápido.** Sob muita disputa, um laço que falha repete trabalho. Muitas vezes a solução é disputar menos, não trocar o mecanismo (veja `reducing-lock-contention`).
- **O `AtomicStampedReference` aloca.** Ele cria um objeto por mudança. Para um valor pequeno, um `record` com valor e versão em um `AtomicReference` tem custo parecido e é mais fácil de ler.
- **Os números dependem da máquina.** Outro processador terá outros. Para uma decisão, meça com JMH no hardware de produção.
- **Não escreva a sua própria estrutura.** O `ConcurrentLinkedQueue` já implementa a fila de Michael e Scott, com anos de correções.

## Documentation Links

- [Java SE 25: AtomicStampedReference](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/AtomicStampedReference.html) - doc
- [Java SE 25: LongAdder](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html) - doc
- [JEP 142: Reduce Cache Contention on Specified Fields](https://openjdk.org/jeps/142) - doc
- [Michael e Scott, "Simple, Fast, and Practical Non-Blocking and Blocking Concurrent Queue Algorithms", PODC 1996](https://doi.org/10.1145/248052.248106) - paper
