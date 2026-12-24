---
version: 1.1
updatedAt: 2026-12-24
title: Compilação JIT e Tiered Compilation: C1, C2 e Warm-Up
summary: Por que um programa Java começa lento e fica 20 vezes mais rápido sozinho, como ver a compilação e o que isso muda depois de um deploy.
---
## Objective

Um programa Java começa lento e fica rápido sozinho. A JVM primeiro interpreta o código e depois compila as partes que mais rodam. Esta lição mostra isso acontecendo, com números, e o que muda no seu dia a dia.

## Use Cases

- Explicar por que os primeiros pedidos depois de um deploy são lentos.
- Evitar medir o desempenho do jeito errado.
- Entender por que um código ficou mais lento depois de uma mudança que parece inocente.

## Deep Dive

Rodei tudo com o JDK 25, em um computador com 14 núcleos.

### Veja acontecer

Chamei uma função pequena 100.000 vezes por rodada:

| Rodada | Tempo |
|---|---|
| 1 | 1.107 µs |
| 2 | 669 µs |
| 5 | 170 µs |
| 20 ou mais | 55 µs |

O mesmo código ficou **20 vezes** mais rápido. Com a compilação desligada (`-Xint`), todas as rodadas levaram cerca de 1.700 µs.

### As etapas

1. **Interpretador:** executa o bytecode uma instrução por vez. Começa na hora.
2. **C1:** compila rápido, com poucas melhorias, e conta como o código é usado.
3. **C2:** compila devagar, com muitas melhorias, com base no que foi contado.

Só o que roda muito é compilado. O resto não vale o custo. Para ver, use `-XX:+PrintCompilation`:

```
12    8       3       Jit::price (20 bytes)
12    9       4       Jit::price (20 bytes)
12    8       3       Jit::price (20 bytes)   made not entrant: not used
```

A terceira coluna é o nível: 3 é o C1, 4 é o C2. A última linha não é um erro: a versão do C1 foi descartada porque uma melhor está pronta.

### O C2 aposta, e pode perder

Somei a área de 1.000 formas:

| Lista | Tempo por soma |
|---|---|
| só quadrados | 644 ns |
| quadrados, círculos e triângulos | 1.490 ns |
| só quadrados, **depois** de ver os três tipos | 1.426 ns |

Enquanto havia um tipo só, o C2 apostou nele e colocou o cálculo direto no lugar da chamada. Quando outro tipo apareceu, ele descartou essa versão (`made not entrant: uncommon trap`) e fez uma mais geral. A versão rápida não voltou.

Não evite interfaces por causa disso. Só importa em laços que rodam milhões de vezes.

### O que isso muda para você

- **Depois de um deploy,** os primeiros pedidos são mais lentos. Faça algumas chamadas antes de receber usuários reais e libere o tráfego aos poucos.
- **Em um container com pouca CPU,** a compilação disputa com o seu código, e o período lento dura mais.
- **Ao medir,** descarte as primeiras rodadas. Melhor: use o JMH (veja `microbenchmarking-and-jmh`).
- **Em um comando que dura um segundo,** quase tudo roda interpretado.

## Trade-offs

- **Não mude as opções de compilação sem medir.** O padrão é bom para quase tudo.
- **O `-XX:TieredStopAtLevel=1`** usa só o C1. Começa bem e usa menos memória, mas um código pesado não chega à velocidade máxima. Pode servir para comandos curtos.
- **Métodos pequenos ajudam.** O compilador os coloca dentro de quem os chama, o que permite mais melhorias.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 4 "Working with the JIT Compiler", pp. 89-120 — book
- [JEP 410: Remove the Experimental AOT and JIT Compiler](https://openjdk.org/jeps/410) — doc
- [GraalVM Native Image Reference](https://www.graalvm.org/latest/reference-manual/native-image/) — doc
- [Spring Boot: Ahead-of-Time Processing](https://docs.spring.io/spring-boot/reference/packaging/native-image/introducing-graalvm-native-images.html) — doc
