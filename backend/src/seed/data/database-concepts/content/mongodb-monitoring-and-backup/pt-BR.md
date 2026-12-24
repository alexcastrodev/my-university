---
version: 1.1
updatedAt: 2026-12-24
title: Estratégias de Monitoramento e Backup no MongoDB
summary: Quais números acompanhar no MongoDB, como achar uma busca lenta e como recuperar documentos apagados.
---
## Objective

Apaguei 116.000 documentos por engano em um teste, e recuperei com um backup de 8 MB. A recuperação só funciona se você já treinou. Esta lição mostra os números para acompanhar no MongoDB, como achar uma busca lenta, e como fazer uma cópia que serve.

## Use Cases

- Descobrir por que o banco ficou lento hoje.
- Escolher quais alertas criar.
- Fazer um backup, e recuperar só uma coleção.

## Deep Dive

Rodei tudo com MongoDB 8.3.

### Achar a busca lenta

```javascript
db.setProfilingLevel(1, { slowms: 100 })

db.system.profile.find().sort({ millis: -1 }).limit(5)
```

Cada registro mostra o tempo, quantos documentos foram lidos e o plano. No meu teste, ele pegou uma de 33 ms, com `COLLSCAN` e 200.000 documentos lidos: falta um índice. O perfil pode guardar pedaços dos dados das buscas: trate como sensível.

Para ver o que acontece **agora**, `db.currentOp()`. Para parar uma operação, `db.killOp(id)`.

### Os números que importam

```javascript
const s = db.serverStatus()
s.connections.current
s.wiredTiger.cache["bytes currently in the cache"]
s.wiredTiger.cache["pages read into cache"]
```

| Número | Alerta quando |
|---|---|
| Disco livre | menos de 20% |
| Atraso da replicação | mais de 10 segundos |
| Páginas lidas do disco por segundo | cresce e fica: os dados em uso não cabem mais na memória |
| Conexões | perto do limite, ou crescendo sem parar (um cliente criado por pedido) |
| Tempo do oplog | menos de um dia |

Para o último, `rs.printReplicationInfo()`: é quanto tempo um nó pode ficar fora e voltar sem copiar tudo.

Por padrão, o cache usa metade da memória da máquina (menos 1 GB). Em um contêiner, defina o limite: `--wiredTigerCacheSizeGB`.

Para gráficos, use o exporter do Prometheus ou o painel do Atlas. O `mongostat` e o `mongotop` servem para olhar o momento.

### Fazer uma cópia

```bash
mongodump --uri "$MONGO_URI" --db shop --gzip --archive=shop.gz
```

400.000 documentos em meio segundo, 8 MB. Para recuperar:

```bash
# para outro nome, para conferir sem tocar no original
mongorestore --uri "$MONGO_URI" --gzip --archive=shop.gz --nsFrom "shop.*" --nsTo "check.*"

# só uma coleção, no lugar original
mongorestore --uri "$MONGO_URI" --gzip --archive=shop.gz --nsInclude shop.orders
```

O segundo devolveu os 116.000 apagados, e "falhou" nos 84.000 que ainda existiam: o `mongorestore` **só insere**, e não corrige documentos mudados. Para isso há o `--drop`, que apaga a coleção antes.

### Qual backup?

| | Bom para | Cuidado |
|---|---|---|
| `mongodump` | até dezenas de GB, ou uma coleção | escritas durante a cópia a deixam desigual; em um replica set, use `--oplog` |
| Cópia do disco (snapshot) | bancos grandes | precisa incluir o journal, no mesmo volume |
| Atlas, ou Ops Manager | voltar a um minuto certo | pago |

O `--oplog` só funciona em um replica set: em um servidor sozinho, deu erro.

### A regra

Guarde as cópias **em outro lugar**, com outra senha. E uma vez por mês, recupere uma em um banco de teste e conte os documentos. Um backup nunca testado é uma esperança.

## Trade-offs

- **Faça a cópia a partir de um secundário:** ler tudo empurra os dados em uso para fora da memória.
- **Um cluster com shards** precisa de uma cópia coordenada: use a ferramenta do provedor.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulos 22-23, "Monitoring MongoDB" e "Making Backups", p. 425-447](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Monitor for and Improve Performance](https://www.mongodb.com/docs/manual/administration/monitoring/): doc
- [MongoDB Documentation: mongostat](https://www.mongodb.com/docs/database-tools/mongostat/): doc
- [MongoDB Documentation: mongotop](https://www.mongodb.com/docs/database-tools/mongotop/): doc
- [MongoDB Documentation: dbCommand serverStatus](https://www.mongodb.com/docs/manual/reference/command/serverStatus/): doc
- [MongoDB Documentation: Atlas Cloud Backup Overview](https://www.mongodb.com/docs/atlas/backup/cloud-backup/overview/): doc
- [MongoDB Documentation: mongodump](https://www.mongodb.com/docs/manual/reference/program/mongodump/): doc
- [MongoDB Documentation: Back Up a Self-Managed Sharded Cluster with Database Dumps](https://www.mongodb.com/docs/manual/tutorial/backup-sharded-cluster-with-database-dumps/): doc
- [MongoDB Documentation: Cloud Manager Overview](https://www.mongodb.com/docs/cloud-manager/): doc
- [MongoDB Documentation: Ops Manager Overview](https://www.mongodb.com/docs/ops-manager/current/): doc
