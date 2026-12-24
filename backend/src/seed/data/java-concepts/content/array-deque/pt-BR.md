---
version: 1.1
updatedAt: 2026-12-24
title: A Classe ArrayDeque
summary: "Em uma fila de 100 mil itens, o ArrayList levou 852 ms e o ArrayDeque 1,3 ms. Ele é pilha e fila ao mesmo tempo, e substitui Stack e LinkedList. Como funciona, e as duas coisas que ele não aceita."
---
## Objective

Você precisa de uma fila: quem chega primeiro sai primeiro. Com uma lista, `remove(0)` funciona, mas cada remoção empurra **todos** uma posição. No Java 25, com a fila sempre do mesmo tamanho e 100 mil pessoas entrando e saindo:

| Tamanho da fila | `ArrayList.remove(0)` | `LinkedList` | `ArrayDeque` |
|---|---|---|---|
| 1.000 | 11 ms | 1,3 ms | **0,9 ms** |
| 100.000 | **852 ms** | 3,0 ms | **1,3 ms** |

O `ArrayDeque` põe e tira nas duas pontas, sempre rápido. Por isso serve como fila e como pilha. Esta lição mostra como usá-lo, e como ele faz isso.

## Use Cases

- Pilha: desfazer, conferir parênteses, busca em profundidade.
- Fila: tarefas em ordem, [busca em largura](/algorithms/algorithms-concepts/breadth-first-search).
- Os últimos N itens: ponha em uma ponta, tire na outra.

## Deep Dive

### Uma classe, dois usos

```java
Deque<String> stack = new ArrayDeque<>();
stack.push("home");
stack.push("products");
stack.pop();                      // "products": o último a entrar

Queue<String> queue = new ArrayDeque<>();
queue.add("Ana");
queue.add("Bruno");
queue.poll();                     // "Ana": a primeira a entrar
```

| Uso | Pôr | Tirar | Olhar |
|---|---|---|---|
| Pilha | `push` | `pop` | `peek` |
| Fila | `add` | `poll` | `peek` |

Declare a variável como `Deque` ou `Queue`. Isso diz como você pretende usá-la.

### Quando está vazio

- `pop()` e `remove()` lançam `NoSuchElementException`.
- `poll()` e `peek()` devolvem `null`.

Escolha pelo significado: se estar vazio é um erro, use os primeiros. Se é normal, use os outros.

### Como funciona: um array circular

É um array comum, com dois marcadores: onde começa e onde termina. Tirar o primeiro só **move o marcador**. Ninguém muda de lugar.

Quando chega o fim do array, ele volta para o começo, onde já há espaço:

| Posição | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|
| Chegam Ana, Bruno e Carla | | | Ana | Bruno | Carla |
| Ana sai, Davi chega | **Davi** | | | Bruno | Carla |

A ordem continua sendo Bruno, Carla, Davi. Quando enche, ele cria um array maior, como o `ArrayList`.

### Por que não `Stack` ou `LinkedList`

10 milhões de operações como pilha:

| Classe | Tempo |
|---|---|
| `ArrayDeque` | **14 ms** |
| `Stack` | 28 ms |
| `LinkedList` | 71 ms |

- `Stack` é de 1996, trava a cada operação, e aceita `get(3)`, que uma pilha não deveria ter. E percorre os elementos de baixo para cima.
- `LinkedList` cria um objeto por item, espalhados pela memória.

A própria documentação do Java diz que o `ArrayDeque` costuma ser mais rápido que o `Stack` como pilha, e que o `LinkedList` como fila.

### Padrão: visitar tudo

```java
Queue<Node> toVisit = new ArrayDeque<>();
toVisit.add(start);
while (!toVisit.isEmpty()) {
    Node now = toVisit.poll();
    if (seen.add(now)) toVisit.addAll(now.neighbors());
}
```

## Trade-offs

- **Não aceita `null`**: dá `NullPointerException`. É porque o `poll` usa `null` para dizer "vazio".
- **Não tem `get(i)`**: se você precisa do item do meio, use [`ArrayList`](array-list).
- **Dois com os mesmos itens não são `equals`**: ele só compara se é o mesmo objeto. Para comparar, copie para listas.
- **Não é para várias threads**: use uma [`BlockingQueue`](blocking-queues-and-producer-consumer).
- **Ele nunca diminui**: se chegou a 1 milhão de itens, o array fica com esse tamanho.

## Lab

Neste lab você recebe a classe `DequeToolkit`, uma coleção de utilitários sobre strings em que cada um é resolvido naturalmente com um deque. Você usa o `ArrayDeque` como pilha (`push` e `pop`) para casar parênteses e inverter texto, e depois usa as DUAS pontas do mesmo deque ao mesmo tempo para verificar um palíndromo.

**O cenário**

Três problemas clássicos, uma estrutura só.

- `DequeToolkit.isBalanced()`: diz se todo `(`, `[` e `{` tem o fechamento correspondente na ordem certa. `"([{}])"` é balanceada, `"([)]"` e `"("` não.
- `DequeToolkit.isPalindrome()`: diz se o texto é igual lido de trás para frente.
- `DequeToolkit.reverse()`: devolve os caracteres do texto invertidos, como `List<Character>`.
- `DequeToolkit.rotateLeft()`: opcional, rotaciona um deque no lugar.

**O que você vai fazer, passo a passo**

1. **Balancear colchetes (TODO-00).** Use um `ArrayDeque<Character>` como pilha. Empilhe cada abertura. Em cada fechamento, desempilhe e confira se combina: pilha vazia ou par errado significa desbalanceada. No fim a pilha precisa estar vazia. Ignore qualquer caractere que não seja um dos seis colchetes.
2. **Verificar palíndromo (TODO-01).** Carregue todos os caracteres em um `ArrayDeque<Character>` e compare repetidamente `pollFirst()` com `pollLast()`, até restarem menos de 2 caracteres. É o deque sendo consumido pelas duas pontas ao mesmo tempo.
3. **Inverter (TODO-02).** Empilhe cada caractere em ordem com `push()` e depois `pop()` tudo para a lista de resultado. O último a entrar é o primeiro a sair, e é isso que inverte o texto.

**Como saber que terminou**

`mvn test` fica todo verde. Você deve conseguir explicar por que `"([)]"` falha mesmo tendo o mesmo número de aberturas e fechamentos, e por que a pilha e as duas pontas do deque são ferramentas diferentes sobre a mesma classe.

**Desafios opcionais**

- **TODO-03:** implemente `rotateLeft()`, rotacionando o conteúdo do deque recebido para a esquerda em `positions` posições, NO LUGAR: os primeiros elementos vão para o fim, mantendo a ordem relativa. Rotacionar `[1,2,3,4,5]` por 2 dá `[3,4,5,1,2]`. A dica é fazer `pollFirst()` seguido de `offerLast()` do valor, `positions` vezes.

**Pré-requisitos:** sintaxe básica de Java e noções de arrays e `char[]`.

**Como rodar:** clone o repositório, entre em `java-concepts/array-deque` e rode `mvn test` (ou, da raiz, `mvn -pl java-concepts/array-deque test`). Os métodos pendentes lançam `UnsupportedOperationException("Not implemented yet.")` com um comentário `TODO-NN`, então os testes vermelhos são o seu checklist.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, pp. 594–595 — book
- [ArrayDeque — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/ArrayDeque.html) — doc
- [Deque — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Deque.html) — doc
