---
version: 1.2
updatedAt: 2026-12-24
title: "O Modelo de Dados do HBase, CRUD, e Administração de Tabela"
summary: Como o HBase guarda os dados, os comandos do dia a dia e três resultados que surpreendem.
---
## Objective

No HBase, apaguei a cidade "Lisbon" de um cliente, e a leitura passou a mostrar "Porto", que era a anterior. Apagar removeu só a última versão. Esta lição mostra como o HBase guarda os dados, os comandos do dia a dia, e os resultados que surpreendem.

## Use Cases

- Ler e gravar em um HBase que já existe.
- Escolher as famílias de colunas de uma tabela.
- Entender um filtro que devolve linhas demais.

## Deep Dive

Rodei tudo no `hbase shell`, com HBase 2.5.

### O formato dos dados

Uma tabela é um mapa em ordem. Cada valor tem um endereço com quatro partes:

| Parte | Exemplo | |
|---|---|---|
| Chave da linha | `ana` | sempre em ordem |
| Família | `info` | definida ao criar a tabela |
| Coluna | `city` | livre: cada linha pode ter as suas |
| Versão | data e hora | a mais recente ganha |

```ruby
create 'users', { NAME => 'info', VERSIONS => 3 }, { NAME => 'log', TTL => 86400 }

put 'users', 'ana', 'info:city', 'Porto'
put 'users', 'ana', 'info:city', 'Lisbon'
get 'users', 'ana'
```

Não há tipos: tudo é bytes. Uma coluna vazia não ocupa nada.

Uma coluna nova nasce ao gravar. Uma família nova, não: `Column family other does not exist`. Tenha uma ou duas famílias, separadas pelo uso: cada uma tem os próprios arquivos, `VERSIONS` e `TTL`.

### Ler

```ruby
get  'users', 'ana', { COLUMN => 'info:city', VERSIONS => 3 }
scan 'users', { STARTROW => 'u1', STOPROW => 'u2' }
scan 'users', { ROWPREFIXFILTER => 'u1' }
```

A ordem é de **texto**: `u1`, `u10`, `u11`, `u2`. Para números, complete com zeros: `u0001`.

A busca pela chave é rápida. Por outra coluna, o HBase lê a tabela inteira. Uma faixa de 100 linhas levou 2 ms; a tabela de 100.000 por uma coluna, 100 ms, e cresce com os dados. Não há índices secundários: use outra tabela, ou o Apache Phoenix, que acrescenta SQL.

### Três resultados que surpreendem

**1. O `delete` remove uma versão.**

| Comando | O que remove |
|---|---|
| `delete 'users', 'ana', 'info:city'` | a última versão: "Porto" voltou |
| `deleteall 'users', 'ana', 'info:city'` | a coluna inteira |
| `deleteall 'users', 'ana'` | a linha inteira |

**2. O filtro devolve linhas sem a coluna.** Busquei `n` igual a `u3`, e veio também uma linha que não tem `n`. Passe os dois últimos valores:

```ruby
scan 'users', { FILTER => "SingleColumnValueFilter('info', 'n', =, 'binary:u3', true, true)" }
```

**3. A data decide, e não a ordem de chegada.** Gravei `1` com data 1000 e depois `2` com data 500: a leitura devolveu `1`.

### Contar

```ruby
incr 'users', 'ana', 'info:visits', 1
```

Soma no servidor, sem perder nenhuma. Cada operação só tem garantia dentro de **uma linha**.

### Administrar

| Tarefa | Comando |
|---|---|
| Família nova, sem parar | `alter 'users', { NAME => 'extra' }` |
| Apagar uma tabela | `disable 'users'`, e depois `drop 'users'` |
| Copiar antes de uma mudança | `snapshot 'users', 'users-before'` |
| Recuperar | `clone_snapshot 'users-before', 'users'` |

O `drop` sem `disable` dá erro, de propósito. Apaguei uma tabela de 100.000 linhas, e o snapshot trouxe todas de volta em segundos: ele não copia os arquivos, só aponta para eles. Para um backup, leve-o a outro lugar com o `ExportSnapshot`.

## Trade-offs

- **Nomes curtos:** a chave, a família e a coluna se repetem em cada valor no disco. Use `d:t`, e não `measurements:temperature`.
- **A modelagem é pela busca,** como no Cassandra. Se você não conhece as buscas, não é a hora do HBase.

## Documentation Links

- [Eric Redmond and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018), Chapter 3, "HBase", Introduction and Day 1](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) - doc
- [Apache HBase Reference Guide](https://hbase.apache.org/book.html) - doc
- [Apache HBase Downloads](https://hbase.apache.org/downloads.html) - doc
- [Apache HBase, Project Information](https://hbase.apache.org/project-info.html) - doc
- [Google Cloud Bigtable Documentation](https://cloud.google.com/bigtable/docs) - doc
- [Pinterest Engineering, HBase Deprecation at Pinterest](https://medium.com/pinterest-engineering/hbase-deprecation-at-pinterest-8a99e6c8e6b7) - article
