---
version: 1.2
updatedAt: 2026-12-24
title: "Automação de HA com repmgr"
summary: Troca automática do PostgreSQL principal com o repmgr, e como evitar dois principais ao mesmo tempo.
---
## Objective

O repmgr promove uma cópia do PostgreSQL quando o principal cai. No meu teste, levou 6 segundos. Mas liguei o antigo de novo, e ele voltou **também como principal**, aceitando escritas que depois se perderam. Esta lição monta o grupo, provoca as duas falhas, e mostra a configuração que evita a perda.

## Use Cases

- Trocar o servidor principal automaticamente quando ele cai.
- Trazer de volta ao grupo um servidor que caiu.
- Comparar com o Patroni antes de escolher.

## Deep Dive

Rodei tudo com PostgreSQL 18 e repmgr 5.5, em três nós.

### Montar

```ini
# postgresql.conf, em todos
shared_preload_libraries = 'repmgr'
wal_log_hints = on
wal_keep_size = '1GB'
synchronous_standby_names = 'ANY 1 (pg1, pg2, pg3)'
```

```ini
# /etc/repmgr.conf, no nó 1
node_id=1
node_name='pg1'
conninfo='host=pg1 user=repmgr dbname=repmgr connect_timeout=2'
data_directory='/var/lib/postgresql/18/docker'
pg_bindir='/usr/lib/postgresql/18/bin'
failover=automatic
promote_command='repmgr standby promote -f /etc/repmgr.conf --log-to-file'
follow_command='repmgr standby follow -f /etc/repmgr.conf --log-to-file --upstream-node-id=%n'
reconnect_attempts=3
reconnect_interval=2
```

```bash
# no primeiro, depois de permitir o usuário repmgr no pg_hba.conf
createuser -s repmgr
createdb -O repmgr repmgr
repmgr -f /etc/repmgr.conf primary register

# nos outros, com o PostgreSQL parado e a pasta de dados vazia
repmgr -h pg1 -U repmgr -d repmgr -f /etc/repmgr.conf standby clone
pg_ctl start
repmgr -f /etc/repmgr.conf standby register

# em todos: o serviço que vigia
repmgrd -f /etc/repmgr.conf -d

repmgr -f /etc/repmgr.conf cluster show
```

### O principal cai

Matei a máquina. Depois de 6 segundos, uma cópia virou o principal, e a outra passou a segui-la. O tempo vem de `reconnect_attempts` × `reconnect_interval`. O padrão é 6 × 10: **um minuto** parado.

Baixo demais, e uma falha curta da rede causa uma troca desnecessária.

### Problema 1: o antigo volta

Liguei o servidor antigo de novo. Ele não sabe que perdeu o posto:

```text
 ID | Name | Role    | Status
----+------+---------+-----------
 1  | pg1  | primary | ! running
 2  | pg2  | primary | * running
```

Uma escrita nele foi aceita. Ao devolvê-lo ao grupo, essa linha **se perdeu**. Por isso o PostgreSQL não deve iniciar sozinho quando a máquina liga (`systemctl disable postgresql`). Primeiro veja o `cluster show`, e depois faça-o voltar como cópia:

```bash
pg_ctl stop -m fast
repmgr -f /etc/repmgr.conf node rejoin \
  -d 'host=pg2 user=repmgr dbname=repmgr' --force-rewind
```

Ele desfaz o que só existia ali, e segue o novo. Na primeira tentativa falhou: `could not find previous WAL record`. Os arquivos necessários já tinham sido apagados. Com `wal_keep_size = '1GB'` funcionou. Se falhar, faça `standby clone` de novo.

### Problema 2: o principal fica isolado

```mermaid
sequenceDiagram
    participant O as Principal antigo
    participant S1 as Cópia 1
    participant S2 as Cópia 2
    Note over O: isolado da rede
    S1->>O: 3 tentativas sem resposta
    S1->>S1: vira o principal
    S1->>S2: siga-me
    Note over O,S1: dois principais aceitando escritas
```

Ele não caiu: só perdeu a rede com os outros. As cópias promoveram um novo em 6 segundos, e o isolado **continuou aceitando escritas**. O repmgr tem um comando para desligá-lo nessa situação (`child_nodes_disconnect_command`): no meu teste, ele não agiu em 33 segundos.

O que funcionou foi o `synchronous_standby_names`. Uma escrita só é confirmada quando uma das cópias a recebeu:

| | Sem ele | Com `ANY 1` |
|---|---|---|
| Principal isolado | confirma, e perde depois | **não confirma nada** |
| Antigo que voltou | confirma, e perde depois | **não confirma nada** |

O preço: cada escrita espera a rede, e com todas as cópias fora nada é gravado. Com três nós, um pode cair sem ninguém perceber.

### Quem avisa a aplicação

O repmgr não muda o endereço. Três jeitos:

- O texto de conexão com todos: `host=pg1,pg2,pg3 target_session_attrs=read-write`. O mais simples.
- HAProxy ou PgBouncer na frente.
- Um endereço virtual, trocado pelo `promote_command`.

### Só dois servidores?

Aí uma cópia não distingue "ele caiu" de "eu estou isolada". Coloque um terceiro, pequeno, só para votar: o *witness* (`repmgr witness register`).

## Trade-offs

- **Para um grupo novo, olhe antes o Patroni.** Ele usa o etcd para haver um só principal, e o isolado se rebaixa sozinho. No Kubernetes, o CloudNativePG.
- **Replicação não é backup.** Um `DROP TABLE` chega aos três. Tenha também o pgBackRest.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 9, "High Availability with repmgr", p. 384-431](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [repmgr Documentation](https://repmgr.org/docs/current/index.html) - doc
- [repmgr: standby clone](https://repmgr.org/docs/current/repmgr-standby-clone.html) - doc
- [repmgr: witness register](https://repmgr.org/docs/current/repmgr-witness-register.html) - doc
- [repmgrd: automatic failover daemon](https://www.repmgr.org/docs/current/repmgrd-overview.html) - doc
