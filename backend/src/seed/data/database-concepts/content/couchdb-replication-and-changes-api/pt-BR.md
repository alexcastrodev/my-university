---
version: 1.1
updatedAt: 2026-12-24
title: "Replicação no CouchDB e a Changes API"
summary: Sincronizar dois CouchDBs, e achar os conflitos que ele resolve sem avisar.
---
## Objective

Dois CouchDBs podem receber escritas separados, sem rede entre eles, e sincronizar depois. Quando os dois mudam o mesmo documento, o CouchDB escolhe um, guarda o outro e **não dá erro**. Se você não procurar, a mudança de alguém some da tela. Esta lição mostra como achar e resolver.

## Use Cases

- Manter uma aplicação de celular funcionando sem rede.
- Sincronizar lojas ou filiais.
- Reagir a cada mudança de um banco.

## Deep Dive

Rodei tudo com duas instâncias do CouchDB 3.5.

### Replicar

Uma replicação vai em **um sentido**. Para os dois lados, crie duas:

```json
{
  "_id": "lisbon-to-porto",
  "source": "http://user:password@lisbon:5984/shop",
  "target": "http://user:password@porto:5984/shop",
  "continuous": true
}
```

Grave este documento no banco `_replicator`. Ela sobrevive a um reinício, e tenta de novo sozinha depois de uma falha. Uma mudança chegou ao outro lado em 134 ms. Se você repete uma replicação, ela só manda o que falta.

### O conflito

```mermaid
sequenceDiagram
    participant L as Lisboa
    participant P as Porto
    Note over L,P: os dois têm o preço 10
    L->>L: preço 20
    P->>P: preço 30
    L->>P: replica
    P->>L: replica
    Note over L,P: os dois mostram 20, e guardam 30 como conflito
```

Li dos dois lados, e a resposta foi a mesma: `price: 20`. Não foi acaso: os dois aplicam a mesma regra, sem conversar:

1. Ganha a versão com **mais edições**. Testei: três edições antigas ganharam de uma mais recente.
2. No empate, o maior texto do `_rev`.

Portanto a vencedora **não** é a mais recente, nem a mais certa. É só a mesma para todos. (Duas edições idênticas não são um conflito: geram o mesmo `_rev`.)

### Achar

A leitura comum não avisa. Você precisa pedir:

```bash
curl -u admin:secret 'http://localhost:5984/shop/p1?conflicts=true'
```

```text
{"_id":"p1","_rev":"2-d331...","price":20,"_conflicts":["2-79cc..."]}
```

Para listar todos, crie uma visão com `if (doc._conflicts) emit(doc._id, doc._conflicts)`, e olhe de tempos em tempos.

### Resolver

Leia as duas versões, decida, grave a certa e **apague a perdedora**:

```json
{ "docs": [
  { "_id": "p1", "_rev": "2-d331137e38c7da9c95857333d99fe3dd", "price": 25 },
  { "_id": "p1", "_rev": "2-79cc759a33e23ec2c86b419e31978264", "_deleted": true }
] }
```

Mande para o `_bulk_docs`. Depois da replicação seguinte, o outro lado também ficou sem conflito.

Melhor ainda é evitá-los: grave **fatos** em documentos novos ("vendi 2 unidades"), em vez de mudar um total.

### Acompanhar as mudanças

```bash
curl -u admin:secret \
  'http://localhost:5984/shop/_changes?feed=continuous&since=now&include_docs=true'
```

Bom para atualizar um buscador ou um cache. Dois cuidados: mostra só o **último** estado de cada documento (fiz cinco edições, e apareceu uma linha), então não é uma auditoria; e a mesma mudança pode chegar duas vezes.

Dá para filtrar por um campo, tanto aqui como na replicação: `"selector": {"country": "PT"}`.

### No navegador

O PouchDB é um banco em JavaScript que guarda os dados no navegador, e fala este mesmo protocolo. É o motivo mais comum para escolher o CouchDB.

## Trade-offs

- **Quem decide o conflito é você.** O CouchDB não perde o dado, mas também não sabe qual está certo.
- **Um filtro não é segurança:** quem pode ler o banco pode ler tudo. Separe um banco por usuário.

## Documentation Links

- Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks," 2nd Edition (Pragmatic Bookshelf, 2018), Chapter 5, "CouchDB," Day 3
- [Apache CouchDB Documentation, Introduction to Replication](https://docs.couchdb.org/en/stable/replication/intro.html) - doc
- [Apache CouchDB Documentation, Replication Protocol](https://docs.couchdb.org/en/stable/replication/protocol.html) - doc
- [Apache CouchDB Documentation, Replicator Database](https://docs.couchdb.org/en/stable/replication/replicator.html) - doc
- [Apache CouchDB Documentation, Changes Feed (`_changes`)](https://docs.couchdb.org/en/stable/api/database/changes.html) - doc
- [Apache PouchDB, the JavaScript Database that Syncs](https://pouchdb.apache.org/) - doc
