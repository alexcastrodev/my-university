---
version: 1.1
updatedAt: 2026-12-24
title: A Classe TreeSet
summary: "Ana e Bruno têm 90 pontos. Em um TreeSet ordenado por pontos, Bruno some sem nenhum erro. Como ele decide o que é repetido, como achar o valor mais próximo, e quando ordenar uma lista é melhor."
---
## Objective

Um `TreeSet` é um conjunto que está sempre em ordem. É útil, e tem uma armadilha que perde dados:

```java
record Player(String name, int points) {}

var ranking = new TreeSet<Player>(Comparator.comparingInt(Player::points));
ranking.add(new Player("Ana", 90));      // true
ranking.add(new Player("Bruno", 90));    // false: Bruno não está no conjunto
```

Não há exceção. Para o `TreeSet`, dois elementos são o mesmo quando a **comparação dá 0**, e ele nunca pergunta ao `equals`. Como a comparação só olha os pontos, Ana e Bruno são "o mesmo".

Esta lição mostra como evitar isso, e o que ele faz de melhor: achar o valor **mais próximo**.

## Use Cases

- Achar o mais próximo: o próximo horário livre, o último preço antes de uma data.
- Pegar um trecho: tudo entre duas datas.
- Valores que chegam o tempo todo e precisam estar sempre em ordem.

## Deep Dive

Medi com Java 25.

### Sempre desempate

Acrescente à comparação algo que diferencie os elementos:

```java
var ranking = new TreeSet<Player>(
        Comparator.comparingInt(Player::points).thenComparing(Player::name));
```

Agora os dois estão nele. A regra: se dois objetos são diferentes, a comparação não pode dar 0.

### Achando o mais próximo

```java
var set = new TreeSet<>(List.of(10, 20, 30, 40));

set.floor(25);        // 20: o maior que não passa
set.ceiling(25);      // 30: o menor que não fica abaixo
set.lower(20);        // 10: menor mesmo
set.higher(20);       // 30: maior mesmo
set.floor(5);         // null: não existe

set.subSet(20, 40);   // [20, 30]: inclui o 20, e não o 40
set.descendingSet();  // [40, 30, 20, 10]
```

É isso que um `HashSet` não faz. Com 1 milhão de números, achar o mais próximo abaixo, 1.000 vezes:

| Como | Tempo |
|---|---|
| Árvore | **0,35 ms** |
| Percorrendo tudo em um `HashMap` | cerca de 12 segundos |

### Como ele acha tão rápido

Por dentro, há uma [árvore rubro-negra](/algorithms/algorithms-concepts/red-black-trees). A cada passo, metade dos valores é descartada:

```viz
type: tree
insert a 40 | Insira 40.
insert b 20 parent=a side=left | 20 é menor: esquerda.
insert c 60 parent=a side=right | 60 é maior: direita.
insert d 10 parent=b side=left | 10: esquerda de 40, esquerda de 20.
insert e 30 parent=b side=right | 30: esquerda de 40, direita de 20.
mark a | floor(25): 40 é grande demais. Vá à esquerda.
mark b | 20 serve. Há um mais perto? Vá à direita.
mark e | 30 é grande demais, e não há nada à esquerda dele.
recolor b best | A resposta é 20, em 3 passos.
```

Com 1 milhão de elementos, são cerca de 20 passos.

### O trecho é uma janela, e não uma cópia

`subSet`, `headSet` e `tailSet` mostram o conjunto original. Se você adiciona 25 ao conjunto, a janela de 20 a 40 também o mostra. E adicionar à janela algo fora dos limites dá `IllegalArgumentException: key out of range`.

Para uma cópia, use `new TreeSet<>(set.subSet(20, 40))`.

### Não mude quem está dentro

Pus um objeto no conjunto e depois mudei o campo usado na comparação. O `contains` respondeu `false`, e o `remove` não o removeu. Ele continuou lá, no lugar errado, sem ninguém conseguir achá-lo.

Use [records](records-and-sealed-types), que não mudam. Ou remova, mude, e adicione de novo.

### O que não entra

- `null`: dá `NullPointerException`.
- Objetos sem ordem, e sem um `Comparator`: `ClassCastException`, já no primeiro `add`.

## Trade-offs

- **Mais caro que o `HashSet`**: com 1 milhão de números aleatórios, inserir levou 782 ms contra 81, e buscar levou 640 contra 48. (Medi com os maps, que são o que os sets usam por dentro.)
- **Se você só precisa da ordem no fim**, ponha em uma lista e ordene: 193 ms contra 686 ms.
- **Só para o maior ou o menor**, veja a [`PriorityQueue`](priority-queue).
- **Várias threads**: use `ConcurrentSkipListSet`.

## Lab

Neste lab você recebe a classe `ScoreBoard`, que guarda pontuações em um `TreeSet<Integer>`, e usa a ordenação permanente e as buscas de vizinho mais próximo do `NavigableSet` (`ceiling` e `floor`) em vez de ordenar uma lista toda vez que precisa de ordem. A ideia central é perceber que um `TreeSet` já mantém tudo ordenado e responde perguntas que um `Set` comum não consegue.

**O cenário**

Um placar registra as pontuações de um jogo e precisa dizer a maior, a menor e qual é a pontuação mais próxima de um alvo, para cima ou para baixo.

- `ScoreBoard.java`: guarda `scores` (um `TreeSet<Integer>`). Todos os métodos são seus.

**O que você vai fazer, passo a passo**

1. **Registrar (TODO-00).** Em `record()`, adicione a pontuação. Registrar uma que já existe não muda nada, que é a semântica de `Set`.
2. **Extremos (TODO-01 e TODO-02).** `highest()` devolve a maior e `lowest()` a menor. Quando nada foi registrado, deixe a exceção natural acontecer, sem capturar e relançar. Pense qual método do `TreeSet` lança nesse caso, em vez de devolver `null`.
3. **Vizinho para cima (TODO-03).** Em `closestAtLeast()`, devolva a menor pontuação registrada que seja `>= target`, ou `null` se nenhuma servir. É o `ceiling`.
4. **Vizinho para baixo (TODO-04).** Em `closestAtMost()`, devolva a maior pontuação registrada que seja `<= target`, ou `null`. É o `floor`.

**Como saber que terminou**

`mvn test` fica todo verde. Você deve conseguir explicar por que nenhum desses métodos precisou ordenar nada e o que `ceiling` e `floor` devolvem quando o alvo já está no conjunto.

**Desafios opcionais**

- **TODO-05:** implemente `between()`, devolvendo todas as pontuações do intervalo fechado `[low, high]` como um `SortedSet<Integer>`.

**Pré-requisitos:** sintaxe básica de Java e familiaridade com a interface `Set`.

**Como rodar:** clone o repositório, entre em `java-concepts/tree-set` e rode `mvn test` (ou, da raiz, `mvn -pl java-concepts/tree-set test`). Os métodos pendentes lançam `UnsupportedOperationException("Not implemented yet.")` com um comentário `TODO-NN`, então os testes vermelhos são o seu checklist.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, pp. 592–593 — book
- [TreeSet — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeSet.html) — doc
- [NavigableSet — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/NavigableSet.html) — doc
