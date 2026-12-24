---
version: 1.1
updatedAt: 2026-12-24
title: "O Problema do Casamento Estável e o Algoritmo de Gale-Shapley"
description: "Com 1.000 de cada lado, quem pede ficou em média com a 7ª escolha, e quem espera, com a 143ª. Como formar pares que ninguém quer desfazer, e por que o lado que pede ganha tanto."
---
## Objetivo

Médicos escolhem hospitais, e hospitais escolhem médicos. Cada um tem uma lista de preferências. Como formar pares que ninguém queira desfazer?

O algoritmo de Gale e Shapley, de 1962, sempre acha uma resposta. Mas ele esconde uma surpresa. Com 1.000 médicos e 1.000 hospitais, uma vaga em cada, e preferências aleatórias, no Java 25:

| Lado | Posição do parceiro na lista, em média |
|---|---|
| Quem pede | **7ª** |
| Quem espera o pedido | 143ª |

As regras parecem iguais para os dois. O resultado não é.

Esta lição mostra o que quer dizer "estável", o algoritmo, e o que fazer com essa diferença.

## Casos de Uso

- Distribuir médicos em hospitais, ou alunos em escolas.
- Escolher qual servidor atende cada grupo de usuários, quando os dois têm preferências.
- Qualquer mercado de pares sem preços.

## Aprofundamento

### O que quer dizer "estável"

Há um problema se duas pessoas que **não** estão juntas preferem uma à outra em vez dos parceiros atuais. Elas sairiam juntas, e o arranjo se desmancharia.

Estável quer dizer que não existe nenhum par assim. Não quer dizer que todos estão felizes.

| | 1ª escolha | 2ª escolha |
|---|---|---|
| Ana | Norte | Sul |
| Beto | Norte | Sul |
| Norte | Beto | Ana |
| Sul | Beto | Ana |

Ana com Norte e Beto com Sul **não** é estável: Beto prefere o Norte, e o Norte prefere Beto. O estável é Beto com Norte e Ana com Sul.

### O algoritmo

1. Cada médico livre pede ao melhor hospital a que ainda não pediu.
2. O hospital fica com o melhor até agora, **provisoriamente**, e recusa o outro.
3. O recusado fica livre de novo, e continua descendo a sua lista.
4. Termina quando ninguém está livre.

```java
static int[] match(int[][] prefers, int[][] rank) {   // rank[b][a]: position of a in b's list
    int n = prefers.length;
    int[] partnerOfB = new int[n], next = new int[n];
    Arrays.fill(partnerOfB, -1);
    var free = new ArrayDeque<Integer>();
    for (int a = 0; a < n; a++) free.add(a);
    while (!free.isEmpty()) {
        int a = free.remove();
        int b = prefers[a][next[a]++];                // the best one a has not asked yet
        int current = partnerOfB[b];
        if (current == -1) partnerOfB[b] = a;
        else if (rank[b][a] < rank[b][current]) { partnerOfB[b] = a; free.add(current); }
        else free.add(a);
    }
    return partnerOfB;
}
```

A tabela `rank` diz na hora quem o hospital prefere. Sem ela, cada comparação percorreria uma lista.

### Por que sempre funciona

**Termina**: ninguém pede duas vezes ao mesmo, então são no máximo n² pedidos.

**É estável**: suponha que Ana prefira o Norte ao parceiro atual. Então ela já pediu ao Norte, e foi recusada ou trocada por alguém melhor. Um hospital só troca para melhor. Então o Norte prefere quem ele tem.

### Quem pede ganha

Um resultado que se pode provar: cada um que pede fica com o **melhor** parceiro possível entre todos os arranjos estáveis. E cada um que espera, com o **pior**.

| De cada lado | Quem pede | Quem espera |
|---|---|---|
| 100 | 4,9 | 20,1 |
| 1.000 | 7,1 | 143,5 |
| 4.000 | 7,8 | 512,9 |

Com mais gente, a diferença cresce. Por isso, quem pede é uma decisão sobre **quem o sistema favorece**, e não um detalhe técnico. Nos Estados Unidos, o programa que distribui médicos mudou nos anos 1990, e hoje são os médicos que pedem.

Há outro efeito: para o lado que pede, mentir na lista não ajuda. Para o lado que espera, às vezes ajuda.

## Trade-offs

- **Estável não é o melhor total**: se você quer a menor soma de custos, é outro problema, a [atribuição](bipartite-matching-and-assignment-problem).
- **Mais de uma vaga**: um hospital com 10 vagas guarda os 10 melhores até agora. A ideia é a mesma.
- **Listas incompletas**: se alguém não aceita certos parceiros, alguns podem ficar sem par.
- **Um grupo só**: para formar pares de colegas de quarto, todos na mesma lista, uma resposta estável pode **não existir**.
- **Casais**: dois médicos que querem a mesma cidade quebram a garantia. Programas reais precisam de regras extras.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 25.2 "The stable-marriage problem", pp. 716-723](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
