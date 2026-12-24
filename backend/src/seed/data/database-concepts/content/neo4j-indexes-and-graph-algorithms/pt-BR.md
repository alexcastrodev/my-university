---
version: 1.2
updatedAt: 2026-12-24
title: "Índices e Algoritmos de Grafos no Neo4j: Das Buscas via REST ao Dijkstra"
summary: Índices e caminhos no Neo4j: menos passos ou a menor distância, e como escolher.
---
## Objective

O caminho com menos estradas nem sempre é o mais curto. No meu teste, a rota de 8 passos somou 506 km, e outra, de 14 passos, só 215. Esta lição mostra as duas buscas de caminho, qual usar, e os índices que fazem uma busca começar rápido.

## Use Cases

- Achar a menor rota entre dois pontos.
- Buscar por texto sem acentos, e por semelhança.
- Descobrir os nós mais importantes de uma rede.

## Deep Dive

Rodei tudo com Neo4j 2026.11, 100.000 pessoas e 500.000 ligações.

### O índice acha o começo

Uma busca em um grafo tem duas partes: achar o primeiro nó, e seguir as ligações. Só a primeira usa um índice.

| Busca por `id` | Trabalho (*db hits*) |
|---|---|
| Sem índice | 200.002 |
| Com índice | **3** |

```cypher
CREATE INDEX person_name FOR (p:Person) ON (p.name);
CREATE TEXT INDEX person_text FOR (p:Person) ON (p.name);
```

O primeiro serve para igualdade, faixas e ordem. O segundo, para `CONTAINS` e `ENDS WITH`. Coloque `PROFILE` na frente da busca para ver o trabalho, e procure `NodeByLabelScan`: é uma leitura de tudo.

### Menos passos

```cypher
MATCH p = SHORTEST 1 (a:Person {id: 1})-[:FRIEND_OF]->+(b:Person {id: 99})
RETURN length(p);
```

Respondeu 8 passos, em 6 ms. `SHORTEST` é a forma do padrão novo, o GQL; `shortestPath()` ainda funciona.

Nunca busque "qualquer caminho", sem limite:

```cypher
MATCH p = (a:Person {id: 1})-[:FRIEND_OF*]->(b:Person {id: 99})
RETURN p LIMIT 1;
```

Em menos de 2 segundos, isso derrubou a busca com `Java heap space`. Use `SHORTEST`, ou um máximo: `*..5`. E configure o `db.transaction.timeout`.

### Menor custo: Dijkstra

Quando cada ligação tem um peso (distância, preço), contar passos não basta. O algoritmo de Dijkstra avança sempre pelo ponto mais barato achado até agora:

```viz
type: graph
node A Denver 0 1
node D Omaha 1 0
node B Chicago 2 0
node C Dallas 1 2
node E Atlanta 2 2
node F Boston 3 1
edge A B
edge A D
edge D B
edge D C
edge B C
edge B E
edge C E
edge C F
edge E F
---
visit A | O Dijkstra começa em Denver com distância provisória 0; todas as outras cidades começam em infinito, não fixadas.
traverse A B | Relaxa Denver-Chicago (peso 4): a distância provisória de Chicago passa a ser 0+4=4.
traverse A D | Relaxa Denver-Omaha (peso 2): a distância provisória de Omaha passa a ser 0+2=2.
mark D | Omaha (2) é a menor distância provisória entre as cidades não fixadas; fixe-a de forma permanente. Este é o passo guloso do Dijkstra: depois que um nó é fixado, sua distância nunca pode melhorar.
visit D | A cidade atual passa a ser Omaha (distância fixada 2); explore suas arestas em seguida.
traverse D B | Relaxa Omaha-Chicago (peso 1): 2+1=3 é melhor que os 4 atuais de Chicago, então Chicago passa a 3.
traverse D C | Relaxa Omaha-Dallas (peso 5): 2+5=7; Dallas ainda não tinha distância provisória, então passa a 7.
mark B | Chicago (3) agora é a menor distância não fixada; fixe-a em 3, alcançada via Omaha, e não pela aresta direta de Denver, que só oferecia 4.
visit B | A cidade atual passa a ser Chicago (distância fixada 3).
traverse B C | Relaxa Chicago-Dallas (peso 1): 3+1=4 é melhor que os 7 de Dallas, então Dallas passa a 4.
traverse B E | Relaxa Chicago-Atlanta (peso 7): 3+7=10; Atlanta ainda não tinha distância provisória, então passa a 10.
mark C | Dallas (4) é a menor não fixada; fixe-a em 4, via Chicago.
visit C | A cidade atual passa a ser Dallas (distância fixada 4).
traverse C E | Relaxa Dallas-Atlanta (peso 3): 4+3=7 é melhor que os 10 de Atlanta, então Atlanta passa a 7.
traverse C F | Relaxa Dallas-Boston (peso 6): 4+6=10; Boston ainda não tinha distância provisória, então passa a 10.
mark E | Atlanta (7) é a menor não fixada; fixe-a em 7, via Dallas, e não pelo relaxamento anterior a partir de Chicago, que só oferecia 10.
visit E | A cidade atual passa a ser Atlanta (distância fixada 7).
traverse E F | Relaxa Atlanta-Boston (peso 1): 7+1=8 é melhor que os 10 de Boston, então Boston passa a 8.
mark F | Boston (8) é a única cidade não fixada restante; fixe-a em 8. O Dijkstra termina: a menor distância de Denver a Boston é 8.
visit F | Refazer os predecessores de Boston até Denver dá o caminho vencedor Denver-Omaha-Chicago-Dallas-Atlanta-Boston, pesos 2+1+1+3+1=8; os mesmos relaxamentos que definiram a distância final de cada cidade também traçam o caminho.
```

