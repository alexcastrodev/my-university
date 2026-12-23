---
version: 1.0
updatedAt: 2026-12-23
title: async-profiler e Flame Graphs
summary: Como achar onde um programa Java gasta CPU e aloca memória, ler um flame graph sem confundir largura com tempo, e por que um profiler que amostra em safepoints culpa o método errado, com o experimento do paper repetido no JDK 25.
---
## Objective

Descobrir onde um programa Java gasta CPU e aloca memória com o async-profiler, ler o resultado como flame graph, e entender por que um profiler de amostragem mais simples pode apontar o método errado.

## Use Cases

- Um endpoint limitado por CPU está lento e o código não dá pista de qual parte otimizar.
- O garbage collector roda demais e você quer os pontos do código que produzem o lixo.
- Dois profilers discordam sobre o método mais quente, e você precisa saber em qual acreditar.

## Deep Dive

### O perfil que culpa a linha errada

Em 2010, Mytkowicz, Diwan, Hauswirth e Sweeney compararam quatro profilers Java populares e viram que eles discordavam com frequência sobre o método mais quente. A causa era o lugar da amostra. Os quatro esperavam a thread chegar a um **yield point** (o HotSpot chama de *safepoint*), e o compilador pode deixar esses pontos fora de um loop curto que não aloca. A amostra cai, então, no que vier depois do loop.

O exemplo deles continua valendo no JDK 25. `hot` faz quase todo o trabalho, e `cold` não faz quase nada:

```java
static int hot(int seed) {                       // um loop contado curto, sobre 700 ints
    int h = seed;
    for (int i = 0; i < data.length; i++) h = h * 31 + (data[i] ^ (h >>> 7));
    return h;
}
static int cold(int x) { return x + 1; }
static void loop() { for (int i = 0; ; i++) { acc += hot(i); acc += cold(i); } }
```

Um amostrador caseiro que chama `thread.getStackTrace()` a cada 10 ms, contra o async-profiler no mesmo processo:

```
getStackTrace()   loop 500 de 500 amostras, hot 0
async-profiler    hot  99,60%
```

O `getStackTrace` para a thread em um safepoint, então cai na mesma armadilha. O async-profiler interrompe a thread com um sinal onde quer que ela esteja e pede ao HotSpot a pilha daquele instante.

### Tirando um perfil

```
asprof -d 30 -f cpu.html <pid>              # CPU, 30 segundos, flame graph interativo
asprof -d 30 -e alloc -f alloc.html <pid>   # quem aloca
asprof -d 30 -e lock -f lock.html <pid>     # quem espera por locks
```

Ele se conecta a um processo em execução, sem reiniciar. Para números de linha precisos, inicie a JVM com `-XX:+UnlockDiagnosticVMOptions -XX:+DebugNonSafepoints`.

### Lendo um flame graph

Brendan Gregg criou o flame graph para fazer milhares de pilhas caberem em uma tela. As regras são poucas:

- cada caixa é um método, e a caixa abaixo é quem o chamou;
- a **largura** é a fração das amostras em que o método estava na pilha;
- a ordem horizontal é alfabética. **Não é tempo**;
- uma caixa larga sem nada em cima é onde a CPU está de verdade. Uma caixa larga coberta por outras só as chamou.

Veja este método:

```java
static long handle(int i) {
    String n = normalize("order-" + i + "-pending");   // s.replaceAll("[^a-z]", "").toLowerCase()
    return score(n);
}
```

O perfil, em porcentagem de todas as amostras:

```
Hot.handle       96,9%   quase tudo passa por aqui, mas ele próprio não trabalha
  Hot.score      66,1%   topo plano: este é o trabalho real
  Hot.normalize  22,0%   coberto por muitas caixas finas de regex
```

`score` é o maior alvo. `normalize` é o caso interessante, porque nenhuma caixa dentro dele é larga: o custo se espalha por `Pattern.compile`, `Matcher.find` e outros. Só o pai mostra o total.

### Siga as alocações

O perfil `alloc` do mesmo programa explica o regex:

```
25,12%  boolean[]
21,52%  int[]
 7,74%  java.util.regex.Pattern
 6,93%  java.util.regex.Matcher
```

Um `Pattern` por chamada quer dizer que o `replaceAll` compila a expressão toda vez. Guardá-la em uma constante levou `normalize` de 158 para 107 ns e de 1112 para 312 bytes por chamada:

```java
private static final Pattern NOT_LETTER = Pattern.compile("[^a-z]");
static String normalize(String s) { return NOT_LETTER.matcher(s).replaceAll("").toLowerCase(); }
```

## Trade-offs

- **Um perfil de CPU não enxerga espera**: uma thread parada em uma query não usa CPU e some do gráfico. Para latência, use o modo wall-clock:

  ```
  asprof -d 30 -e wall -t -f wall.html <pid>
  ```
- **Produção exige permissões**: capturar pilhas do kernel no Linux pede `kernel.perf_event_paranoid=1` ou menor e `kernel.kptr_restrict=0`, e containers costumam ser mais restritos. Sem isso, você recebe só a parte Java.
- **Poucas amostras mentem**: o padrão é uma amostra a cada 10 ms de CPU, então um método que aparece em 3 de 600 amostras é ruído. Grave por mais tempo antes de tirar conclusões sobre caixas finas.
- **Não confie, verifique**: o paper chama um perfil de *actionable* quando otimizar o método apontado deixa o programa realmente mais rápido. Mude uma coisa e meça de novo.
- **O Java Flight Recorder continua sendo um bom padrão**: vem com o JDK e grava muito mais do que pilhas. O async-profiler acrescenta frames nativos e atribuição precisa, e consegue escrever o mesmo formato `.jfr`.

## Documentation Links

- [async-profiler](https://github.com/async-profiler/async-profiler): doc
- [async-profiler: modos de profiling](https://github.com/async-profiler/async-profiler/blob/master/docs/ProfilingModes.md): doc
- [Mytkowicz, Diwan, Hauswirth, Sweeney, *Evaluating the Accuracy of Java Profilers* (PLDI 2010)](https://plv.colorado.edu/papers/mytkowicz-pldi10.pdf): paper
- [Brendan Gregg, *The Flame Graph* (Communications of the ACM, 2016)](https://doi.org/10.1145/2909476): paper
- [Brendan Gregg: Flame Graphs](https://www.brendangregg.com/flamegraphs.html): artigo
