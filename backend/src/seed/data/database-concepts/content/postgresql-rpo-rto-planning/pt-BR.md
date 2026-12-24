---
version: 1.1
updatedAt: 2026-12-24
title: "Planejamento de RPO e RTO para um Cluster PostgreSQL de Alta Disponibilidade"
summary: Quanto dado você pode perder e quanto tempo pode ficar parado (RPO e RTO), com tempos medidos no PostgreSQL para cada escolha.
---
## Objective

Antes de escolher servidores, responda a duas perguntas: quanto dado você pode perder, e quanto tempo pode ficar parado? Elas se chamam **RPO** e **RTO**. Esta lição transforma as respostas em configurações, com os tempos que medi.

## Use Cases

- Decidir se um backup diário basta.
- Explicar ao negócio quanto custa cada nível.
- Descobrir se o seu tempo real de recuperação cabe no que foi prometido.

## Deep Dive

Medi tudo com PostgreSQL 17, com bancos pequenos e na mesma máquina. Use os números para comparar, e meça os seus.

### RPO: quanto você pode perder?

| O que você tem | Você perde, no máximo |
|---|---|
| `pg_dump` toda noite | um dia |
| Backup com o envio dos arquivos de WAL | o último arquivo ainda não enviado |
| Réplica assíncrona | os últimos instantes, normalmente milissegundos |
| Réplica síncrona | nada, se um servidor sobreviver |

O `archive_timeout = 60s` limita a segunda linha a cerca de um minuto, mesmo com poucas escritas.

Repare que uma réplica não protege contra um `delete` sem `where`: ela copia o erro. Você precisa dos **dois**, réplica e backup.

### RTO: quanto tempo pode ficar parado?

| Evento | Tempo sem escrita no meu teste |
|---|---|
| Reinício para uma atualização menor | 0,8 s |
| Troca planejada com o Patroni | 1,4 s |
| Principal morto, o Patroni decide sozinho | **23 s** |
| Restaurar o backup depois de um erro | 0,6 s, com 2 milhões de linhas |

O último cresce com o tamanho. Copiar 1 TB a 200 MB/s leva 1 hora e 23 minutos, antes de aplicar as mudanças. E, sem automação, some o tempo de alguém acordar, entender e decidir. Essa quase sempre é a maior parte.

### Quanto custa não perder nada

Com uma réplica síncrona, cada commit espera o outro servidor. Na mesma máquina, fui de 13.804 para 9.076 commits por segundo. Entre cidades, cada commit também paga a viagem pela rede.

E com uma única réplica síncrona, quando ela para, as escritas param também. Use duas, e aceite a resposta de qualquer uma:

```ini
synchronous_standby_names = 'ANY 1 (r1, r2)'
```

Também pode ser por transação. O pagamento espera, e o log de acesso não:

```sql
begin;
set local synchronous_commit = off;
insert into access_log (path) values ('/home');
commit;
```

### Escreva em uma tabela

Para cada sistema, uma linha: quanto pode perder, quanto pode parar, o que garante isso hoje e a **data do último teste**. Uma data vazia quer dizer que ninguém sabe a resposta.

## Trade-offs

- **Zero é o número mais caro.** Pergunte quanto custa uma hora parada antes de pedir por ele.
- **Nem tudo precisa do mesmo nível.** Pedidos e relatórios podem ter respostas diferentes.
- **O banco é só uma parte.** Se a aplicação leva 5 minutos para iniciar, os 23 segundos não importam.

## Documentation Links

- [PostgreSQL 12 High Availability Cookbook, 3rd Edition (Packt, 2020), Chapter 1: "Architectural Considerations", p. 8-15](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [PostgreSQL Documentation: Synchronous Replication (synchronous_standby_names, quorum commit)](https://www.postgresql.org/docs/current/warm-standby.html#SYNCHRONOUS-REPLICATION) - doc
- [PostgreSQL 17 Release Notes: Incremental backup (pg_basebackup, pg_combinebackup)](https://www.postgresql.org/docs/17/release-17.html) - doc
