---
version: 1.1
updatedAt: 2026-12-24
title: "Conectividade com Replica Sets no MongoDB: Read Preference e Write Concern"
summary: Quantos servidores precisam confirmar uma escrita, e por que ler de um secundário pode não achar o que você acabou de salvar.
---
## Objective

Em um replica set você escolhe, para cada operação, quanta certeza quer e onde ler. Escrevi e li logo em seguida em um secundário: em 132 de 300 vezes, o dado **não estava lá**. Esta lição mostra como conectar e como escolher sem surpresas.

## Use Cases

- Escrever o endereço de conexão da aplicação.
- Decidir se você pode ler dos secundários.
- Entender um dado que "some" logo depois de salvo.

## Deep Dive

Rodei tudo com MongoDB 8.3 e três nós, na mesma máquina.

### Conectar

```text
mongodb://m1:27017,m2:27017,m3:27017/shop?replicaSet=rs0
```

Coloque vários servidores: o driver usa qualquer um que responda para descobrir os outros, e acompanha o primário quando ele muda. Com um só, se ele estiver fora quando a aplicação inicia, não há conexão. O formato `mongodb+srv://...`, do Atlas, faz isso pelo DNS.

Crie **um** `MongoClient` por aplicação, e não por pedido: ele guarda as conexões abertas.

### Quantos precisam confirmar

```mermaid
sequenceDiagram
    participant A as Aplicação
    participant P as Primário
    participant S as Dois secundários
    A->>P: escreve com w majority
    P->>S: copia
    S-->>P: um confirma
    P-->>A: ok, 2 de 3 têm
```

| `w` | 500 escritas | Risco |
|---|---|---|
| `1` | 206 a 241 ms | uma escrita aceita pode ser desfeita |
| `"majority"` (o padrão) | 600 a 756 ms | nenhum, com a maioria viva |

Em uma rede real, a diferença é o tempo de viagem até o segundo nó mais próximo. Mantenha o padrão, e use `w: 1` só para dados que podem se perder, como contar visitas.

Coloque um prazo, para não esperar para sempre:

```javascript
db.orders.insertOne({ total: 50 }, { writeConcern: { w: "majority", wtimeout: 5000 } })
```

Se o prazo passa, a escrita **não foi cancelada**: ela ainda pode ser confirmada. Não repita sem um identificador único.

### Onde ler

Por padrão, do primário. A opção `readPreference=secondaryPreferred` divide as leituras, mas elas vêm atrasadas:

| Escrevi, e li em um secundário | Não achei |
|---|---|
| Escrita com `w: 1` | **132 de 300** |
| Escrita com `w: "majority"` | 4 de 300 |
| Sessão com consistência causal | **0** |

A maioria não resolve tudo: o terceiro nó pode ser o que responde.

```javascript
const session = db.getMongo().startSession({ causalConsistency: true })
const orders = session.getDatabase("shop").orders
orders.insertOne({ _id: 1 }, { writeConcern: { w: "majority" } })
orders.find({ _id: 1 }).readPref("secondary").readConcern("majority").toArray()
```

Em uma sessão, o secundário espera até ter a sua escrita antes de responder.

### Quando ler dos secundários

| Bom | Ruim |
|---|---|
| Relatórios pesados | a tela logo depois de salvar |
| Usuários longe, perto de um secundário | ganhar capacidade |

Sobre o último: se dois nós dividem 100% do trabalho, quando um cai o outro não aguenta. Para crescer, veja `mongodb-sharding-architecture`.

### `readConcern`

| | Garante |
|---|---|
| `local` (o padrão) | o mais recente daquele nó, que ainda pode ser desfeito |
| `majority` | só o que não será desfeito |
| `linearizable` | o mais recente de todos, no primário, e lento |

## Trade-offs

- **O driver repete uma vez sozinho** (`retryWrites`). Para uma falha mais longa, a aplicação precisa tratar o erro.
- **Defina o `serverSelectionTimeoutMS`.** O padrão é 30 segundos, e um usuário não espera tanto.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 12, "Connecting to a Replica Set from Your Application", p. 261-270](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Write Concern](https://www.mongodb.com/docs/manual/reference/write-concern/): doc
- [MongoDB Documentation: Default MongoDB Read Concerns/Write Concerns](https://www.mongodb.com/docs/manual/reference/mongodb-defaults/): doc
- [MongoDB Documentation: Read Preference](https://www.mongodb.com/docs/manual/core/read-preference/): doc
- [MongoDB Documentation: Retryable Writes](https://www.mongodb.com/docs/manual/core/retryable-writes/): doc
- [MongoDB Documentation: Connection String URI Format](https://www.mongodb.com/docs/manual/reference/connection-string/): doc
- [MongoDB Documentation: Replica Set Configuration Reference](https://www.mongodb.com/docs/manual/reference/replica-configuration/): doc
- [MongoDB Documentation: Configure Replica Set Tag Sets](https://www.mongodb.com/docs/manual/tutorial/configure-replica-set-tag-sets/): doc
