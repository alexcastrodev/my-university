---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Twenty requests created the same user at the same time in Neo4j, with `MERGE`, which should avoid repetition. **Three equal users** remained. With a uniqueness rule, one. This lesson shows the graph model, the commands of Cypher, and when a graph is really better than SQL.

## Use Cases

- Model people, companies and what connects them.
- Avoid repeated nodes.
- Decide between Neo4j and PostgreSQL.

## Deep Dive

I ran everything with Neo4j 2026.11, 100,000 people and 500,000 friendships.

### The model

- **Node:** a thing. It has labels (`Person`) and properties.
- **Relationship:** connects two nodes, with a type (`FRIEND_OF`), a direction and also properties.

```cypher
CREATE (a:Person {name: 'Ana'})-[:FRIEND_OF {since: 2020}]->(b:Person {name: 'Rui'});

MATCH (a:Person {name: 'Ana'})-[:FRIEND_OF]->(friend)
RETURN friend.name;
```

You draw the search: `( )` is a node, `-[ ]->` is a relationship. To ignore the direction when reading, leave out the arrow: `-[:FRIEND_OF]-`.

Follow the search for friends and friends of friends:

```viz
type: graph
node ALICE Alice 1 2
node BOB Bob 3 1
node CAROL Carol 3 3
node DANA Dana 5 1
node EVE Eve 5 3
node FRANK Frank 7 1
edge ALICE BOB directed
edge ALICE CAROL directed
edge BOB DANA directed
edge CAROL EVE directed
edge DANA FRANK directed
---
visit ALICE | MATCH (a:Person {name: "Alice"}) anchors the pattern -- Neo4j uses a label+property index lookup to jump straight to Alice's node rather than scanning every Person.
traverse ALICE BOB | -[:KNOWS]-> is followed as a pointer chase, not a join: Cypher walks the physical KNOWS relationship record straight from Alice to Bob.
mark BOB | Bob matches (a)-[:KNOWS]->(b) and joins the result set for "everyone Alice knows" directly.
traverse ALICE CAROL | The engine walks Alice's other outgoing KNOWS relationship just as directly, with no separate index lookup needed -- the relationship itself is the access path.
mark CAROL | Carol also matches and joins the result set.
traverse BOB DANA | Extending the pattern to (a)-[:KNOWS*2]->(b) walks one more hop, from Bob to Dana, the same pointer-chasing way.
mark DANA | Dana is two hops from Alice -- a friend of a friend, not yet in the one-hop result set.
traverse CAROL EVE | The same second hop from Carol's side of the graph.
mark EVE | Eve is also a friend of a friend.
traverse DANA FRANK | A third hop, three degrees out from Alice.
mark FRANK | However far the variable-length KNOWS* pattern reaches, every hop is a pointer chase, never a join -- this is the mechanical reason graph-shaped queries stay fast as they get deeper.
```

### `MERGE`, and its two traps

`MERGE` finds, or creates if it does not exist.

**First trap: it looks for the entire pattern.** Ana already existed. I did:

```cypher
MERGE (a:Person {name: 'Ana'})-[:FRIEND_OF]->(c:Person {name: 'Eva'});
```

As that friendship did not exist, it created **everything**, including a second Ana. Do it in parts:

```cypher
MERGE (a:Person {name: 'Ana'})
MERGE (c:Person {name: 'Eva'})
MERGE (a)-[:FRIEND_OF]->(c);
```

**Second trap: simultaneous requests.** Create the rule before the first data:

```cypher
CREATE CONSTRAINT user_email FOR (u:User) REQUIRE u.email IS UNIQUE;
```

| 20 `MERGE` at the same time | Users |
|---|---|
| Without the rule | **3** |
| With the rule | 1 |

The rule also creates the index. And if there are already repeated ones, it is not created.

### Update and delete

```cypher
MATCH (u:User {email: $email}) SET u += {name: 'Ana Silva'};
MATCH (u:User {email: $email}) DETACH DELETE u;
```

- `SET u = {...}` **deletes** the other properties. `SET u += {...}` only changes those that you gave.
- `DELETE` of a node with relationships gives an error. `DETACH DELETE` deletes them too.
- An error in the label name is not an error: `:Persn` returned 0, only with a warning.

Always pass values with `$email`. By joining text, I managed to list another user with the injection of `' OR 1=1`.

### Is a graph faster?

Friends at a distance of N, compared with PostgreSQL 18 with an index:

| Search | Neo4j | PostgreSQL |
|---|---|---|
| 1 to 4 levels, 792 people | 6 ms | 1 ms |
| Shortest path between two people | **6 ms** | 121 ms |

The Neo4j time includes the HTTP call, of about 5 ms. For a **fixed** number of levels, SQL does the same well. The graph wins when you do not know how many steps there are, and in the simplicity: the path took one line, against a recursive query.

## Trade-offs

- **The free edition** has one database, no roles for permissions and no group of servers.
- **Sums over everything** (sales per month) are work for another database.

## Documentation Links

- [Eric Redmond and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 6, "Neo4J", Introduction and Day 1: "Graphs, Cypher, and CRUD"](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) — doc
- [Neo4j Documentation — Cypher Manual: Clauses (CREATE, MATCH, WHERE, RETURN, MERGE, DELETE, DETACH DELETE)](https://neo4j.com/docs/cypher-manual/current/clauses/) — doc
- [Neo4j Documentation — Managing Indexes](https://neo4j.com/docs/cypher-manual/current/indexes/search-performance-indexes/managing-indexes/) — doc
- [Neo4j Documentation — Constraints: Examples](https://neo4j.com/docs/cypher-manual/current/constraints/examples/) — doc
- [Neo4j Documentation — GQL Conformance](https://neo4j.com/docs/cypher-manual/current/appendix/gql-conformance/) — doc
- [Neo4j Blog — openCypher, GQL, and the Cypher Implementation](https://neo4j.com/blog/cypher-and-gql/opencypher-gql-cypher-implementation/) — doc
- [ISO/IEC 39075:2024 — Information technology — Database languages — GQL](https://www.iso.org/standard/76120.html) — doc
