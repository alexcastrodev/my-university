---
version: 1.1
updatedAt: 2026-12-24
title: "Automação de HA com Patroni"
summary: Um cluster de PostgreSQL com Patroni que troca o principal sozinho, com quatro falhas provocadas e medidas.
---
## Objective

O PostgreSQL sabe replicar, mas não promove uma réplica sozinho. O Patroni faz isso: ele fica ao lado de cada servidor, decide junto com os outros e troca o principal quando ele falha. Esta lição monta um cluster de três e mede quatro falhas.

## Use Cases

- Ter troca automática nas suas próprias máquinas.
- Fazer manutenção sem uma parada longa.
- Saber quanto os seus usuários vão esperar em cada falha.

## Deep Dive

Testei com três PostgreSQL 17, Patroni 5.0 e três etcd.

### As partes

- **O etcd** guarda quem é o principal. São três, para ter maioria.
- **O Patroni** roda em cada servidor, inicia e para o PostgreSQL, e renova a chave no etcd.
- **A aplicação** encontra o principal pelo driver ou pelo HAProxy (veja `postgresql-quorum-and-connection-indirection`).

### Configurar

Um arquivo por servidor. Só os nomes e endereços mudam:

```yaml
# /etc/patroni/p1.yml
scope: orders
name: p1
restapi:
  listen: 0.0.0.0:8008
  connect_address: 10.0.0.11:8008
etcd3:
  hosts: 10.0.0.11:2379,10.0.0.12:2379,10.0.0.13:2379
bootstrap:
  dcs:
    ttl: 30
    loop_wait: 10
    retry_timeout: 10
    maximum_lag_on_failover: 1048576
    postgresql:
      use_pg_rewind: true
      use_slots: true
  initdb:
    - encoding: UTF8
    - data-checksums
postgresql:
  listen: 0.0.0.0:5432
  connect_address: 10.0.0.11:5432
  data_dir: /var/lib/postgresql/17/main
  bin_dir: /usr/lib/postgresql/17/bin
  pg_hba:
    - local all all peer
    - host replication replicator 10.0.0.0/24 scram-sha-256
    - host all all 10.0.0.0/24 scram-sha-256
  authentication:
    superuser: {username: postgres, password: TROQUE}
    replication: {username: replicator, password: TROQUE}
    rewind: {username: rewind, password: TROQUE}
```

Inicie o primeiro. Ele cria o banco. Ao iniciar os outros, eles copiam dele sozinhos. No meu teste, os três ficaram prontos em cerca de um minuto, sem nenhum `pg_basebackup` à mão.

Desabilite o serviço do PostgreSQL no sistema. De agora em diante, só o Patroni o inicia e para.

### Quatro falhas, medidas

Nos dois primeiros testes, um programa inseria linhas o tempo todo:

| O que fiz | O que aconteceu |
|---|---|
| Troca planejada (`switchover`) | **1,4 s** sem escrever |
| Matei o principal | **23 s** sem escrever, outro assumiu sozinho |
| Cortei a rede do principal | ele parou de aceitar escritas, e só depois outro assumiu |
| Desliguei 2 dos 3 etcd | **todos ficaram somente leitura** em menos de 20 s |

Os 23 segundos vêm do `ttl: 30`: os outros esperam a chave vencer, para ter certeza. Quando o servidor morto voltou, ele entrou como réplica, sem ninguém fazer nada.

A última linha surpreende: sem o etcd, o banco não escreve. Cuide dele como você cuida do banco.

### No dia a dia

```bash
patronictl -c /etc/patroni/p1.yml list
patronictl -c /etc/patroni/p1.yml switchover        # troca planejada
patronictl -c /etc/patroni/p1.yml edit-config       # muda em todos
patronictl -c /etc/patroni/p1.yml restart orders p2
patronictl -c /etc/patroni/p1.yml pause             # emergências: para de decidir
```

```text
| p1 | Replica | streaming |  2 |
| p2 | Leader  | running   |  2 |
| p3 | Replica | streaming |  2 |
```

A última coluna é a timeline: ela aumenta a cada troca.

### Não edite o `postgresql.conf`

O Patroni reescreve o arquivo. Mude com o `edit-config`, e vale para todos. A seção `bootstrap` só funciona no **primeiro** início: mudá-la depois não tem efeito.

### Não perder nenhum commit

Por padrão, a replicação é assíncrona, e uma troca por falha pode perder os últimos commits. O `synchronous_mode: true` faz o Patroni escolher uma réplica síncrona e só promover quem tem tudo. Custa tempo em cada commit (veja `postgresql-rpo-rto-planning`).

## Trade-offs

- **Na nuvem, prefira o serviço gerenciado.** Ele faz isso, e quem acorda é outra pessoa.
- **No Kubernetes, use um operador,** como o CloudNativePG. Ele faz o mesmo trabalho, sem um etcd separado.
- **São mais partes para cuidar:** certificados, atualizações e monitoramento do etcd e do Patroni. Para um sistema que pode parar por uma hora, uma réplica e uma página com instruções bastam.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 10, "High Availability with Patroni", p. 433-475](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [Patroni Documentation](https://patroni.readthedocs.io/en/latest/) - doc
- [Patroni: YAML Configuration Settings](https://patroni.readthedocs.io/en/latest/yaml_configuration.html) - doc
- [Patroni: Running Patroni on Kubernetes](https://patroni.readthedocs.io/en/latest/kubernetes.html) - doc
- [etcd Documentation](https://etcd.io/docs/latest/) - doc
