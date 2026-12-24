---
version: 1.2
updatedAt: 2026-12-24
summary: "Criar 10 GB de lixo custou só 5 ms ao coletor. O custo do coletor de lixo vem do que fica vivo, e não do que morre. Como isso funciona, e por que mais memória significa menos CPU."
title: Coletores de Lixo que Movem Objetos e o Trade-off entre RAM e CPU
---
## Objective

Parece que, quanto mais lixo um programa cria, mais trabalho o **coletor de lixo** tem. Criei 10 GB de lixo, sempre com 1,6 GB de heap, mudando só quantos dados ficavam **em uso**:

| Dados em uso | Tempo no coletor |
|---|---|
| Quase nada | **5 ms** |
| 100 MB | 31 ms |
| 400 MB | 45 ms |
| 800 MB | **397 ms** |

O lixo foi o mesmo em todos. O que fez o custo crescer foi o que ficou **vivo**.

Esta lição explica por quê, e o que isso muda no jeito de escrever e de configurar uma aplicação.

## Use Cases

- Entender por que a CPU do coletor subiu.
- Decidir se vale a pena reaproveitar objetos.
- Decidir o tamanho de um cache em memória.

## Deep Dive

Rodei com Java 25, em 4 CPUs, com o coletor Parallel.

### O coletor não coleta lixo

Ele faz o contrário: procura o que está **em uso**, e leva para um canto. O resto vira espaço livre, sem que ninguém olhe para ele:

```viz
type: moves
mark 0 | A está em uso: fica onde está.
mark 2 | B está em uso. Os x são lixo: ninguém olha para eles.
swap 1 2 | Leve B para junto de A.
mark 5 | C está em uso.
swap 2 5 | Leve C para junto de B. Tudo depois dele é espaço livre.
---
A
x
B
x
x
C
-
-
```

É por isso que um objeto que morre cedo custa quase nada. E criar um também é barato: é pegar a próxima posição livre.

### O custo, em uma frase

> Cada coleta custa conforme o que está vivo. O número de coletas depende de quanto espaço sobra.

Então há três jeitos de gastar menos CPU com isso:

| Jeito | Efeito |
|---|---|
| Mais heap | Menos coletas |
| Criar menos objetos | Menos coletas |
| Guardar menos dados | Cada coleta fica mais barata |

O primeiro é só uma configuração. Veja [como escolher o tamanho](heap-sizing-economics).

### Jovem e velho

Percorrer 10 GB de cache a cada coleta seria lento demais. Por isso os coletores dividem o heap:

- **Jovem**: onde os objetos nascem. É coletado o tempo todo, e quase tudo ali já está morto.
- **Velho**: para onde vão os que sobreviveram. É coletado raramente.

Isso funciona porque a maioria dos objetos vive muito pouco: um texto montado para responder a uma requisição, por exemplo, logo depois não serve mais.

### O que é caro de verdade

Os objetos que vivem um **tempo médio**: o bastante para chegar à área velha, e aí morrer. Exemplos: um cache que muda o tempo todo, ou uma lista de um milhão de linhas montada para um relatório. Se a CPU do coletor está alta, procure por eles primeiro.

### E as linguagens sem coletor?

| | Memória usada | Custo |
|---|---|---|
| Liberar à mão, ou contar referências | Só o necessário | A **cada objeto** |
| Coletor que move, como no Java | O necessário, mais o espaço que sobra | A cada **coleta**, conforme o que está vivo |

Nenhum é melhor em tudo. O Java usa mais memória para gastar menos CPU por objeto.

## Trade-offs

- **Reaproveitar objetos "para ajudar o coletor" costuma piorar**: eles ficam velhos e vivem mais. Vale a pena para coisas caras, como conexões e buffers grandes.
- **Um cache enorme no heap tem custo**: ele inteiro está vivo. Pense em deixá-lo em um serviço separado.
- **Pausa é outro assunto**: esta lição é sobre a CPU total. Para o tempo em que a aplicação para, veja [como escolher um coletor](choosing-a-garbage-collector).
- **Sem medir, é chute**: o [log do GC](reading-gc-logs-and-safepoint-pauses) diz quanto custa no seu caso.

## Documentation Links

- [HotSpot Virtual Machine Garbage Collection Tuning Guide — Java SE 25](https://docs.oracle.com/en/java/javase/25/gctuning/introduction-garbage-collection-tuning.html) — doc
- [JEP 439: Generational ZGC](https://openjdk.org/jeps/439) — doc
- [Andrew W. Appel, "Garbage Collection Can Be Faster Than Stack Allocation", Information Processing Letters 25(4), 1987](https://www.cs.princeton.edu/~appel/papers/45.pdf) — doc
