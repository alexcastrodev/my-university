---
version: 1.1
updatedAt: 2026-12-24
title: "pg_settings do PostgreSQL: Contextos de Restart, Reload e Escopo de Sessão"
summary: Como saber se uma mudança pede para reiniciar, de onde veio o valor atual e o que está esperando a próxima reinicialização.
---
## Objective

Você mudou uma configuração e nada aconteceu. Talvez ela peça para reiniciar, ou talvez outro lugar tenha prioridade. Esta lição mostra como descobrir quando uma mudança passa a valer, de onde veio o valor atual e como não deixar um erro à espera da próxima reinicialização.

## Use Cases

- Descobrir se uma mudança pede para reiniciar.
- Entender por que o valor do arquivo não é o que está em uso.
- Mudar uma configuração só para um usuário ou uma consulta.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Quando passa a valer?

A coluna `context` de `pg_settings` responde:

| `context` | Como aplicar | Quantidade |
|---|---|---|
| `user` | `set`, na própria sessão | 145 |
| `sighup` | `select pg_reload_conf()` | 100 |
| `postmaster` | **reiniciar** o servidor | 67 |
| `superuser` | `set`, com permissão | 51 |

### Mudar

```sql
alter system set work_mem = '16MB';
select pg_reload_conf();
```

Antes do `reload`, o `show work_mem` ainda respondia 4MB. O `alter system` escreve no arquivo `postgresql.auto.conf`, que tem prioridade sobre o `postgresql.conf`. Isso explica muitos casos de "editei o arquivo e nada mudou".

### O que está esperando reiniciar?

Mudei o `max_connections` para 50. O `reload` não deu erro, e o valor continuou em 100:

```sql
select name, setting, unit, context, source, pending_restart
from pg_settings
where name in ('work_mem', 'max_connections');
```

O `pending_restart` ficou verdadeiro. Olhe essa coluna depois de cada mudança: o valor novo vai entrar na próxima reinicialização, talvez meses depois, quando ninguém mais se lembra.

### De onde veio este valor?

O lugar mais específico vence, nesta ordem:

1. `set local`, só nesta transação;
2. `set`, só nesta sessão;
3. `alter role ... in database ... set`;
4. `alter role ... set`;
5. `alter database ... set`;
6. `postgresql.auto.conf`;
7. `postgresql.conf`.

Com 16MB no arquivo e `alter role ... set work_mem = '32MB'`, a sessão nova respondeu 32MB. A coluna `source` mostra a origem: ela dizia `user`.

As configurações por usuário são muito úteis. Por exemplo, um limite de tempo só para os relatórios:

```sql
alter role reports set statement_timeout = '30s';
```

Ela vale para as conexões **novas**. As que já estão abertas, inclusive as de um pool, continuam com o valor antigo.

### Confira antes de reiniciar

Um valor inválido em um arquivo pode impedir o servidor de iniciar. Verifique antes:

```sql
select name, setting, error, applied, sourcefile, sourceline
from pg_file_settings
where error is not null or not applied;
```

Uma linha que outro arquivo substitui também aparece com `applied` falso. Uma linha com `error` e o texto `setting could not be applied` precisa de uma reinicialização, ou está errada. O `alter system` confere o valor na hora: `'16XB'` foi recusado.

## Trade-offs

- **O `alter system` não passa pelo repositório Git.** Se você mantém a configuração como código, use só os arquivos.
- **Para desfazer, use `alter system reset nome`** e `reload`.
- **Desde o PostgreSQL 15, você pode dar permissão para uma configuração só,** com `grant set on parameter`.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Configuration – managing scary settings", p. 97-100] - doc
- [PostgreSQL Documentation: pg_settings](https://www.postgresql.org/docs/current/view-pg-settings.html) - doc
- [PostgreSQL Documentation: Setting Parameters (SIGHUP, ALTER SYSTEM, pg_reload_conf)](https://www.postgresql.org/docs/current/config-setting.html) - doc
- [PostgreSQL Documentation: GRANT (SET / ALTER SYSTEM ON PARAMETER)](https://www.postgresql.org/docs/current/sql-grant.html) - doc
- [PostgreSQL Documentation: pg_parameter_acl](https://www.postgresql.org/docs/current/catalog-pg-parameter-acl.html) - doc
