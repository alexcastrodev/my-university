---
version: 1.1
updatedAt: 2026-12-24
title: "Mitigando Falha de Hardware: Delayed WAL Archiving vs. recovery_min_apply_delay"
summary: Um byte trocado que altera um saldo sem erro, o checksum que o detecta e uma réplica mantida uma hora no passado.
---
## Objective

Um disco que morre é fácil: o servidor cai e a réplica assume. O perigoso é o disco que **devolve um valor errado** e continua funcionando. Troquei um byte no arquivo de uma tabela, e um saldo foi de 100.500 para 900.500 sem nenhum erro. Esta lição mostra como detectar isso, e uma réplica que fica uma hora no passado.

## Use Cases

- Descobrir dados danificados antes que o backup os espalhe.
- Verificar se os checksums estão ligados no seu banco.
- Ter uma saída rápida para um `delete` sem `where`.

## Deep Dive

Testei com PostgreSQL 17, trocando um byte do arquivo com o servidor desligado.

### Sem checksum

| | Sem checksum | Com checksum |
|---|---|---|
| `select` da linha | **900500**, sem aviso | erro |
| `sum` da tabela | errada, sem aviso | erro |
| `pg_dump` | termina normal, com o valor errado | falha |

Com o checksum ligado, cada bloco de 8 kB tem um número de controle, conferido a cada leitura do disco:

```text
WARNING:  page verification failed, calculated checksum 26572 but expected 17113
ERROR:  invalid page in block 3 of relation base/5/16384
```

Um erro aqui é uma boa notícia: a réplica ou o backup tem o valor certo, e você sabe que precisa dele.

### O seu está ligado?

```sql
show data_checksums;

select datname, checksum_failures, checksum_last_failure
from pg_stat_database
where checksum_failures > 0;
```

Até o PostgreSQL 17, ele vem **desligado**. A partir do 18, o `initdb` o liga, mas um banco que veio de uma atualização com `pg_upgrade` mantém o que tinha. Para ligar, com o servidor parado:

```bash
pg_checksums --enable --progress -D /var/lib/postgresql/data
```

Ele reescreve todos os arquivos. Para não parar, faça primeiro na réplica e depois troque os papéis.

### Linhas que ninguém lê

A verificação só acontece na leitura. Um bloco danificado em uma tabela antiga pode ficar escondido por meses. Leia tudo de vez em quando:

- O pgBackRest confere todas as páginas durante o backup, se o checksum estiver ligado. Olhe o log dele.
- O `pg_checksums --check` lê tudo, com o servidor parado. É bom para uma cópia restaurada.
- O `pg_amcheck` procura erros na **estrutura**, como um índice quebrado. No meu teste, ele não percebeu o valor trocado, porque a estrutura continuava válida.

### A réplica no passado

Uma réplica copia um erro em milissegundos. Mais uma, atrasada de propósito, dá tempo de reagir:

```mermaid
flowchart LR
    P[(Principal)] -->|imediato| R[(Réplica)]
    P -->|recebe agora, aplica depois| T[(Réplica 1 h atrás)]
```

```ini
# réplica só para emergências
recovery_min_apply_delay = '1h'
```

Rodei `delete from t` no principal: 0 linhas lá, e **100.000** ainda na atrasada. As mudanças já tinham chegado a ela e só estavam esperando. Então pude escolher em que segundo parar:

```ini
# postgresql.conf da réplica atrasada, depois de pará-la
recovery_target_time = '2026-12-24 14:31:50+00'
recovery_target_action = 'promote'
```

Ela voltou em 1,2 s, com todas as linhas, inclusive uma inserida pouco antes do erro. Em um banco grande, isso é muito mais rápido que restaurar um backup.

Assim que perceber o erro, pare a aplicação das mudanças nela, para não perder a corrida: `select pg_wal_replay_pause();`.

### Na máquina

Use memória com correção de erros (ECC), monitore a saúde do disco com `smartctl` e leve a sério erros de máquina no `dmesg`. Na nuvem, o provedor cuida disso, mas o checksum continua valendo a pena.

## Trade-offs

- **A réplica atrasada não serve para assumir** em uma falha, nem para relatórios. É uma máquina a mais.
- **Ela não substitui o backup.** Depois de uma hora, o erro está nela também.
- **O checksum tem um custo pequeno** na escrita e na leitura. O próprio PostgreSQL mudou o padrão para ligado.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Mitigating the impact of hardware failure", p. 126-131] - doc
- [PostgreSQL Documentation: pg_receivewal](https://www.postgresql.org/docs/current/app-pgreceivewal.html) - doc
- [PostgreSQL Documentation: Replication Settings (recovery_min_apply_delay)](https://www.postgresql.org/docs/current/runtime-config-replication.html) - doc
- [PostgreSQL Documentation: Reliability and the Write-Ahead Log: Data Checksums](https://www.postgresql.org/docs/current/checksums.html) - doc
- [PostgreSQL 18 Release Notes: initdb defaults to enabling data checksums](https://www.postgresql.org/docs/release/18.0/) - doc
