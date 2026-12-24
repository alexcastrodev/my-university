---
version: 1.2
updatedAt: 2026-12-24
title: "Manutenção do Cassandra: Repair, Operações de Nó e Backup"
summary: Reparo semanal, troca de nós e backup no Cassandra, com os comandos na ordem certa.
---
## Objective

Um Cassandra em produção pede três tarefas: reparo, troca de nós e backup. No meu teste, esvaziei uma tabela e trouxe de volta as 500 linhas com uma cópia; e tentei retirar um nó, e ele recusou até eu corrigir a configuração. Esta lição mostra os comandos, na ordem certa.

## Use Cases

- Montar o calendário de manutenção.
- Substituir um servidor que quebrou.
- Recuperar uma tabela apagada por engano.

## Deep Dive

Rodei tudo com Cassandra 5.0 e três nós.

### Reparo: toda semana

```bash
nodetool repair -pr app
```

Rode em **cada** nó, um por vez. O `-pr` faz cada um cuidar só da parte dele, sem repetir trabalho. Um nó que tinha perdido 200 linhas recuperou todas.

O prazo é o `gc_grace_seconds`: 10 dias. Se você passa dele, um dado apagado pode voltar. O Cassandra Reaper faz isso por você.

### Nós

| Situação | Comando |
|---|---|
| Acrescentar | inicie o nó novo com as *seeds* do grupo; depois, `nodetool cleanup` nos antigos |
| Retirar um que funciona | `nodetool decommission`, **nele** |
| Retirar um que morreu | `nodetool removenode <id>`, em outro |
| Substituir um que morreu | inicie o novo com `-Dcassandra.replace_address_first_boot=<ip antigo>` |

Substituir é melhor que retirar e acrescentar: os dados se movem uma vez só.

Tentei retirar um de três nós, com três cópias:

```text
Unsupported operation: Not enough live nodes to maintain replication factor
```

Precisei antes reduzir as cópias para 2, também nos keyspaces do sistema. Aí ele saiu, e uma leitura com `ALL` achou as 500 linhas. Não use a opção de forçar: ela deixa os dados com menos cópias do que você pediu.

### Backup

Uma cópia é instantânea: como os arquivos nunca mudam, ela só cria ligações para eles.

```bash
nodetool snapshot -t before-change app
nodetool listsnapshots
```

Quatro cuidados:

- Ela é de **um nó**. Rode em todos.
- Ela fica **no mesmo disco**. Copie para outro lugar, como o S3, ou não protege da perda da máquina.
- Guarde também o desenho das tabelas: `cqlsh -e "DESCRIBE KEYSPACE app"`.
- Ela impede que os arquivos antigos sejam apagados: o disco enche. Apague com `nodetool clearsnapshot`.

O Cassandra faz uma sozinho antes de `TRUNCATE` e `DROP` (`auto_snapshot`). Já salvou muita gente.

### Recuperar

Esvaziei a tabela, e em cada nó:

```bash
nodetool import app orders /backup/app/orders
```

As 500 linhas voltaram. A pasta precisa pertencer ao usuário `cassandra`, e a tabela precisa existir com o mesmo desenho.

Para outro grupo, com outro número de nós, use o `sstableloader`: ele manda cada linha ao dono certo. O Medusa automatiza tudo isso, com as cópias na nuvem.

**Treine todo mês.** Recupere em um grupo de teste, e conte.

### Atualizar a versão

Um nó por vez: `nodetool drain`, pare, troque, inicie, espere `UN`. Não faça reparos nem mude tabelas no meio. No fim, `nodetool upgradesstables`. Nunca pule uma versão grande.

## Trade-offs

- **Uma cópia por dia perde até um dia.** Cópias incrementais (`incremental_backups`) reduzem isso, e ocupam mais disco.
- **Três cópias dos dados não são um backup:** um `DELETE` por engano chega às três.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 12, "Maintenance" (Repair through Backup and Recovery)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Repair](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html) - doc
- [Apache Cassandra Documentation, Adding, Replacing, Moving and Removing Nodes](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/topo_changes.html) - doc
- [Apache Cassandra Documentation, Backups](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/backups.html) - doc
- [Apache Cassandra Documentation, Bulk Loading (sstableloader)](https://cassandra.apache.org/doc/latest/cassandra/managing/tools/sstable/sstableloader.html) - doc
- [Apache Cassandra Documentation, cassandra.yaml Configuration Reference (max_hint_window, gc_grace_seconds, auto_snapshot, incremental_backups)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html) - doc
- [CASSANDRA-10302, Track repair state for more reliable repair](https://issues.apache.org/jira/browse/CASSANDRA-10302) - doc
- [TLP / Cassandra Reaper](http://cassandra-reaper.io/) - doc
