---
version: 1.2
updatedAt: 2026-12-24
title: O Modelo de Grafo de Propriedades e o Básico de CRUD em Cypher
summary: O modelo de grafo e o Cypher, as armadilhas do MERGE e quando um grafo ganha do SQL.
---
## Objective

Vinte pedidos criaram o mesmo usuário ao mesmo tempo no Neo4j, com `MERGE`, que deveria evitar repetição. Ficaram **três usuários iguais**. Com uma regra de unicidade, um. Esta lição mostra o modelo de grafo, os comandos do Cypher, e quando um grafo é mesmo melhor que SQL.

## Use Cases

- Modelar pessoas, empresas e o que as liga.
- Evitar nós repetidos.
- Decidir entre Neo4j e PostgreSQL.

## Deep Dive

Rodei tudo com Neo4j 2026.11, 100.000 pessoas e 500.000 amizades.

### O modelo

- **Nó:** uma coisa. Tem rótulos (`Person`) e propriedades.
- **Relacionamento:** liga dois nós, com um tipo (`FRIEND_OF`), uma direção e também propriedades.

```cypher
CREATE (a:Person {name: 'Ana'})-[:FRIEND_OF {since: 2020}]->(b:Person {name: 'Rui'});

MATCH (a:Person {name: 'Ana'})-[:FRIEND_OF]->(friend)
RETURN friend.name;
```

Você desenha a busca: `( )` é um nó, `-[ ]->` é um relacionamento. Para ignorar a direção ao ler, tire a seta: `-[:FRIEND_OF]-`.

Acompanhe a busca por amigos e amigos de amigos:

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
visit ALICE | MATCH (a:Person {name: "Alice"}) ancora o padrão: o Neo4j usa uma busca em índice de label+propriedade para pular direto para o nó de Alice em vez de ler todas as Person.
traverse ALICE BOB | -[:KNOWS]-> é seguido como uma perseguição de ponteiro, não um join: o Cypher percorre o registro físico do relacionamento KNOWS direto de Alice até Bob.
mark BOB | Bob casa com (a)-[:KNOWS]->(b) e entra diretamente no conjunto de resultados de "todos que Alice conhece".
traverse ALICE CAROL | O engine percorre o outro relacionamento KNOWS de saída de Alice com a mesma diretividade, sem precisar de outra busca em índice; o próprio relacionamento é o caminho de acesso.
mark CAROL | Carol também casa e entra no conjunto de resultados.
traverse BOB DANA | Estender o padrão para (a)-[:KNOWS*2]->(b) percorre mais um salto, de Bob até Dana, do mesmo jeito, perseguindo ponteiros.
mark DANA | Dana está a dois saltos de Alice: uma amiga de um amigo, ainda fora do conjunto de resultados de um salto.
traverse CAROL EVE | O mesmo segundo salto do lado de Carol no grafo.
mark EVE | Eve também é amiga de uma amiga.
traverse DANA FRANK | Um terceiro salto, a três graus de distância de Alice.
mark FRANK | Por mais longe que o padrão de comprimento variável KNOWS* chegue, todo salto é uma perseguição de ponteiro, nunca um join; esse é o motivo mecânico de as consultas com forma de grafo continuarem rápidas à medida que ficam mais profundas.
```

### `MERGE`, e as duas armadilhas dele

O `MERGE` acha, ou cria se não existir.

**Primeira armadilha: ele procura o padrão inteiro.** A Ana já existia. Fiz:

```cypher
MERGE (a:Person {name: 'Ana'})-[:FRIEND_OF]->(c:Person {name: 'Eva'});
```

Como aquela amizade não existia, ele criou **tudo**, inclusive uma segunda Ana. Faça por partes:

```cypher
MERGE (a:Person {name: 'Ana'})
MERGE (c:Person {name: 'Eva'})
MERGE (a)-[:FRIEND_OF]->(c);
```

**Segunda armadilha: pedidos simultâneos.** Crie a regra antes dos primeiros dados:

```cypher
CREATE CONSTRAINT user_email FOR (u:User) REQUIRE u.email IS UNIQUE;
```

| 20 `MERGE` ao mesmo tempo | Usuários |
|---|---|
| Sem a regra | **3** |
| Com a regra | 1 |

A regra também cria o índice. E, se já houver repetidos, ela não é criada.

### Atualizar e apagar

```cypher
MATCH (u:User {email: $email}) SET u += {name: 'Ana Silva'};
MATCH (u:User {email: $email}) DETACH DELETE u;
```

- `SET u = {...}` **apaga** as outras propriedades. `SET u += {...}` só muda as que você deu.
- `DELETE` de um nó com relacionamentos dá erro. `DETACH DELETE` apaga eles também.
- Um erro no nome do rótulo não é um erro: `:Persn` devolveu 0, só com um aviso.

Passe sempre os valores com `$email`. Juntando texto, consegui listar outro usuário com a injeção de `' OR 1=1`.

### Um grafo é mais rápido?

Amigos a uma distância de N, comparando com PostgreSQL 18 com índice:

| Busca | Neo4j | PostgreSQL |
|---|---|---|
| 1 a 4 níveis, 792 pessoas | 6 ms | 1 ms |
| Menor caminho entre duas pessoas | **6 ms** | 121 ms |

O tempo do Neo4j inclui a chamada HTTP, de cerca de 5 ms. Para um número **fixo** de níveis, o SQL também faz bem. O grafo ganha quando você não sabe quantos passos há, e na simplicidade: o caminho coube em uma linha, contra uma busca recursiva.

## Trade-offs

- **A edição gratuita** tem um banco, sem papéis para permissões e sem grupo de servidores.
- **Somas sobre tudo** (vendas por mês) são trabalho para outro banco.

## Documentation Links

- [Eric Redmond e Jim R. Wilson, "Seven Databases in Seven Weeks", 2ª edição (Pragmatic Bookshelf, 2018): Capítulo 6, "Neo4J", Introdução e Dia 1: "Graphs, Cypher, and CRUD"](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/): doc
- [Neo4j Documentation: Cypher Manual: Clauses (CREATE, MATCH, WHERE, RETURN, MERGE, DELETE, DETACH DELETE)](https://neo4j.com/docs/cypher-manual/current/clauses/): doc
- [Neo4j Documentation: Managing Indexes](https://neo4j.com/docs/cypher-manual/current/indexes/search-performance-indexes/managing-indexes/): doc
- [Neo4j Documentation: Constraints: Examples](https://neo4j.com/docs/cypher-manual/current/constraints/examples/): doc
- [Neo4j Documentation: GQL Conformance](https://neo4j.com/docs/cypher-manual/current/appendix/gql-conformance/): doc
- [Neo4j Blog: openCypher, GQL, and the Cypher Implementation](https://neo4j.com/blog/cypher-and-gql/opencypher-gql-cypher-implementation/): doc
- [ISO/IEC 39075:2024: Information technology, Database languages, GQL](https://www.iso.org/standard/76120.html): doc
