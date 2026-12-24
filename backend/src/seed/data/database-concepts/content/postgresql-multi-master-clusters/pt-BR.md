---
version: 1.1
updatedAt: 2026-12-24
title: "Clusters Multi-Master do PostgreSQL: Latência, Overhead de Malha e Failover com RTO Quase Zero"
summary: Dois PostgreSQL que aceitam escritas, um estoque que ficou errado sem nenhum erro, e o que usar no lugar.
---
## Objective

Dois servidores que aceitam escritas e trocam as mudanças parecem perfeitos: nenhuma parada, e cada usuário escreve perto. Montei um, vendi o mesmo produto nos dois ao mesmo tempo, e o estoque ficou **errado para sempre, sem nenhum erro**. Esta lição mostra por quê e o que usar no lugar.

## Use Cases

- Avaliar uma proposta de "ativo-ativo".
- Entender o que é um conflito de escrita.
- Saber em quais casos funciona de verdade.

## Deep Dive

Testei com dois PostgreSQL 17, só com o que vem nele.

```mermaid
flowchart LR
    U1[Lisboa] -->|escreve| A[(A)]
    U2[Porto] -->|escreve| B[(B)]
    A <-->|mudanças| B
```

### É possível montar

Desde o PostgreSQL 16, a replicação lógica tem o `origin = none`, que impede uma mudança de ir e voltar para sempre:

```sql
-- no A (e o contrário no B)
create publication p for all tables;

create subscription from_b
  connection 'host=b dbname=app user=replicator'
  publication p
  with (origin = none, copy_data = false);
```

Um `update` no A chegou ao B, e as mudanças seguem nos dois sentidos. Até aqui, tudo funciona.

### Duas vendas ao mesmo tempo

O estoque era 101. Ao mesmo tempo, antes de as mudanças serem trocadas, o A vendeu 30 e o B vendeu 50:

| | Esperado | O que ficou |
|---|---|---|
| Servidor A | 21 | **51** |
| Servidor B | 21 | **71** |

O que viaja é o valor final da linha, e não "subtraia 30". Cada um escreveu o valor do outro por cima do seu. Os dois estão errados, **são diferentes entre si**, e vão continuar assim. O log dos dois não tinha nenhum erro.

### Dois cadastros com o mesmo e-mail

Inseri `ana@x` nos dois, com ids diferentes. Os dois foram aceitos, porque cada um só olha para o próprio `unique`. Na hora da troca:

```text
ERROR:  duplicate key value violates unique constraint "u_email_key"
```

A replicação parou. Outra linha, sem nenhum problema, também não chegou, porque a fila espera alguém resolver o conflito à mão.

### O que as ferramentas fazem

| | Como resolve |
|---|---|
| pgEdge Spock, EDB PGD | regras: o mais recente ganha, ou soma as diferenças |
| PostgreSQL 18 | registra mais tipos de conflito, mas quem resolve ainda é você |
| CockroachDB, YugabyteDB, Spanner | uma votação por escrita: sem conflito, mas mais lento |

"O mais recente ganha" mantém os dois iguais, mas **perde uma das escritas**. Para um estoque, isso continua sendo um erro.

### Quando funciona

Quando a mesma linha nunca é escrita em dois lugares:

- cada cliente pertence a **uma** região, e só escreve lá;
- só linhas novas, com ids que não colidem (UUIDv7), como eventos e medições.

### O que quase todos precisam

| Você quer | Use |
|---|---|
| Não parar em uma falha | um principal e uma réplica, com Patroni: 23 s no meu teste |
| Não parar em uma manutenção | troca planejada: 1,4 s |
| Leitura rápida longe | réplicas em cada região |
| Mais escritas do que um servidor aguenta | divida por cliente (sharding) |

## Trade-offs

- **Não multiplica a capacidade de escrita.** Cada servidor precisa aplicar as escritas de todos.
- **Mudar uma tabela fica difícil:** a estrutura não é replicada e precisa mudar em todos os servidores, na ordem certa.
- **Se alguém propuser, pergunte:** "o que acontece se duas pessoas compram o último item?".

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 1, "Architectural Considerations", recipes "Incorporating multi-master" and "Leveraging multi-master", p. 34-41] - doc
- [PostgreSQL Documentation: Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html) - doc
- [PostgreSQL Documentation: Conflict Detection and Logging in Logical Replication](https://www.postgresql.org/docs/current/logical-replication-conflicts.html) - doc
- [EDB Postgres Distributed (PGD) Documentation](https://www.enterprisedb.com/docs/pgd/latest/) - doc
- [pgEdge: Spock multi-master engine re-licensed to the PostgreSQL License](https://www.pgedge.com/blog/pgedge-goes-open-source) - doc
