---
version: 1.1
updatedAt: 2026-12-24
title: "Estratégias do DynamoDB para Relacionamentos Muitos-para-Muitos"
summary: Alunos e cursos no DynamoDB: um item por relação, e um índice que lê ao contrário.
---
## Objective

Um aluno faz vários cursos, e um curso tem vários alunos. Você precisa da lista dos dois lados. No DynamoDB isso se resolve com um item por matrícula, e um índice que lê os mesmos itens ao contrário. Esta lição mostra isso funcionando, e dois erros comuns.

## Use Cases

- Alunos e cursos, atores e filmes, usuários e grupos.
- Listar "quem curtiu isto" e "o que eu curti".
- Decidir se a relação é complexa demais para o DynamoDB.

## Deep Dive

Rodei os exemplos no *DynamoDB Local*.

### Um item por relação

```javascript
const enrollment = {
  PK: "COURSE#1", SK: "STUDENT#1",
  GSI1PK: "STUDENT#1", GSI1SK: "COURSE#1",
  grade: 9
}
```

A tabela responde um lado, e o índice responde o outro:

| Busca | Resultado |
|---|---|
| Tabela, `PK = COURSE#1` | `STUDENT#1`, `STUDENT#2`, e o curso |
| Índice, `GSI1PK = STUDENT#1` | o aluno, `COURSE#1`, `COURSE#2` |

O que pertence à relação, como a nota, fica neste item. Acompanhe em um exemplo completo, com filmes e atores:

```viz
type: graph
node MTOY ToyStory 0 1
node MCAST CastAway 0 4
node RTA Role1 2 0
node RTH Role2 2 2
node RCH Role3 2 4
node AALLEN Allen 4 0
node AHANKS Hanks 4 3
edge MTOY RTA directed
edge MTOY RTH directed
edge MCAST RCH directed
edge AALLEN RTA directed
edge AHANKS RTH directed
edge AHANKS RCH directed
---
visit MTOY | Query na tabela base com PK = MOVIE#ToyStory. O primeiro item de volta é o próprio item Movie (SK = MOVIE#ToyStory), carregando os atributos mutáveis -- receita de bilheteria, nota no IMDB.
traverse MTOY RTA | Mesma item collection, então a mesma resposta de Query: Role1, SK = ACTOR#TimAllen. Ordena antes de ACTOR#TomHanks, então vem primeiro.
visit RTA | Um item Role É a aresta. Ele guarda só o que é verdade sobre a atuação -- o personagem interpretado, a ordem de créditos -- e nada disso nunca muda.
traverse MTOY RTH | Próximo item na collection: Role2, SK = ACTOR#TomHanks.
visit RTH | Um Query agora retornou o Movie mais todo Role nele. Sem join, sem uma segunda chamada: a pré-junção foi materializada no momento da escrita.
mark MCAST | Cast Away fica sob uma partition key diferente, então esse Query nunca o leu e nunca foi cobrado por ele.
visit AHANKS | Direção oposta agora: Query no índice invertido (PK do índice = SK, SK do índice = PK) com ACTOR#TomHanks. Seu item Actor, com seus próprios atributos mutáveis, volta primeiro.
traverse AHANKS RTH | No índice, Hanks e seus itens Role compartilham uma item collection. Role2 de novo -- exatamente o mesmo item físico, lido do outro lado.
traverse AHANKS RCH | E Role3, seu papel em Cast Away. Um Query: o ator mais todo filme em que esteve.
visit RCH | Nada foi duplicado para fazer ambas as direções funcionarem. Só as chaves foram reorganizadas pelo índice.
traverse MCAST RCH | Percorrer Role3 de volta na outra direção chega ao item Movie de Cast Away -- o nó Hanks compartilhado é o que torna isso muitos-para-muitos em vez de dois um-para-muitos separados.
visit MCAST | A própria collection de Cast Away na tabela base responde "quem estava em Cast Away" com seu próprio Query único, assim como Toy Story fez.
traverse AALLEN RTA | A collection de Tim Allen no índice guarda só Role1 -- um ator com um crédito é só o caso degenerado da mesma forma.
visit AALLEN | Sete itens, duas chamadas Query, todo nó alcançado. Isso é toda a lista de adjacência.
```

### O nome do outro lado

A lista do aluno traz `COURSE#1`, mas não o título. Duas saídas:

- **Copiar o título** para a matrícula, se ele quase nunca muda.
- **Buscar os títulos depois**, com `BatchGet`: até 100 por vez.

Com o `BatchGet`, compare o que você pediu com o que veio: pedi dois, um não existia, e veio um, sem erro. Os itens também chegam fora de ordem, e podem faltar em `UnprocessedKeys`: peça de novo.

### Curtidas, e o contador

Evite a curtida dupla e guarde o total, na mesma transação:

```javascript
await db.send(new TransactWriteCommand({
  TransactItems: [
    { Put: {
        TableName: "app",
        Item: { PK: "REPO#1", SK: "STAR#ana" },
        ConditionExpression: "attribute_not_exists(PK)"
    } },
    { Update: {
        TableName: "app",
        Key: { PK: "REPO#1", SK: "REPO" },
        UpdateExpression: "ADD stars :one",
        ExpressionAttributeValues: { ":one": 1 }
    } }
  ]
}))
```

A segunda tentativa da mesma pessoa foi recusada, e o total continuou em 1.

### Os dois erros

- **Uma lista de identificadores em cada lado.** Você precisa atualizar dois itens, eles crescem sem limite, e um dia discordam.
- **Dois itens por relação, sem transação.** Se o segundo falha, o aluno vê o curso, mas o curso não vê o aluno. Com o índice, há um só item.

### Quando não usar o DynamoDB

"Amigos dos meus amigos que gostam dos mesmos filmes" atravessa a relação várias vezes. Cada passo é um conjunto de buscas. Para isso existem os bancos de grafos, como o Neo4j, ou um `JOIN` em SQL.

## Trade-offs

- **O índice vem um pouco atrasado.** Depois de matricular, a lista do aluno pode levar milissegundos para mostrar.
- **Um item muito popular** (um grupo com milhões) é uma partição quente.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 12, "Strategies for many-to-many relationships", p. 200-214](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Best Practices for Modeling Relational Data in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-relational-modeling.html) - doc
- [AWS Documentation, Best Practices for Managing Many-to-Many Relationships (adjacency list, materialized graph)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-adjacency-graphs.html) - doc
- [AWS Documentation, Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html) - doc
- [AWS Documentation, BatchGetItem API reference (100 item / 16 MB limits)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_BatchGetItem.html) - doc
