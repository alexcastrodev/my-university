---
version: 1.1
updatedAt: 2026-12-23
title: A Classe PriorityQueue
summary: Como o PriorityQueue ordena elementos por comparator em vez da ordem de inserção, via um heap, e por que iterar sobre ele não visita os elementos em ordem de prioridade da forma como poll() repetido faz.
---
## Objective

Entender `PriorityQueue`, a implementação de `Queue` que ordena seus elementos por um comparator (ou ordenação natural) em vez da ordem de inserção — a cabeça é sempre o menor elemento por essa ordenação, apoiada internamente em um heap em vez de uma estrutura totalmente ordenada.

## Use Cases

- Agendar trabalho por prioridade — filas de tarefas, simulação de eventos, ou algoritmos de grafo como o caminho mais curto de Dijkstra.
- Recuperar repetidamente o menor elemento (ou, com um `Comparator` invertido, o maior) de forma eficiente.
- Computações de "top-k" em streaming, onde só o extremo atual importa, não uma lista totalmente ordenada.
- Plugar uma ordenação customizada em código escrito contra a interface genérica `Queue`.

## Deep Dive

### PriorityQueue estende AbstractQueue

```java
class PriorityQueue<E>
```

Sete construtores:

```java
PriorityQueue<Integer> a = new PriorityQueue<>();                              // capacity 11, natural ordering
PriorityQueue<Integer> b = new PriorityQueue<>(50);                            // capacity 50, natural ordering
PriorityQueue<Integer> c = new PriorityQueue<>(Comparator.reverseOrder());     // max-heap via custom comparator
PriorityQueue<Integer> d = new PriorityQueue<>(50, Comparator.reverseOrder()); // capacity + comparator
PriorityQueue<Integer> e = new PriorityQueue<>(List.of(3, 1, 2));              // from a Collection
```

A capacidade cresce automaticamente conforme elementos são adicionados, assim como em `ArrayList`.

```mermaid
classDiagram
    class Collection { <<interface>> }
    class Queue { <<interface>> }
    class AbstractQueue { <<abstract>> }
    class PriorityQueue
    Collection <|-- Queue
    Queue <|.. AbstractQueue
    AbstractQueue <|-- PriorityQueue
```

### Ordenação padrão: um min-heap

Sem um `Comparator` explícito, a ordenação natural dos elementos se aplica, então o menor elemento está sempre na cabeça:

```java
PriorityQueue<Integer> pq = new PriorityQueue<>(List.of(5, 1, 3, 2, 4));
pq.poll(); // 1 — smallest first
pq.poll(); // 2
```

Um `Comparator` inverte ou substitui essa ordenação por completo — ex.: `Comparator.reverseOrder()` a transforma em um max-heap. `comparator()` retorna o comparator em uso, ou `null` se a ordenação natural se aplica.

### Veja acontecendo: poll() drenando em ordem de prioridade

Os mesmos cinco elementos de acima, na mesma ordem de chegada — isso mostra a ordem em que chamadas repetidas de `poll()` os devolvem, não o layout real do array interno do heap (que a próxima seção cobre):

```viz
type: formula
capacity = count
slot = rank(item)
---
5
1
3
2
4
```

### A ordem de iteração não é a ordem de prioridade

```java
PriorityQueue<Integer> pq = new PriorityQueue<>(List.of(5, 1, 3, 2, 4));
for (int x : pq) {
    System.out.print(x + " "); // NOT guaranteed to print 1 2 3 4 5
}
```

Para recuperar elementos em ordem de prioridade, chamadas repetidas de `poll()` (ou `remove()`) são necessárias — o `Iterator` percorre o array interno do heap na ordem em que ele está disposto, não em ordem de prioridade.

## Trade-offs

- **Um bug comum: iterar sobre a fila com um `for`-each esperando saída ordenada** — só `poll()`/`peek()` respeitam a ordenação; `Iterator` não:

  ```java
  PriorityQueue<Integer> pq = new PriorityQueue<>(List.of(3, 1, 2));
  List<Integer> viaIterator = new ArrayList<>(pq);        // heap order, unsorted
  List<Integer> viaPoll = new ArrayList<>();
  while (!pq.isEmpty()) viaPoll.add(pq.poll());            // [1, 2, 3] — actually sorted
  ```
