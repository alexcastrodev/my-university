---
version: 1.1
updatedAt: 2026-12-24
title: "Análise de Algoritmos: Ordem de Crescimento e Notação Assintótica"
description: "Dobrar os dados deixou uma ordenação 4 vezes mais lenta e outra 2 vezes. Com 200 mil números, 4,5 segundos contra 8 ms. Como prever isso antes de rodar, o que o Big O diz, e o que ele esconde."
---
## Objetivo

Dois programas ordenam os mesmos números, em Java 25:

| Números | Ordenação por inserção | `Arrays.sort` |
|---|---|---|
| 25.000 | 68 ms | 1,3 ms |
| 50.000 | 274 ms | 1,8 ms |
| 100.000 | 1.111 ms | 3,9 ms |
| 200.000 | **4.491 ms** | **7,9 ms** |

Olhe cada coluna de cima para baixo. Os dados dobraram. A primeira levou **4 vezes** mais em cada linha, e a segunda, cerca de 2 vezes. Com 1,6 milhão, a primeira levaria quase 5 minutos, e a segunda, menos de um décimo de segundo.

Isso é a **ordem de crescimento**: não quanto tempo leva, mas como o tempo cresce quando os dados crescem.

## Casos de Uso

- Prever se uma solução rápida no teste vai sobreviver à produção.
- Comparar duas ideias antes de escrevê-las.
- Descobrir por que uma página ficou lenta depois de um ano, sem ninguém mudar o código.
- Entrevistas: é a pergunta que vem depois de qualquer solução.

## Aprofundamento

### As de Sempre

| Nome | Notação | Ao dobrar os dados | Exemplo |
|---|---|---|---|
| Constante | O(1) | igual | ler de um `HashMap` |
| Logarítmica | O(log n) | um passo a mais | busca binária |
| Linear | O(n) | 2 vezes | somar uma lista |
| Linear vezes log | O(n log n) | pouco mais de 2 | ordenar bem |
| Quadrática | O(n²) | **4 vezes** | dois laços, um dentro do outro |
| Exponencial | O(2ⁿ) | o tempo **ao quadrado** | tentar todas as combinações |

Com 1 milhão de itens e 1 bilhão de operações por segundo: linear, 1 ms. Quadrática, 17 minutos. Exponencial não termina com 100 itens.

### Como Achar no Código

- Um laço sobre os dados: `n`.
- Um laço dentro do outro: multiplique, `n × n`.
- Um depois do outro: fique com o maior.
- Cortar pela metade a cada passo: `log n`.

O perigo está no laço escondido. Isto tem **um** laço visível, e é quadrático:

```java
for (String name : names)
    if (!result.contains(name)) result.add(name);
```

Em um `ArrayList`, o `contains` percorre a lista. Troque `result` por um `LinkedHashSet` e fica linear. Uma consulta ao banco dentro de um laço é o mesmo erro.

### Como Descobrir Sem o Código

Rode com `n` e com `2n`, e divida os tempos:

| Razão | Provavelmente é |
|---|---|
| cerca de 1 | constante ou logarítmica |
| cerca de 2 | linear, ou n log n |
| cerca de 4 | quadrática |
| cerca de 8 | cúbica |

Use tamanhos que levem pelo menos alguns centésimos de segundo, e rode algumas vezes antes, para o Java compilar o código.

### O Que a Notação Joga Fora

O Big O ignora multiplicadores fixos. Eles importam quando os dados são poucos: com 16 números, a ordenação por inserção levou 109 ns e um merge sort, 242 ns, embora o segundo cresça melhor. É por isso que as ordenações reais mudam de algoritmo para pedaços pequenos.

Ela também ignora onde os dados estão na memória, o que pode mudar o tempo várias vezes.

### Pior, Médio e as Três Letras

- **O**: cresce **no máximo** assim.
- **Ω**: cresce **no mínimo** assim.
- **Θ**: os dois, exatamente assim.

Na conversa, as pessoas dizem O querendo dizer Θ. O que faz diferença é dizer **qual caso**: um `HashMap` é O(1) em média, e um atacante pode escolher o pior.

## Trade-offs

- **A notação compara ideias**, e não programas. Entre dois da mesma ordem, meça.
- **Poupar tempo costuma custar memória**: o `Set` guarda outra cópia dos nomes.
- **`n` pequeno para sempre**: o código mais simples ganha. Para os 27 estados de um país, qualquer busca serve.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 1.4 "Analysis of Algorithms", pp. 172-215 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 3 "Characterizing Running Times", Seção 3.1, pp. 49-63 — book
- [Princeton Algorithms, 4th Ed. — Analysis of Algorithms (companion site)](https://algs4.cs.princeton.edu/14analysis/) — doc
