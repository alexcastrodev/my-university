---
version: 1.1
updatedAt: 2026-12-24
title: "Além dos Bancos Relacionais: O Teorema CAP e os Trade-offs do Cassandra"
summary: O teorema CAP sem mistério: recusar pedidos ou responder com dados velhos quando a rede falha.
---
## Objective

Quando os dados estão em vários servidores e a rede entre eles falha, você precisa escolher: recusar pedidos, ou responder com algo que pode estar velho. Isso é o teorema CAP. Esta lição o explica sem mistério, e mostra que no Cassandra a escolha é feita em cada pedido.

## Use Cases

- Entender o que a "consistência eventual" custa na prática.
- Escolher um banco pelo que acontece na falha.
- Responder à pergunta sobre CAP em uma entrevista.

## Deep Dive

Rodei os exemplos com Cassandra 5.0 e três nós.

### Por que sair de um servidor

Primeiro, esgote o simples: índices, um cache, uma máquina maior, uma cópia só para leitura. Eles resolvem a maioria dos casos. O que não resolvem é **escrever** mais do que uma máquina aguenta, ou continuar escrevendo quando ela cai. A partir daí, os dados vão para vários servidores, e o problema desta lição começa.

### O teorema

```mermaid
flowchart LR
    F{"A rede entre<br/>os nós falhou"} -->|"manter a consistência"| C["Recusa pedidos no<br/>lado menor"]
    F -->|"manter a disponibilidade"| A["Responde tudo, e corrige<br/>as diferenças depois"]
```

- **C**, consistência: toda leitura vê a última escrita.
- **A**, disponibilidade: todo nó vivo responde.
- **P**, tolerância a uma falha de rede entre os nós.

É comum ler "escolha dois de três". Não é bem isso: a rede **vai** falhar, então P não é uma escolha. A pergunta é o que fazer **durante** a falha: C ou A.

### No Cassandra, você escolhe por pedido

Com três cópias e dois nós fora:

| Pedido | Resultado | Escolha |
|---|---|---|
| Gravar com `QUORUM` | erro: `Cannot achieve consistency level` | C |
| Gravar com `ONE` | aceito, em uma cópia | A |

O mesmo banco, no mesmo segundo. Para o saldo de um cliente, o erro é melhor. Para uma medida de temperatura, aceitar é melhor.

### O preço da disponibilidade

Gravei com um nó fora, e ele voltou sem a escrita. Lendo por ele com `ONE`:

| | Achou o dado |
|---|---|
| Antes | **1 de 8 vezes** |
| Depois de uma leitura com `QUORUM` | 8 de 8 |

A leitura com a maioria percebeu a diferença, e a corrigiu. É isso que "eventual" quer dizer: vai ficar certo, e até lá depende de a quem você pergunta.

### E sem falha?

Mesmo com tudo funcionando, há uma troca: esperar mais cópias é mais lento. Isso é o PACELC, uma extensão do CAP: **se** há uma falha, A ou C; **senão**, velocidade ou consistência. É a troca que você faz todo dia.

### Os outros

| | Na falha da rede |
|---|---|
| Cassandra, DynamoDB (leitura comum) | responde |
| MongoDB, PostgreSQL com réplica, etcd | o lado sem maioria recusa escritas |

## Trade-offs

- **O CAP não fala de transações,** nem de velocidade. "Consistência" aqui não é o C do ACID.
- **O eventual pede trabalho da tela:** depois de salvar, mostre o valor que o usuário mandou, e não o leia de novo de qualquer cópia.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 1, "Beyond Relational Databases" ("What's Wrong with Relational Databases?" through "The Rise of NoSQL")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781098115159/) - doc
- [Apache Cassandra Documentation, Guarantees (CAP theorem, Cassandra as AP, eventual consistency)](https://cassandra.apache.org/doc/latest/cassandra/architecture/guarantees.html) - doc
- [Seth Gilbert and Nancy Lynch, "Brewer's Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services" (ACM SIGACT News, 2002)](https://www.comp.nus.edu.sg/~gilbert/pubs/BrewersConjecture-SigAct.pdf) - doc
- [Eric Brewer, "CAP Twelve Years Later: How the 'Rules' Have Changed" (IEEE Computer, 2012)](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/) - doc
- [Daniel Abadi, "Consistency Tradeoffs in Modern Distributed Database System Design" (PACELC, IEEE Computer, 2012)](https://www.cs.umd.edu/~abadi/papers/abadi-pacelc.pdf) - doc
