---
version: 1.1
updatedAt: 2026-12-24
title: "Níveis de Consistência do Cassandra: Consistência Ajustável, Quóruns e Nós Coordenadores"
summary: Quantas cópias precisam responder no Cassandra, e o que funciona com um ou dois nós fora.
---
## Objective

Em cada pedido ao Cassandra, você diz quantas cópias precisam responder. Uma é mais rápida; a maioria garante que você lê o que escreveu. Esta lição dá a regra para escolher, com o que aconteceu quando parei os nós um a um.

## Use Cases

- Escolher o nível de cada operação.
- Entender o erro `Cannot achieve consistency level`.
- Configurar uma aplicação com dois data centers.

## Deep Dive

Rodei tudo com Cassandra 5.0, três nós e três cópias de cada dado (RF = 3).

### O teste

| Nós fora | `ONE` | `QUORUM` (2 de 3) | `ALL` |
|---|---|---|---|
| 0 | funciona | funciona | funciona |
| 1 | funciona | **funciona** | erro |
| 2 | funciona | erro | erro |

A escrita sempre vai para **todas** as cópias. O nível só diz quantas precisam confirmar para você receber o "ok". Acompanhe uma escrita com um nó fora:

```viz
type: graph
node CLIENT Client 0 3
node COORD Coord 2 3
node R1 R1 4 1
node R2 R2 4 3
node R3 R3 4 5
node HINT Hint 2 6
edge CLIENT COORD
edge COORD R1
edge COORD R2
edge COORD R3
edge COORD HINT directed
---
visit CLIENT | Um INSERT em CL=QUORUM. O keyspace tem RF=3, então Q = floor(3/2 + 1) = 2 réplicas precisam confirmar. O cliente se conecta a qualquer nó que quiser e não sabe nada sobre quais nós são donos dessa partição.
traverse CLIENT COORD | Qualquer nó ao qual o cliente se conectou se torna o coordenador para esta query. É um papel por query, não fixo -- a próxima query pode ser coordenada por um nó completamente diferente.
visit COORD | O coordenador faz o hash da partition key para um token e pergunta à estratégia de replicação do keyspace quem é dono desse intervalo de token. NetworkTopologyStrategy responde R1, R2, R3 -- três réplicas posicionadas em três racks diferentes.
traverse COORD R1 | Para uma escrita, o coordenador contata TODAS as réplicas, não apenas as duas que o quorum exige. O nível de consistência decide quantas precisam responder; ele nunca decide quantas são perguntadas.
traverse COORD R2 | R2 recebe a mesma mutação.
traverse COORD R3 | R3 também -- exceto que R3 está fora do ar, com seu switch de rack tendo falhado um minuto atrás. O coordenador ainda não sabe disso; ele descobre por não receber resposta.
visit R1 | R1 aplica a mutação e confirma. Isso é 1 dos 2 acks que o quorum exige. Em CL=ONE o coordenador já estaria retornando sucesso ao cliente aqui, com esse único ack.
visit R2 | R2 confirma. 2 de 2 -- quorum satisfeito, e a escrita é reportada como bem-sucedida ao cliente. R1 e R2 agora formam um conjunto que precisa se sobrepor a qualquer leitura QUORUM futura dessa partição.
mark R3 | R3 nunca responde. Em CL=ALL essa mesma escrita teria FALHADO por causa dessa única réplica silenciosa, mesmo que dois terços do conjunto de réplicas a tenham aceitado sem reclamar. Esse é o preço de disponibilidade do nível mais forte.
traverse COORD HINT | Como uma réplica dona desse dado perdeu a escrita, o coordenador escreve um hint: uma pequena nota registrando a mutação mais o fato de que ela pertence a R3.
visit HINT | O hint não é um nó no anel -- ele vive no próprio armazenamento de hints do coordenador. Não conta para o nível de consistência (apenas CL=ANY trata um hint isolado como uma escrita bem-sucedida) e é descartado assim que max_hint_window passa, três horas por padrão.
visit CLIENT | O sucesso retorna ao cliente. A linha está em 2 de 3 réplicas. R3 converge depois: por replay do hint assim que o gossip o reportar de volta como ativo, por read repair na próxima leitura de quorum que tocar nessa partição, ou por um repair rodado por um operador.
```

### A regra

Se as cópias escritas mais as cópias lidas passam do total, pelo menos uma das que você lê tem a última escrita:

`W + R > RF`

| Escrita | Leitura | Soma, com RF 3 | Sempre vê a última? |
|---|---|---|---|
| `QUORUM` | `QUORUM` | 4 | sim |
| `ALL` | `ONE` | 4 | sim, mas um nó fora para as escritas |
| `ONE` | `ONE` | 2 | **não** |

Testei a última: um nó voltou sem uma escrita, e ler por ele com `ONE` achou o dado em só **1 de 8** tentativas.

### Qual usar

- **`LOCAL_QUORUM` para escrever e para ler:** o padrão para quase tudo. É a maioria, só no seu data center.
- **`LOCAL_ONE`:** para medidas e contagens em que um valor velho não faz mal.
- **Evite `ALL`:** qualquer falha para tudo.

Com dois data centers, o `QUORUM` espera uma resposta do outro lado do oceano. O `LOCAL_QUORUM` não espera: o outro recebe logo depois.

```sql
CONSISTENCY LOCAL_QUORUM;
```

Isso é no `cqlsh`. Na aplicação, é uma configuração do driver: cuidado, porque o padrão é `LOCAL_ONE`.

### Um erro não quer dizer "não foi gravado"

Há dois erros diferentes:

| Erro | O que aconteceu |
|---|---|
| `Unavailable` | não havia nós suficientes, e ele nem tentou |
| `WriteTimeout` | tentou, e não recebeu confirmações suficientes: **pode ter gravado** |

Não há como desfazer. Faça uma escrita que possa ser repetida: o mesmo identificador, o mesmo valor.

### Quantas cópias

RF 3 é o normal. Com RF 2, a maioria é 2: qualquer nó fora para tudo. É pior que 3, e gasta mais que 1.

## Trade-offs

- **`QUORUM` não é uma transação.** Duas pessoas que leem 10 e gravam 11 perdem uma. Para isso, veja `cassandra-write-path-and-lightweight-transactions`.
- **O nível é por pedido.** Decida pela operação, e não para a aplicação inteira.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 6, "The Cassandra Architecture" (Replication Strategies through Anti-Entropy/Repair), p. 174-185](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Consistency (tunable consistency and consistency levels)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#tunable-consistency) - doc
- [Apache Cassandra Documentation, Data Replication (SimpleStrategy vs NetworkTopologyStrategy)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#replication-strategy) - doc
- [Apache Cassandra Documentation, CQL Data Definition (CREATE KEYSPACE replication options)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/ddl.html) - doc
- [Apache Cassandra Documentation, cassandra.yaml Configuration Reference (max_hint_window, guardrails, ideal_consistency_level)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) - doc
- [Apache Cassandra Documentation, Hints](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hints.html) - doc
- [Apache Cassandra Documentation, Repair](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html) - doc
- [Apache Cassandra Documentation, Transient Replication (experimental)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/transientreplication.html) - doc
