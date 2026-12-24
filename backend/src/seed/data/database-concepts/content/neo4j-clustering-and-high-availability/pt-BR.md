---
version: 1.2
updatedAt: 2026-12-24
title: "Clustering no Neo4j: Do HA Master-Slave ao Causal Clustering"
summary: Como um grupo de servidores Neo4j funciona, o que garante, e os limites da edição gratuita.
---
## Objective

Com um só Neo4j, se a máquina para, tudo para. Um grupo resolve isso, mas há um detalhe antes de tudo: ele só existe na edição **paga**. Esta lição mostra como o grupo funciona hoje, o que ele garante quando um servidor cai, e o que fazer na gratuita.

## Use Cases

- Planejar um Neo4j que não pode parar.
- Entender por que uma leitura não viu uma escrita recente.
- Escolher entre um grupo, um serviço gerenciado e um servidor só.

## Deep Dive

O comportamento do grupo vem da documentação do Neo4j: ele exige uma licença paga, e eu não o testei. Os limites da edição gratuita eu testei, na versão 2026.11.

### Dois papéis

```mermaid
flowchart LR
    A["Aplicação<br/>neo4j://"] -->|"grava"| L["Primário, líder"]
    A -->|"lê"| S1["Secundário"]
    A -->|"lê"| S2["Secundário"]
    L -->|"espera a maioria"| P1["Primário"]
    L -->|"espera a maioria"| P2["Primário"]
    L -.->|"manda depois"| S1
    L -.->|"manda depois"| S2
```

- **Primário:** vota e confirma as escritas. Um deles é o líder.
- **Secundário:** uma cópia para leitura. Não vota, e pode estar um pouco atrasado.

Uma escrita só é confirmada quando a maioria dos primários a tem:

| Primários | Pode perder |
|---|---|
| 1 | 0 |
| 3 | 1 |
| 5 | 2 |

Se a maioria some, o banco fica só para leitura, em vez de aceitar escritas que poderiam se perder. Quando o líder cai, os outros escolhem um novo sozinhos. É o mesmo algoritmo do etcd, o Raft.

Os papéis são por banco, e não por máquina:

```cypher
CREATE DATABASE sales TOPOLOGY 3 PRIMARIES 2 SECONDARIES;
```

### A aplicação

Use o endereço `neo4j://`, e não `bolt://`. O primeiro conhece o grupo: manda escritas ao líder e leituras aos secundários. O segundo fala com um servidor só, e as escritas falham se ele não for o líder.

Diga o que cada operação faz, e use as funções que repetem sozinhas:

```python
with driver.session(database="sales") as session:
    session.execute_write(lambda tx: tx.run(
        "MERGE (u:User {email: $email})", email="ana@example.com").consume())
    count = session.execute_read(lambda tx: tx.run(
        "MATCH (u:User) RETURN count(u) AS n").single()["n"])
```

A função pode rodar duas vezes, se o líder mudar no meio. Não mande e-mails dentro dela.

### Ler o que você acabou de gravar

Um secundário pode estar atrasado. A solução é o *bookmark*: um marcador da última escrita, que a leitura leva, e o servidor espera até chegar lá.

Dentro da mesma sessão é automático, como no exemplo acima. Entre duas sessões diferentes, ou dois serviços, você precisa passá-lo adiante (`session.last_bookmarks()`).

### Na edição gratuita

| Tentei | Resultado |
|---|---|
| `CREATE DATABASE x` | `Unsupported administration command` |
| `CREATE ROLE x` | `Unsupported administration command` |
| Regra que exige uma propriedade | `requires Neo4j Enterprise Edition` |

Não há grupo, nem backup com o banco ligado. O que resta:

```bash
neo4j stop
neo4j-admin database dump neo4j --to-path=/backups
neo4j start
```

Faça toda noite, leve o arquivo a outra máquina, e treine com `neo4j-admin database load`. Para muitos sistemas, minutos parados por noite são aceitáveis, e mais simples que um grupo.

### O que mudou

Livros de antes de 2018 falam de *master* e *slave*, um modo em que as cópias também aceitavam escritas. Ele foi removido na versão 4. *Core* e *read replica*, da versão 4, são hoje *primary* e *secondary*.

## Trade-offs

- **Um grupo é para não parar, e para ler mais.** Não deixa as escritas mais rápidas: todas passam pelo líder.
- **O AuraDB**, o serviço gerenciado, cuida do grupo por você. Compare o preço dele com o da licença, três máquinas e alguém para operá-las.

## Documentation Links

- [Luc Perkins, Eric Redmond e Jim R. Wilson, "Seven Databases in Seven Weeks", 2ª edição (Pragmatic Bookshelf, 2018): Capítulo 6, "Neo4J", Dia 3: "Distributed High Availability", p. 202-207](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/): doc
- [Neo4j Operations Manual: Introduction: Neo4j clustering architecture](https://neo4j.com/docs/operations-manual/current/clustering/introduction/): doc
- [Neo4j Operations Manual: Leadership, routing, and load balancing](https://neo4j.com/docs/operations-manual/current/clustering/setup/routing/): doc
- [Neo4j Knowledge Base: Comparing HA and Causal Clusters](https://neo4j.com/developer/kb/comparing-ha-vs-causal-clusters/): doc
- [Neo4j: FAQ: Neo4j Enterprise Edition Is Moving to an Open Core Licensing Model](https://neo4j.com/open-core-and-neo4j/): doc