- **`offer` e `poll` são O(log n), `peek` é O(1), e `remove(Object)` e `contains` são O(n).** O heap só garante que a cabeça é o menor. Para achar qualquer outro elemento, ele precisa olhar um por um.
- **Empates não saem na ordem de chegada.** Pus cinco tarefas com a mesma prioridade, de `a` a `e`, e elas saíram como `a, e, d, c, b`. Se a ordem importa, acrescente um número de sequência para desempatar:

  ```java
  record Task(String name, int priority, long seq) {}
  Comparator.comparingInt(Task::priority).thenComparingLong(Task::seq);
  ```
- **Mudar a prioridade de um elemento que já está na fila não o move.** Pus 1, 2 e 3, mudei o terceiro para 0, e o `poll()` ainda devolveu o 1. Remova, mude e adicione de novo, ou use elementos imutáveis.
- **Os elementos precisam ser comparáveis, ou você precisa fornecer um `Comparator`.** O compilador não verifica: o primeiro `add` de um objeto que não é `Comparable` lança `ClassCastException`.
- **Elementos `null` são rejeitados de imediato** (`NullPointerException`), pelo mesmo motivo que `Queue` proíbe `null` em outros lugares: `null` dobra como sentinela de fila-vazia para `peek()`/`poll()`.

## Lab

Neste lab você recebe o record `Task` e a classe `TaskScheduler`, que já cria uma `PriorityQueue<Task>` ordenada por prioridade, e implementa submeter, pegar e espiar tarefas. A ideia central é entender que a `PriorityQueue` ordena por um `Comparator`, e não pela ordem de inserção, e que a única forma confiável de ler os elementos nessa ordem é chamar `poll()` repetidamente, nunca iterar.

**O cenário**

Um agendador recebe tarefas com nome e prioridade, e deve entregar sempre a mais urgente. Número de prioridade MENOR significa mais urgente.

- `Task.java`: um record com `name` e `priority`. Já pronto.
- `TaskScheduler.java`: guarda uma `PriorityQueue<Task>` criada com `Comparator.comparingInt(Task::priority)`, ou seja, um min-heap pelo número de prioridade. Os métodos são seus.

**O que você vai fazer, passo a passo**

1. **Submeter (TODO-00).** Em `submit()`, crie uma `Task` com o nome e a prioridade e coloque na fila. A ordem de chegada não importa, quem decide é o comparator.
2. **Pegar a próxima (TODO-01).** Em `takeNext()`, remova e devolva a tarefa mais urgente, ou `null` quando não restar nenhuma. Pense qual operação da fila devolve `null` em vez de lançar exceção.
3. **Espiar a próxima (TODO-02).** Em `peekNext()`, devolva a mais urgente SEM removê-la, ou `null` se estiver vazia.

**Como saber que terminou**

`mvn test` fica todo verde. Você deve conseguir explicar por que submeter prioridades fora de ordem ainda faz `takeNext()` entregar sempre a menor, e por que um `for` sobre a fila não garante essa ordem.

**Desafios opcionais**

- **TODO-03:** implemente `drainInPriorityOrder()`, devolvendo uma `List<Task>` com todas as tarefas restantes em ordem crescente de prioridade e deixando o agendador vazio. Faça `poll()` repetido até acabar. Copiar o iterador da fila para uma lista NÃO dá a ordem de prioridade.

**Pré-requisitos:** sintaxe básica de Java, `Comparator` e `Queue`.

**Como rodar:** clone o repositório, entre em `java-concepts/priority-queue` e rode `mvn test` (ou, da raiz, `mvn -pl java-concepts/priority-queue test`). Os métodos pendentes lançam `UnsupportedOperationException("Not implemented yet.")` com um comentário `TODO-NN`, então os testes vermelhos são o seu checklist.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, pp. 593–594 — book
- [PriorityQueue — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/PriorityQueue.html) — doc
- [Queue — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Queue.html) — doc
