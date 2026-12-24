---
version: 1.1
updatedAt: 2026-12-24
title: "Caminho de Escrita e Transações Leves no Cassandra"
summary: Como o Cassandra grava, por que apagar deixa a leitura lenta e quanto custa o IF NOT EXISTS.
---
## Objective

O Cassandra grava rápido porque nunca procura o valor antigo: só acrescenta o novo no fim. O preço aparece em dois lugares: apagar também é gravar, e conferir antes de gravar é caro. Esta lição mostra o caminho de uma escrita, e a operação `IF NOT EXISTS`.

## Use Cases

- Entender por que gravar é mais rápido que ler.
- Garantir um e-mail único.
- Saber quando o `BATCH` ajuda, e quando atrapalha.

## Deep Dive

Rodei tudo com Cassandra 5.0.

### O caminho, dentro de um nó

```mermaid
flowchart LR
    W["Escrita"] --> L["Commit log<br/>em disco"]
    L --> M["Memtable<br/>em memória"]
    M --> R["ok"]
    M -.->|"depois, quando enche"| S["SSTable<br/>em disco, em ordem"]
```

1. É gravada no fim de um arquivo, o *commit log*. Se a máquina cai, é recuperada dele.
2. Entra em uma tabela na memória, a *memtable*.
3. "ok".

Mais tarde, a memória é gravada no disco, já em ordem, em um arquivo que **nunca muda**: a *SSTable*. Como não há busca nem correção, o custo de uma escrita não aumenta com o tamanho da tabela.

Um detalhe: por padrão, o commit log vai para o disco a cada 10 segundos, e não a cada escrita. Se a máquina perde energia, aquele nó perde as últimas. As outras cópias salvam você, e é mais um motivo para `QUORUM`.

### Apagar é gravar

Um `DELETE` grava uma marca, a *tombstone* (lápide): "isto foi apagado". O dado só sai do disco depois. Gravei e apaguei 3.000 linhas na mesma partição, e pedi uma:

```text
Read 0 live rows and 3000 tombstone cells
```

Para não devolver nada, ele leu 3.000 marcas. Acima de 1.000 ele avisa; acima de 100.000, a leitura dá **erro**. Por isso uma fila no Cassandra dá errado.

### Só se não existir

```sql
INSERT INTO app.users (email, name) VALUES ('ana@example.com', 'Ana') IF NOT EXISTS;

UPDATE app.users SET name = 'Ana Silva' WHERE email = 'ana@example.com' IF name = 'Ana';
```

| Fiz | `[applied]` |
|---|---|
| Criar `ana@example.com` | `True` |
| Criar de novo, com outro nome | `False`, com os dados atuais |
| Seis ao mesmo tempo, com a mesma chave | um `True`, cinco `False` |

Chama-se *lightweight transaction* (transação leve), mas não é leve: os nós precisam concordar antes, com várias viagens entre eles. No meu grupo, uma escrita comum levou 0,5 ms, e estas, disputando a mesma chave, 51 ms.

- Olhe sempre o `[applied]`: uma recusa **não é um erro**.
- Só vale dentro de uma partição.
- Não misture, na mesma linha, escritas com e sem `IF`: a comum pode passar por cima da outra.
- Também precisa da maioria viva.

### `BATCH`

Garante que todas as escritas vão acontecer, mesmo se um nó cair. Serve para manter duas tabelas iguais. Não é uma transação: outra pessoa pode ver a metade. E não é para velocidade: para isso, mande escritas separadas em paralelo.

## Trade-offs

- **Um contador (`counter`) não pode ser repetido com segurança:** se dá timeout, você não sabe se somou.
- **Muito `IF`?** Se a maioria das escritas precisa conferir antes, o PostgreSQL faz isso melhor.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 9, "Writing and Reading Data" (Writing), p. 285-304](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Dynamo: Writes](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#writes) - doc
- [Apache Cassandra Documentation, Lightweight Transactions](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#lightweight-transactions) - doc
- [Apache Cassandra Documentation, Storage Engine (commit log, memtables, SSTables)](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html) - doc
- [Apache Cassandra Documentation, cassandra.yaml File Configuration](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) - doc
- [Apache Cassandra Documentation, Liberating cassandra.yaml Parameters' Names from Their Units](https://cassandra.apache.org/doc/4.1/cassandra/configuration/configuration.html) - doc
- [Apache Cassandra Blog, Apache Cassandra 4.1: New SSTable Identifiers](https://cassandra.apache.org/_/blog/Apache-Cassandra-4.1-New-SSTable-Identifiers.html) - doc
- [Apache Cassandra Wiki, CEP-14: Paxos Improvements](https://cwiki.apache.org/confluence/display/CASSANDRA/CEP-14:+Paxos+Improvements) - doc
- [CQL Reference, BATCH](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html#batch) - doc
