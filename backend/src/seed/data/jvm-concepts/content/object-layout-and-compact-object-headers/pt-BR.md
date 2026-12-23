---
version: 1.0
updatedAt: 2026-12-23
title: Layout de Objetos e Compact Object Headers
summary: Quanto um objeto Java ocupa de verdade, o que mora no cabeçalho, como o alinhamento arredonda tudo para múltiplos de 8, e o que muda com os compact object headers, que viraram padrão no JDK 27.
---
## Objective

Saber o que um objeto Java realmente ocupa na memória: o cabeçalho que todo objeto carrega, como o alinhamento arredonda o tamanho para cima, e o que os compact object headers (padrão desde o JDK 27) mudam nessa conta.

## Use Cases

- Estimar a memória de um cache com milhões de entradas pequenas antes de construí-lo.
- Decidir se vale ligar `-XX:+UseCompactObjectHeaders` no JDK 25 ou 26, e o que esperar ao subir para o 27.
- Explicar por que acrescentar um `int` a uma classe às vezes não custa nada e às vezes custa 8 bytes por objeto.

## Deep Dive

### Cabeçalho, campos, preenchimento

Na JVM HotSpot de 64 bits, um objeto comum começa com um cabeçalho de 96 bits (12 bytes), dividido em duas palavras:

```
mark word      8 bytes   identity hash code, idade no GC, estado do lock
class word     4 bytes   ponteiro comprimido para a classe
campos         ...       reordenados pela JVM para desperdiçar menos espaço
preenchimento  0 a 7     até o próximo múltiplo de 8 bytes
```

Um array acrescenta 4 bytes para o comprimento. O tamanho de um objeto é, então, `cabeçalho + campos`, arredondado para cima até um múltiplo de 8. O arredondamento explica a maioria das surpresas: uma classe com um `int` ocupa 12 + 4 = 16 bytes, e uma com dois ocupa 12 + 8 = 20, que viram 24.

### Compact object headers: 8 bytes em vez de 12

O JEP 450 colocou o ponteiro da classe dentro da mark word. O ponteiro encolheu de 32 para 22 bits, e o cabeçalho inteiro passou a ter 64 bits. O recurso foi experimental no JDK 24, opção de produto no JDK 25 (JEP 519), e é o layout padrão desde o JDK 27 (JEP 534).

Bytes por objeto, medidos no JDK 25 alocando 100.000 de cada e lendo `ThreadMXBean.getCurrentThreadAllocatedBytes()`:

```
objeto                  padrão     -XX:+UseCompactObjectHeaders
new Object()            16         8
class { int }           16         16
class { long }          24         16
class { int, int }      24         16
class { int, int, int } 24         24
class { int, Object }   24         16
Integer                 16         16
Long                    24         16
byte[8]                 24         24
```

Duas coisas chamam atenção. A economia é de 8 bytes ou de nada, nunca dos 4 bytes que o cabeçalho perdeu, por causa do arredondamento. E alguns objetos muito comuns, como `Integer`, não encolhem.

### Por que 4 bytes importam

O JEP 450 relata que muitas aplicações têm objetos de 32 a 64 bytes em média, então só os cabeçalhos podem ocupar mais de 20% dos dados vivos, e que quem adotou cedo viu os dados vivos caírem tipicamente de 10% a 20%. O JEP 534 cita uma configuração do SPECjbb2015 com 22% menos heap e 8% menos tempo de CPU. Menos memória por objeto também significa mais objetos por linha de cache e menos coletas.

### Locks e hash codes também moram no cabeçalho

O cabeçalho não serve só ao coletor. Bacon e colegas mostraram em 1998 que poucos bits do cabeçalho bastam para travar um objeto que ninguém disputa ("thin locks"), deixando o monitor completo para o caso com contenção. O lightweight locking do HotSpot segue o mesmo princípio: dois bits de marcação dizem se o objeto está livre, travado de forma leve ou sob um monitor. O identity hash code também é guardado ali na primeira vez que você o pede, e é por isso que `System.identityHashCode` continua estável mesmo quando o coletor move o objeto.

## Trade-offs

- **Não adivinhe, meça**: o ganho de uma classe depende dos campos dela. Uma verificação rápida é rodar o mesmo programa duas vezes:

  ```
  java -XX:+UseCompactObjectHeaders Size
  java -XX:-UseCompactObjectHeaders Size
  ```
- **Existem limites**: o ponteiro de classe de 22 bits exige compressed class pointers, que o JEP descreve como suficientes para cerca de quatro milhões de classes. Com heap acima de 8 TB e um coletor diferente do ZGC, o JEP 450 desliga o recurso.
- **Ferramentas que assumem 12 bytes de cabeçalho passam a errar**: calculadoras de tamanho feitas à mão e código que lê campos por offsets fixos de `Unsafe` precisam de revisão antes de subir para o JDK 27.
- **Menos objetos vence objetos menores**: um `Long[]` com um milhão de valores distintos continua pagando por cada `Long`, e um `long[]` não paga por nenhum:

  ```java
  Long[] boxed = new Long[n];   // 4 bytes de referência + 24 (ou 16) por valor
  long[] plain = new long[n];   // 8 bytes por valor
  ```

## Documentation Links

- [JEP 450: Compact Object Headers (Experimental)](https://openjdk.org/jeps/450): doc
- [JEP 519: Compact Object Headers](https://openjdk.org/jeps/519): doc
- [JEP 534: Compact Object Headers by Default](https://openjdk.org/jeps/534): doc
- [Bacon, Konuru, Murthy, Serrano, *Thin Locks: Featherweight Synchronization for Java* (PLDI 1998)](https://doi.org/10.1145/277650.277734): paper
- [Aleksey Shipilëv, JVM Anatomy Quark #24: Object Alignment](https://shipilev.net/jvm/anatomy-quarks/24-object-alignment/): artigo
- Scott Oaks, *Java Performance*, 2ª edição (O'Reilly, 2020), capítulo 7 "Heap Memory Best Practices": livro
