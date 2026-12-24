---
version: 1.2
updatedAt: 2026-12-24
title: "O Modelo de Documento: Acesso Apenas via HTTP e MVCC Baseado em Revisão"
summary: Como gravar e mudar documentos no CouchDB por HTTP, e o que fazer com o erro 409.
---
## Objective

No CouchDB, todo documento tem um número de versão, o `_rev`, e você precisa mostrar o atual para mudá-lo. No meu teste, de seis pessoas que gravaram ao mesmo tempo, uma conseguiu e cinco receberam um erro 409. Ninguém passou por cima de ninguém sem saber. Esta lição mostra como trabalhar com isso.

## Use Cases

- Gravar e atualizar documentos com pedidos HTTP comuns.
- Tratar o erro 409 do jeito certo.
- Decidir se o CouchDB serve para uma aplicação que funciona sem rede.

## Deep Dive

Rodei tudo com CouchDB 3.5.

### Tudo é HTTP

Não há driver. Qualquer linguagem que faz um pedido HTTP pode usá-lo:

```bash
curl -u admin:secret -X PUT http://localhost:5984/shop
curl -u admin:secret -X PUT http://localhost:5984/shop/o1 \
  -H 'content-type: application/json' -d '{"customer":"ana","total":10}'
```

```text
{"ok":true,"id":"o1","rev":"1-d38a754bb64c2778204ed1affb4cc53c"}
```

### Atualizar

| Fiz | Resposta |
|---|---|
| `PUT` sem `_rev` | `409 Document update conflict` |
| `PUT` com o `_rev` atual | `201`, e um `_rev` novo, `2-...` |
| `PUT` de novo com o antigo | `409` |

Há um segundo cuidado: o `PUT` **troca o documento inteiro**. Mandei só o `total`, e o campo `customer` sumiu. Leia, mude o que quer, e mande tudo de volta.

### O que fazer com o 409

Leia de novo e repita a mudança:

```javascript
const db = 'http://localhost:5984/shop';
const headers = {
  authorization: 'Basic ' + Buffer.from('admin:secret').toString('base64'),
  'content-type': 'application/json',
};

async function change(id, edit) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const doc = await (await fetch(`${db}/${id}`, { headers })).json();
    const res = await fetch(`${db}/${id}`, {
      method: 'PUT', headers, body: JSON.stringify(edit(doc)),
    });
    if (res.status !== 409) return res.json();
  }
  throw new Error('too many conflicts');
}

await change('c', (doc) => ({ ...doc, n: doc.n + 1 }));
```

Com 20 somas ao mesmo tempo, o total ficou certo: 20. Mas houve 160 conflitos no caminho. Para um contador que todos mudam, grave um documento por evento, e some em uma visão.

### Vários documentos de uma vez

O `_bulk_docs` é rápido, mas **não é uma transação**. Mandei dois, um com conflito:

```text
[{"id":"c","error":"conflict"}, {"ok":true,"id":"new","rev":"1-731b..."}]
```

A resposta foi `201`, e um deles falhou. Olhe sempre cada item. O que precisa mudar junto fica no mesmo documento.

### Não é um histórico

Ainda dá para ler uma versão antiga pelo `_rev` dela, e isso é tentador. Mas a limpeza (*compaction*), que roda sozinha, as apaga. No meu teste, ela reduziu o arquivo de 88 para 25 MB, e as versões antigas viraram `missing`. Para guardar um histórico, crie documentos.

### Quem pode entrar

Desde a versão 3, ele não inicia sem um administrador. Um usuário comum recebeu `403` até eu colocá-lo nos `members` do banco (`_security`).

## Trade-offs

- **O erro 409 é a parte boa:** em um banco sem isso, uma das mudanças se perderia em silêncio.
- **Poucos projetos novos o escolhem.** O ponto forte dele é sincronizar com aparelhos sem rede: veja `couchdb-replication-and-changes-api`.

## Documentation Links

- [Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018), Chapter 5, "CouchDB", Introduction and Day 1: "CRUD, Fauxton, and cURL Redux"](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) - doc
- [Apache CouchDB Documentation, Technical Overview](https://docs.couchdb.org/en/stable/intro/overview.html) - doc
- [Apache CouchDB Documentation, Replication and Conflict Model](https://docs.couchdb.org/en/stable/replication/conflicts.html) - doc
- [Apache CouchDB Documentation, HTTP Document API (revisions, `_rev`, conflict responses)](https://docs.couchdb.org/en/stable/api/document/common.html) - doc
- [Apache CouchDB Documentation, Release Notes (What's New in 3.5)](https://docs.couchdb.org/en/stable/whatsnew/3.5.html) - doc
- [PouchDB Documentation, Conflicts Guide](https://pouchdb.com/guides/conflicts.html) - doc
