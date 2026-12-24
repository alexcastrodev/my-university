---
version: 1.2
updatedAt: 2026-12-24
title: "Arquitetura Distribuída do Cassandra: Gossip, Snitches, Tokens e Nós Virtuais"
summary: Como um nó do Cassandra sabe onde está cada dado e quem está vivo, sem um chefe.
---
## Objective

Como um nó sabe onde está um dado, sem perguntar a um chefe? Ele calcula. E como sabe quem está vivo? Eles conversam entre si a cada segundo. Esta lição mostra esses dois mecanismos, e o que eles mudam no jeito de montar o grupo.

## Use Cases

- Ler a saída do `nodetool status`.
- Decidir em quais racks ou zonas colocar os nós.
- Entender o que acontece ao acrescentar um nó.

## Deep Dive

Rodei os exemplos com Cassandra 5.0 e três nós.

### Quem tem este dado?

```mermaid
flowchart LR
    K["sensor = 's1'"] --> H["Calcula o token,<br/>um número"]
    H --> N["Olha o mapa: qual<br/>nó tem essa faixa?"]
    N --> A["Nó 1"]
    N --> B["Nó 2"]
    N --> C["Nó 3"]
```

Uma função transforma a partition key em um número, o *token*. Cada nó cuida de faixas de números. Como todos os nós têm o mapa inteiro, qualquer um encaminha o pedido direto aos donos, sem passar pelos outros.

```sql
SELECT token(sensor), sensor FROM app.readings LIMIT 3;
```

Você também vê os donos de uma chave:

```bash
nodetool getendpoints app readings s1
```

### Várias faixas por nó

Cada nó tem 16 faixas pequenas, e não uma grande (`num_tokens: 16`). Quando um nó entra, ele recebe um pouco de cada um dos outros, e não metade de um só.

No meu grupo recém-criado, o `nodetool status` mostrou uma divisão de 76%, 59% e 65%: não é perfeita, e soma mais de 100% porque há mais de uma cópia. Com três cópias em três nós, cada um tem 100% dos dados.

### Quem está vivo?

A cada segundo, cada nó conversa com até três outros, e troca o que sabe. É o *gossip*: a notícia se espalha como um boato, sem um centro.

Se um nó para de responder, os outros o marcam como fora (`DN`). No meu teste, levou menos de 25 segundos:

```text
DN  172.27.0.4  ...  r3
UN  172.27.0.3  ...  r2
UN  172.27.0.2  ...  r1
```

`U` ou `D` é vivo ou fora. `N` é normal, `J` entrando, `L` saindo.

### Seeds

Um nó novo precisa conhecer alguém para entrar na conversa: são as *seeds*, dois ou três endereços na configuração. Elas não são chefes, e se caem, o grupo continua. Só a entrada de nós novos para.

### Racks e data centers

Você diz a cada nó onde ele está, em `cassandra-rackdc.properties`:

```text
dc=dc1
rack=r1
```

Com isso, o Cassandra coloca cada cópia em um rack diferente. Na nuvem, use a zona de disponibilidade como rack: três zonas, três cópias, e uma zona inteira pode cair.

Para isso, use sempre `NetworkTopologyStrategy`. A `SimpleStrategy` ignora os racks.

## Trade-offs

- **O `num_tokens` não é mudado depois** em um nó com dados. Deixe em 16.
- **Acrescente um nó por vez.** Depois, rode `nodetool cleanup` nos antigos: até lá eles guardam as cópias que não são mais deles.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 6, "The Cassandra Architecture" (Data Centers and Racks through Partitioners)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Dynamo: Gossip, Failure Detection, Snitches, Token Ring, and Virtual Nodes](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html) - doc
- [Apache Cassandra Documentation, Snitch](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/snitch.html) - doc
- [Apache Cassandra Documentation, cassandra.yaml Configuration Reference (num_tokens, endpoint_snitch, partitioner)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) - doc
- [Apache Cassandra Documentation, Adding, Replacing, Moving and Removing Nodes](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/topo_changes.html) - doc
- [CASSANDRA-13701, Lower default num_tokens](https://issues.apache.org/jira/browse/CASSANDRA-13701) - doc
