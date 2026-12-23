---
version: 1.1
updatedAt: 2026-12-23
title: "PostgreSQL: MVCC, VACUUM e níveis de isolamento"
summary: "Por que um UPDATE grava uma linha nova, como uma transação esquecida incha o banco inteiro, e quais anomalias READ COMMITTED e REPEATABLE READ deixam passar."
---
## Objective

Entender que no PostgreSQL um `UPDATE` não altera uma linha: ele grava uma nova versão. Daí vêm três coisas que todo desenvolvedor encontra: tabelas que crescem sem dados novos, o `VACUUM`, e transações que leem um valor antigo e gravam um errado.

## Use Cases

- Uma tabela com 100 mil linhas ocupa 46 MB, quando deveria ocupar 4 MB.
- Duas requisições ao mesmo tempo descontam do mesmo saldo, e um dos descontos some.
- O `VACUUM` roda e não libera nada, por causa de uma transação que alguém esqueceu aberta.

## Deep Dive

Medido no PostgreSQL 18.

### Um UPDATE grava outra linha

```sql
SELECT ctid, xmin, bal FROM acc;    -- (0,1)  907  100
UPDATE acc SET bal = 90;
SELECT ctid, xmin, bal FROM acc;    -- (0,2)  908   90
```

`ctid` é a posição física, e ela mudou. A versão antiga continua na posição `(0,1)`, marcada como encerrada pela transação 908. Quem começou antes continua a vê-la. Isso é o **MVCC**: quem lê não bloqueia quem grava, e quem grava não bloqueia quem lê.

### As versões antigas ocupam espaço

| Momento (tabela de 100 mil linhas) | Tamanho |
|---|---|
| início | 4,3 MB |
| depois de 10 atualizações de todas as linhas | 46 MB |
| depois do `VACUUM` | 46 MB |
| mais 5 atualizações | 46 MB |
| depois do `VACUUM FULL` | 4,3 MB |

O `VACUUM` não encolhe o arquivo: ele marca o espaço como **reutilizável**. Por isso mais 5 atualizações não fizeram a tabela crescer. Só o `VACUUM FULL` devolve o espaço, e ele tranca a tabela contra tudo, leituras inclusive, enquanto trabalha. O autovacuum faz o `VACUUM` comum por você. Não o desligue.

### A transação esquecida

O `VACUUM` só pode remover versões que ninguém mais consegue ver. Com outra sessão com uma transação aberta, mesmo sobre uma tabela diferente:

```
tuples: 0 removed, 200000 remain, 100000 are dead but not yet removable
```

Depois que aquela transação terminou:

```
tuples: 100000 removed, 100000 remain, 0 are dead but not yet removable
```

Uma conexão "idle in transaction" por horas faz o banco inteiro inchar. Defina um limite: `idle_in_transaction_session_timeout = '1min'`. E não chame uma API externa no meio de uma transação.

### Atualizar uma coluna sem índice é mais barato

Se nenhuma coluna indexada muda e há espaço livre na mesma página, o PostgreSQL faz uma atualização **HOT**, que não toca nos índices. No teste, 5.000 de 5.000 atualizações de uma coluna sem índice foram HOT, e nenhuma das 5.000 em uma coluna indexada. Em tabelas com muitas atualizações, deixe folga com `fillfactor = 70` ou parecido, e pense duas vezes antes de indexar uma coluna que muda o tempo todo.

### A atualização perdida

Duas sessões leem o saldo 100 e cada uma desconta 10:

```sql
SELECT bal FROM acc WHERE id = 1;            -- as duas leem 100
UPDATE acc SET bal = 90 WHERE id = 1;        -- valor calculado na aplicação
```

Em `READ COMMITTED`, o padrão, o saldo final foi **90**, não 80. Nenhum erro apareceu. Três formas de corrigir:

| Correção | Resultado |
|---|---|
| `UPDATE acc SET bal = bal - 10` | 80 |
| `SELECT ... FOR UPDATE` antes de calcular | 80 |
| `REPEATABLE READ` | a segunda recebe `could not serialize access due to concurrent update` e precisa repetir |

Prefira a primeira sempre que a conta couber no SQL.

### Write skew: a regra que envolve duas linhas

A regra: pelo menos uma pessoa médica de plantão. Ana e Bia, ao mesmo tempo, veem 2 de plantão, e cada uma tira **a si mesma**:

| Nível | De plantão no fim |
|---|---|
| `REPEATABLE READ` | **0** |
| `SERIALIZABLE` | 1, e uma sessão recebe um erro |

Cada uma alterou uma linha diferente, então não há conflito a detectar em `REPEATABLE READ`. Berenson et al. descreveram essa anomalia em 1995, ao definir o snapshot isolation. O `SERIALIZABLE` a detecta:

```
ERROR:  could not serialize access due to read/write dependencies among transactions
HINT:  The transaction might succeed if retried.
```

Ports e Grittner descrevem como esse nível foi implementado no PostgreSQL. Ele não tranca as leituras, e nos testes deles o desempenho ficou "only slightly below that of snapshot isolation" (só um pouco abaixo do snapshot isolation).

### Quem usa esses níveis precisa repetir

`REPEATABLE READ` e `SERIALIZABLE` recusam transações como parte do funcionamento normal. O erro tem o código `40001`. A aplicação precisa repetir **a transação inteira**, leituras inclusive, com um limite de tentativas e uma pequena espera aleatória.

### Quanto custa o SERIALIZABLE

16 conexões, cada transação lendo duas linhas e mudando uma, em uma tabela com 10 mil:

| Nível | Transações por segundo | Repetidas |
|---|---|---|
| `READ COMMITTED` | 39.036 | 0% |
| `REPEATABLE READ` | 39.020 | 0,1% |
| `SERIALIZABLE` | 36.744 | 0,1% |
| `SERIALIZABLE`, tabela **sem índice** | **692** | **72%** |

O custo foi de 6%, desde que haja um índice. Sem ele, cada leitura percorre a tabela inteira, o PostgreSQL registra que a transação leu **tudo**, e qualquer escrita vira um conflito. Se as repetições subirem, procure primeiro uma varredura sequencial.

## Trade-offs

- **O `SERIALIZABLE` só protege se todos o usarem.** Uma transação em `READ COMMITTED` que mexe nos mesmos dados fica fora da verificação.
- **Uma trava explícita é mais simples quando o conflito é conhecido.** `SELECT ... FOR UPDATE` em uma linha "mãe" resolve muitas regras sem repetição, em troca de uma fila.
- **Uma restrição é melhor que um nível.** `UNIQUE`, `CHECK` e `EXCLUDE` valem em qualquer nível, e ninguém esquece de usá-las.
- **Snapshots não são de graça.** Quanto mais longa a transação, mais versões antigas o banco inteiro precisa guardar. Para um relatório longo, use uma réplica.

## Documentation Links

- [PostgreSQL Documentation: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
- [PostgreSQL Documentation: Routine Vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html) - doc
- [PostgreSQL Documentation: Heap-Only Tuples (HOT)](https://www.postgresql.org/docs/18/storage-hot.html) - doc
- [Ports e Grittner, "Serializable Snapshot Isolation in PostgreSQL", VLDB 2012](https://arxiv.org/abs/1208.4179) - paper
- [Berenson et al., "A Critique of ANSI SQL Isolation Levels", SIGMOD 1995](https://doi.org/10.1145/223784.223785) - paper
