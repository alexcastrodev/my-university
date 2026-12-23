---
version: 1.0
updatedAt: 2026-12-23
title: Escape Analysis e Scalar Replacement: Quando o JIT Apaga a Alocação
summary: Como o compilador C2 descobre que um objeto nunca sai do método e o troca por variáveis locais, por que um único ramo raro traz a alocação de volta, e o que a partial escape analysis muda, com medições no JDK 21 e no 25.
---
## Objective

Entender como o compilador JIT decide que um objeto nunca precisa existir: o que significa "escapar", como o scalar replacement transforma um `new` em alguns registradores, e quais mudanças pequenas no código trazem a alocação de volta sem avisar.

## Use Cases

- Decidir se vale mesmo a pena remover na mão um record pequeno, um `Optional` ou um `Integer` encaixotado em um método quente.
- Explicar por que um perfil de alocação não mostra nada em um método cheio de `new`, ou mostra muito em um que parece inofensivo.
- Ler resultados de benchmark: um loop que mede 0 byte por chamada está medindo o otimizador, não o alocador.

## Deep Dive

### O que significa um objeto escapar

Um objeto **escapa** quando algo fora do método compilado (ou fora da thread) poderia enxergá-lo: ele é guardado em um campo estático ou em outro objeto que escapa, é retornado, ou é passado para um método que o compilador não consegue examinar. Choi e colegas descreveram a análise para Java em 1999, com dois ganhos: um objeto que nunca sai do método não precisa do heap, e um objeto que nunca sai da thread não precisa do lock.

O compilador C2 do HotSpot usa o primeiro resultado para fazer **scalar replacement**. Ele não move o objeto para a pilha: apaga o objeto e mantém os campos como valores locais separados.

```java
record Point(int x, int y) { int sum() { return x + y; } }

static int local(int i) {
    return new Point(i, i + 1).sum();   // depois do C2: i + (i + 1), sem objeto nenhum
}
```

### Medindo

O `ThreadMXBean` conta os bytes que a thread atual aloca, e isso basta para ver a otimização acontecer:

```java
var threads = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
long before = threads.getCurrentThreadAllocatedBytes();
for (int i = 1; i <= 10_000_000; i++) acc += local(i);
System.out.println((threads.getCurrentThreadAllocatedBytes() - before) / 1e7);
```

Medido no JDK 25 (arm64), depois do warm-up, com e sem `-XX:-DoEscapeAnalysis`:

```
método                                          padrão      análise desligada
local     objeto usado só aqui                  0 byte      24 bytes por chamada
passed    objeto dado a uma chamada com inline  0 byte      (não medido)
sync      synchronized em um objeto local       0 byte      (não medido)
escapes   objeto guardado em campo estático     24 bytes    24 bytes por chamada
```

### Um ramo raro basta para perder a otimização

A análise do C2 não acompanha o fluxo de controle. Ela pergunta "este objeto escapa em algum ponto do método?", então um ramo que roda uma vez a cada 1024 chamadas pesa tanto quanto um que roda sempre:

```java
static int rare(int i) {
    Point p = new Point(i, i + 1);
    if ((i & 1023) == 0) sink = p;      // escapa aqui, quase nunca
    return p.sum();
}
// 24 bytes em toda chamada, não em 1 chamada a cada 1024
```

Copiar o objeto dentro do ramo dá ao compilador o que ele precisa. O original nunca escapa, e só a cópia é alocada:

```java
static int rareCopy(int i) {
    Point p = new Point(i, i + 1);
    if ((i & 1023) == 0) sink = new Point(p.x(), p.y());
    return p.sum();
}
// 0,02 byte por chamada em média: 24 bytes, uma vez a cada 1024 chamadas
```

Esse é o problema que Stadler, Würthinger e Mössenböck atacaram em 2014 com a **partial escape analysis**: a decisão é tomada por ramo, e o objeto só é criado no caminho em que escapa. Eles a construíram no compilador Graal e relataram até 58,5% menos memória alocada e até 33% mais desempenho, os dois no mesmo benchmark (factorie, do ScalaDaCapo). Na suíte DaCapo a média foi bem menor, 2,2%, então o ganho depende de quanto o código se apoia em pequenas abstrações.

### Merges: um caso que os JDKs mais novos resolveram

Até o JDK 21, escolher entre dois objetos também derrotava o C2, porque depois do `if` o compilador já não sabia qual alocação estava olhando:

```java
static int merge(int i) {
    Point p = (i & 1) == 0 ? new Point(i, 1) : new Point(1, i);
    return p.sum();
}
// JDK 21: 24 bytes por chamada      JDK 24 e 25: 0 byte
```

A mudança por trás disso (JDK-8287061) saiu no JDK 22.

## Trade-offs

- **Depende de inlining**: se o método chamado não sofre inline, o objeto precisa existir para ser passado. O mesmo método vai de 0 para 24 bytes por chamada quando o inline é proibido:

  ```
  java -XX:CompileCommand=dontinline,Demo::read Demo    # passed: 24 bytes por chamada
  ```
- **Um índice que o compilador não resolve mantém o array vivo**: o scalar replacement precisa saber qual elemento cada acesso toca.

  ```java
  int[] t = new int[8];
  t[i & 7] = i;        // índice desconhecido: o array de 48 bytes é alocado de verdade
  return t[3];
  ```
- **Só existe em código otimizado**: o interpretador e o C1 alocam normalmente, então um caminho frio ou os primeiros segundos de um serviço pagam o preço cheio.
- **É uma otimização, não uma garantia**: nenhuma mensagem do compilador avisa que ela parou de funcionar. Se um caminho quente depende dela, acompanhe a alocação com um profiler em vez de confiar no código-fonte.
- **Contorcer o código por causa dela raramente compensa**: alocar na young generation é barato. Escreva primeiro a versão clara, e só reestruture um método que um perfil de alocação apontar.

## Documentation Links

- [Choi, Gupta, Serrano, Sreedhar, Midkiff, *Escape Analysis for Java* (OOPSLA 1999)](https://doi.org/10.1145/320384.320386): paper
- [Stadler, Würthinger, Mössenböck, *Partial Escape Analysis and Scalar Replacement for Java* (CGO 2014)](https://ssw.jku.at/Research/Papers/Stadler14/Stadler2014-CGO-PEA.pdf): paper
- [Aleksey Shipilëv, JVM Anatomy Quark #18: Scalar Replacement](https://shipilev.net/jvm/anatomy-quarks/18-scalar-replacement/): artigo
- [JDK-8287061: objetos com scalar replacement em merges de alocação](https://bugs.openjdk.org/browse/JDK-8287061): issue
