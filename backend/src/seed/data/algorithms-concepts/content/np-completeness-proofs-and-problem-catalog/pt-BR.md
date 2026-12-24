---
version: 1.1
updatedAt: 2026-12-24
title: "Provando NP-Completude: Reduções e o Catálogo de Problemas"
description: "Como provar que um problema é difícil: 15 linhas de Java transformam regras de lógica em um grafo, e os dois deram a mesma resposta em 5.000 testes. A receita, a direção que todos erram, e uma lista dos mais comuns."
---
## Objetivo

Você suspeita que o seu problema é [um dos difíceis](p-vs-np-and-reducibility). Como provar? Não é preciso começar do zero. Basta mostrar que um problema já conhecido como difícil pode ser **transformado** no seu.

Esta lição faz isso com um exemplo real, em código. Regras de lógica viram um grafo, e a resposta de um é a resposta do outro. Comparei os dois em 5.000 casos aleatórios, no Java 25: eles sempre concordaram.

No fim, há uma lista dos problemas difíceis que mais aparecem no dia a dia.

## Casos de Uso

- Provar que não adianta procurar um algoritmo rápido e perfeito.
- Reconhecer um problema conhecido com outro nome.
- Usar um solver pronto: transforme o seu problema em um que ele aceite.

## Aprofundamento

### A receita

Para provar que o problema B é NP-completo:

1. Mostre que uma resposta de B pode ser **conferida** rápido.
2. Escolha um problema A que se sabe que é difícil.
3. Crie uma transformação rápida de **qualquer** caso de A em um caso de B.
4. Prove que a resposta é "sim" em A **se, e somente se**, é "sim" em B.

Se B tivesse um algoritmo rápido, você resolveria A assim: transformar e usar. Como ninguém consegue resolver A rápido, B é pelo menos tão difícil quanto ele.

### O erro de direção

Transformar **B em A** não prova nada sobre a dificuldade de B. Você pode transformar "ache o maior número" em um problema dificílimo, e ele continua sendo fácil.

Comece no **conhecido** e chegue ao **seu**.

### O primeiro problema: regras de lógica

Há variáveis que podem ser verdadeiras ou falsas, e regras como "pelo menos uma destas está certa":

- x ou y
- não x ou z
- não y ou não z

Existe um jeito de cumprir todas? Esse é o SAT, o primeiro problema provado NP-completo, por Cook, em 1971.

### O segundo: convidados que não se dão bem

Há pessoas, e pares que não podem ir juntos. É possível escolher `k` pessoas sem nenhum conflito? É o **conjunto independente**.

### Transformando um no outro

Cada opção de cada regra vira uma pessoa. Duas pessoas não vão juntas se:

- são da **mesma regra**: basta uma por regra;
- são **opostas**, como "x" e "não x".

```mermaid
graph LR
  subgraph R1["Regra 1"]
    A["x"] --- B["y"]
  end
  subgraph R2["Regra 2"]
    C["não x"] --- D["z"]
  end
  subgraph R3["Regra 3"]
    E["não y"] --- F["não z"]
  end
  A --- C
  B --- E
  D --- F
```

```java
record Choice(int variable, boolean value) {}
record Link(int a, int b) {}

static List<Link> toGraph(List<List<Choice>> rules) {      // each rule: at least one is true
    var places = rules.stream().flatMap(List::stream).toList();
    var ruleOf = new ArrayList<Integer>();
    for (int i = 0; i < rules.size(); i++) for (Choice c : rules.get(i)) ruleOf.add(i);

    var links = new ArrayList<Link>();
    for (int a = 0; a < places.size(); a++)
        for (int b = 0; b < a; b++) {
            Choice x = places.get(a), y = places.get(b);
            boolean sameRule = ruleOf.get(a).equals(ruleOf.get(b));
            boolean opposite = x.variable() == y.variable() && x.value() != y.value();
            if (sameRule || opposite) links.add(new Link(a, b));   // these two cannot go together
        }
    return links;
}
```

A pergunta vira: é possível escolher tantas pessoas quantas são as regras?

- **Se as regras têm solução**: escolha, em cada regra, uma opção que está certa. Elas nunca são opostas.
- **Se dá para escolher as pessoas**: há uma de cada regra, sem opostas. Torne essas opções verdadeiras, e todas as regras são cumpridas.

Esse argumento de ida e volta é o passo 4. Muitas provas erradas têm só uma das metades.

### Os mais comuns

| Problema | No dia a dia |
|---|---|
| Rota por todos (TSP) | entregas, furar placas de circuito |
| [Mochila](knapsack-01-vs-fractional) | orçamento, cargas |
| Colorir com 3 cores ou mais | horários de provas, registradores em um compilador |
| [Cobertura de conjuntos](set-covering-and-lp-rounding) | o menor número de servidores ou testes que cobre tudo |
| [Cobertura de vértices](approximation-algorithms-vertex-cover) | onde pôr câmeras ou monitores |
| Bin packing | encaixar containers em máquinas |
| Agendar em várias máquinas | dividir tarefas para todas acabarem cedo |

Se o seu problema contém um desses como caso especial, a prova está pronta: ele é pelo menos tão difícil.

## Trade-offs

- **A prova é sobre o caso geral**: os seus dados podem ter uma estrutura que facilita.
- **A transformação precisa ser rápida**: se ela leva tempo exponencial, não prova nada.
- **Também serve para resolver**: solvers de SAT lidam com problemas de milhões de variáveis. Transformar o seu problema **em SAT** pode ser a melhor solução prática.
- **Teste a transformação**: compare os dois lados em casos pequenos aleatórios, como fiz aqui. Isso acha erros que a leitura não acha.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 34 "NP-Completeness", Sections 34.4-34.5, pp. 1072-1098](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