No Neo4j, ele vem na biblioteca *Graph Data Science*. Ela trabalha em uma cópia do grafo na memória:

```cypher
MATCH (a:Person)-[r:FRIEND_OF]->(b:Person)
RETURN gds.graph.project('people', a, b, {relationshipProperties: r {.km}});

MATCH (a:Person {id: 1}), (b:Person {id: 99})
CALL gds.shortestPath.dijkstra.stream('people', {
  sourceNode: a, targetNode: b, relationshipWeightProperty: 'km'
})
YIELD totalCost, nodeIds
RETURN totalCost, size(nodeIds) - 1 AS steps;
```

| Busca | Passos | Total |
|---|---|---|
| `SHORTEST` | 8 | 506 km |
| Dijkstra | 14 | **215 km** |

Todas as ligações precisam do peso: uma só sem `km` deu o erro `invalid relationship weight`. E a cópia não acompanha as mudanças do banco: faça de novo, e apague com `gds.graph.drop('people')` no fim.

### Outros da mesma biblioteca

| Algoritmo | Responde | Tempo |
|---|---|---|
| PageRank | quem é mais importante? | 0,4 s |
| Louvain | quais grupos existem? | 3,4 s |

### Texto e semelhança

```cypher
CREATE FULLTEXT INDEX post_text FOR (p:Post) ON EACH [p.text]
OPTIONS {indexConfig: {`fulltext.analyzer`: 'standard-folding'}};

MATCH (p:Post)
SEARCH p IN (FULLTEXT INDEX post_text FOR 'sao programacao' LIMIT 5) SCORE AS score
RETURN p.id, score;
```

Achou "A programação em São Paulo". Com o analisador padrão, sem os acentos, não achou nada. Há também o `VECTOR INDEX`, para busca por significado.

O comando `SEARCH` é novo: substitui o `db.index.fulltext.queryNodes`, que ainda funciona, com um aviso.

## Trade-offs

- **Cada índice atrasa as escritas.** Crie só para os pontos onde as buscas começam.
- **Um algoritmo sobre o grafo inteiro** disputa memória com os usuários: rode em uma cópia separada, ou à noite.

## Documentation Links

- [Luc Perkins, Eric Redmond e Jim R. Wilson, "Seven Databases in Seven Weeks", 2ª edição (Pragmatic Bookshelf, 2018): Capítulo 6, "Neo4J", Dia 2: "REST, Indexes, and Algorithms"](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/): doc
- [Neo4j Cypher Manual: Create, Show, and Drop Indexes](https://neo4j.com/docs/cypher-manual/current/indexes/search-performance-indexes/managing-indexes/): doc
- [Neo4j Upgrade and Migration Guide: Breaking Changes Between Neo4j 4.4 and Neo4j 5 (legacy indexes, REST API removal)](https://neo4j.com/docs/upgrade-migration-guide/current/version-5/migration/breaking-changes/): doc
- [Neo4j Cypher Manual: Deprecations, Additions, Removals, and Compatibility (shortestPath/allShortestPaths vs SHORTEST)](https://neo4j.com/docs/cypher-manual/current/deprecations-additions-removals-compatibility/): doc
- [Neo4j Graph Data Science Documentation: Graph Algorithms (pathfinding, centrality, community detection, similarity)](https://neo4j.com/docs/graph-data-science/current/algorithms/): doc
- [Neo4j Graph Data Science Documentation: Dijkstra Source-Target Shortest Path](https://neo4j.com/docs/graph-data-science/current/algorithms/dijkstra-source-target/): doc
