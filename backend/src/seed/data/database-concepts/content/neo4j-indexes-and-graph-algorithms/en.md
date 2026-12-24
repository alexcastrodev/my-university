---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The path with fewer roads is not always the shortest. In my test, the route of 8 steps added up to 506 km, and another, of 14 steps, only 215. This lesson shows the two searches for a path, which one to use, and the indexes that make a search begin quickly.

## Use Cases

- Find the shortest route between two points.
- Search by text without accents, and by similarity.
- Discover the most important nodes of a network.

## Deep Dive

I ran everything with Neo4j 2026.11, 100,000 people and 500,000 connections.

### The index finds the beginning

A search in a graph has two parts: find the first node, and follow the connections. Only the first uses an index.

| Search by `id` | Work (*db hits*) |
|---|---|
| Without an index | 200,002 |
| With an index | **3** |

```cypher
CREATE INDEX person_name FOR (p:Person) ON (p.name);
CREATE TEXT INDEX person_text FOR (p:Person) ON (p.name);
```

The first serves for equality, ranges and order. The second, for `CONTAINS` and `ENDS WITH`. Put `PROFILE` in front of the search to see the work, and look for `NodeByLabelScan`: it is a reading of everything.

### Fewer steps

```cypher
MATCH p = SHORTEST 1 (a:Person {id: 1})-[:FRIEND_OF]->+(b:Person {id: 99})
RETURN length(p);
```

It answered 8 steps, in 6 ms. `SHORTEST` is the form of the new standard, GQL; `shortestPath()` still works.

Never search for "any path", without a limit:

```cypher
MATCH p = (a:Person {id: 1})-[:FRIEND_OF*]->(b:Person {id: 99})
RETURN p LIMIT 1;
```

In less than 2 seconds, this brought down the search with `Java heap space`. Use `SHORTEST`, or a maximum: `*..5`. And configure `db.transaction.timeout`.

### Smallest cost: Dijkstra

When each connection has a weight (distance, price), counting steps is not enough. Dijkstra's algorithm always advances through the cheapest point found so far:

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
visit A | Dijkstra starts at Denver with tentative distance 0; every other city starts at infinity, unsettled.
traverse A B | Relax Denver-Chicago (weight 4): Chicago's tentative distance becomes 0+4=4.
traverse A D | Relax Denver-Omaha (weight 2): Omaha's tentative distance becomes 0+2=2.
mark D | Omaha (2) is the smallest tentative distance among unsettled cities -- settle it permanently. This is Dijkstra's greedy step: once a node is settled its distance can never improve.
visit D | Current city becomes Omaha (settled distance 2); explore its edges next.
traverse D B | Relax Omaha-Chicago (weight 1): 2+1=3 beats Chicago's current 4, so Chicago updates to 3.
traverse D C | Relax Omaha-Dallas (weight 5): 2+5=7; Dallas had no tentative distance yet, so it becomes 7.
mark B | Chicago (3) is now the smallest unsettled distance -- settle it at 3, reached via Omaha, not the direct Denver edge that only offered 4.
visit B | Current city becomes Chicago (settled distance 3).
traverse B C | Relax Chicago-Dallas (weight 1): 3+1=4 beats Dallas's 7, so Dallas updates to 4.
traverse B E | Relax Chicago-Atlanta (weight 7): 3+7=10; Atlanta had no tentative distance yet, so it becomes 10.
mark C | Dallas (4) is smallest unsettled -- settle it at 4, via Chicago.
visit C | Current city becomes Dallas (settled distance 4).
traverse C E | Relax Dallas-Atlanta (weight 3): 4+3=7 beats Atlanta's 10, so Atlanta updates to 7.
traverse C F | Relax Dallas-Boston (weight 6): 4+6=10; Boston had no tentative distance yet, so it becomes 10.
mark E | Atlanta (7) is smallest unsettled -- settle it at 7, via Dallas, not the earlier Chicago relaxation that only offered 10.
visit E | Current city becomes Atlanta (settled distance 7).
traverse E F | Relax Atlanta-Boston (weight 1): 7+1=8 beats Boston's 10, so Boston updates to 8.
mark F | Boston (8) is the only unsettled city left -- settle it at 8. Dijkstra terminates: the shortest distance from Denver to Boston is 8.
visit F | Retracing predecessors from Boston back to Denver gives the winning path Denver-Omaha-Chicago-Dallas-Atlanta-Boston, weights 2+1+1+3+1=8 -- the same relaxations that set each city's final distance also trace out the path.
```

In Neo4j, it comes in the *Graph Data Science* library. It works on a copy of the graph in memory:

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

| Search | Steps | Total |
|---|---|---|
| `SHORTEST` | 8 | 506 km |
| Dijkstra | 14 | **215 km** |

All of the connections need the weight: a single one without `km` gave the error `invalid relationship weight`. And the copy does not follow the changes of the database: do it again, and delete it with `gds.graph.drop('people')` at the end.

### Others from the same library

| Algorithm | Answers | Time |
|---|---|---|
| PageRank | who is more important? | 0.4 s |
| Louvain | which groups exist? | 3.4 s |

### Text and similarity

```cypher
CREATE FULLTEXT INDEX post_text FOR (p:Post) ON EACH [p.text]
OPTIONS {indexConfig: {`fulltext.analyzer`: 'standard-folding'}};

MATCH (p:Post)
SEARCH p IN (FULLTEXT INDEX post_text FOR 'sao programacao' LIMIT 5) SCORE AS score
RETURN p.id, score;
```

It found "A programação em São Paulo". With the default analyzer, without the accents, it found nothing. There is also `VECTOR INDEX`, for search by meaning.

The `SEARCH` command is new: it replaces `db.index.fulltext.queryNodes`, which still works, with a warning.

## Trade-offs

- **Each index delays the writes.** Create only for the points where the searches begin.
- **An algorithm over the entire graph** competes for memory with the users: run it in a separate copy, or at night.

## Documentation Links

- [Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 6, "Neo4J", Day 2: "REST, Indexes, and Algorithms"](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) — doc
- [Neo4j Cypher Manual — Create, Show, and Drop Indexes](https://neo4j.com/docs/cypher-manual/current/indexes/search-performance-indexes/managing-indexes/) — doc
- [Neo4j Upgrade and Migration Guide — Breaking Changes Between Neo4j 4.4 and Neo4j 5 (legacy indexes, REST API removal)](https://neo4j.com/docs/upgrade-migration-guide/current/version-5/migration/breaking-changes/) — doc
- [Neo4j Cypher Manual — Deprecations, Additions, Removals, and Compatibility (shortestPath/allShortestPaths vs SHORTEST)](https://neo4j.com/docs/cypher-manual/current/deprecations-additions-removals-compatibility/) — doc
- [Neo4j Graph Data Science Documentation — Graph Algorithms (pathfinding, centrality, community detection, similarity)](https://neo4j.com/docs/graph-data-science/current/algorithms/) — doc
- [Neo4j Graph Data Science Documentation — Dijkstra Source-Target Shortest Path](https://neo4j.com/docs/graph-data-science/current/algorithms/dijkstra-source-target/) — doc
