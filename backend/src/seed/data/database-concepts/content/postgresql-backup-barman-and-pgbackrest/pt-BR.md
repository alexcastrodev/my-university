---
version: 1.1
updatedAt: 2026-12-24
title: "Gerenciamento de Backups: Barman e pgBackRest"
summary: Um backup do PostgreSQL que volta a qualquer segundo, com uma recuperação real depois de um delete sem where.
---
## Objective

Alguém rodou `delete from orders`, sem `where`, às 14:32. Uma réplica não ajuda: ela também apagou tudo. Uma cópia de ontem à noite perde o dia inteiro. Esta lição monta um backup que volta a **qualquer segundo** e executa essa recuperação de verdade.

## Use Cases

- Recuperar o banco no instante anterior a um erro.
- Escolher entre `pg_dump`, pgBackRest e Barman.
- Verificar se o backup funciona mesmo.

## Deep Dive

Rodei tudo com PostgreSQL 17 e pgBackRest 2.60.

### Dois tipos de backup

| | `pg_dump` | pgBackRest ou Barman |
|---|---|---|
| Copia | os dados, como comandos | os arquivos, e cada mudança (WAL) |
| Volta para | a hora da cópia | **qualquer segundo** |
| Restaura | uma tabela, em qualquer versão | o servidor inteiro, mesma versão principal |
| 2 milhões de linhas | 2,3 s para salvar, 1,1 s para restaurar | 2 s para salvar, **0,6 s** para restaurar |

Use o segundo como principal. O `pg_dump` é bom para levar uma tabela, ou para um banco pequeno. Lembre-se de que ele não salva os usuários: use `pg_dumpall --globals-only`.

### Configurar

```ini
# /etc/pgbackrest/pgbackrest.conf
[global]
# em produção: S3 ou outro servidor
repo1-path=/var/lib/pgbackrest
repo1-retention-full=2
start-fast=y
compress-type=zst

[main]
pg1-path=/var/lib/postgresql/data
```

```ini
# postgresql.conf
archive_mode = on
archive_command = 'pgbackrest --stanza=main archive-push %p'
```

O `archive_command` envia cada arquivo de mudanças (WAL). São eles que preenchem o tempo entre dois backups.

```bash
pgbackrest --stanza=main stanza-create
pgbackrest --stanza=main check
pgbackrest --stanza=main --type=full backup     # semanal
pgbackrest --stanza=main --type=incr backup     # diário
```

### A recuperação

Inseri uma linha, anotei a hora e, dois segundos depois, rodei `delete from orders`. A tabela ficou com zero. Parei o servidor e:

```bash
pgbackrest --stanza=main --delta --type=time \
  --target="2026-12-24 05:14:23+00" --target-action=promote restore
```

Depois de iniciar, a tabela tinha as suas **2.000.001** linhas, inclusive a que foi inserida logo antes do erro. Levou 0,6 s, porque o `--delta` só copia de novo os arquivos que mudaram.

Restaure primeiro em **outro** servidor, se puder. Enquanto isso, dados novos podem estar chegando no original.

### Um backup incremental nem sempre é pequeno

Mudei 1.000 linhas, e o backup incremental ficou quase do tamanho do completo. Por padrão, o pgBackRest copia o arquivo inteiro quando qualquer parte dele muda, e uma tabela é um arquivo de até 1 GB. Em um banco grande, ligue `repo1-block=y` com `repo1-bundle=y`, para copiar só os blocos.

### Vigie o envio

Se o `archive_command` falha, o banco continua normal, os arquivos se acumulam no disco, e o seu backup para no tempo. Provoquei isso, e é aqui que aparece:

```sql
select archived_count, failed_count, last_archived_time, last_failed_time
from pg_stat_archiver;
```

Crie um alerta para quando o `last_failed_time` for mais recente que o `last_archived_time`.

### Um backup nunca testado é uma esperança

Todo mês, restaure em outra máquina, por script, conte as linhas e anote o tempo. Esse é o seu tempo real de recuperação.

## Trade-offs

- **Guarde a cópia fora do servidor,** e de preferência em outra conta. Um arquivo ao lado do banco some junto com ele.
- **O Barman faz o mesmo trabalho** e faz sentido com um servidor cuidando de vários bancos. Escolha um.
- **Criptografe o repositório** (`repo1-cipher-type`) e guarde a chave em outro lugar: sem ela, o backup não serve.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3ª edição (Packt, 2020): Capítulo 8, "Backup Management", receitas "Installing and configuring Barman", "Backing up a database with Barman", "Restoring a database with Barman", "Installing and configuring pgBackRest", "Backing up a database with pgBackRest", "Restoring a database with pgBackRest", p. 342-372](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854): doc
- [Barman Documentation](https://docs.pgbarman.org/): doc
- [pgBackRest User Guide](https://pgbackrest.org/user-guide.html): doc
- [PostgreSQL Documentation: Continuous Archiving and Point-in-Time Recovery (PITR)](https://www.postgresql.org/docs/current/continuous-archiving.html): doc
