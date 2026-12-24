---
version: 1.1
updatedAt: 2026-12-24
title: "Replica Sets no MongoDB: Topologia, Eleições e Configuração dos Membros"
summary: Como o MongoDB substitui um servidor que caiu, e a escrita aceita que foi apagada depois.
---
## Objective

Um replica set é um grupo de servidores MongoDB com os mesmos dados. Se o principal cai, outro assume sozinho. No meu teste isso levou 11 segundos, e nenhuma escrita se perdeu. Mas outro teste mostra uma escrita que foi aceita e depois **apagada**. Esta lição mostra os dois.

## Use Cases

- Manter a aplicação funcionando quando um servidor cai.
- Decidir quantos servidores ter, e onde.
- Entender por que um dado sumiu depois de uma falha.

## Deep Dive

Rodei tudo com MongoDB 8.3 e três nós.

### Quem faz o quê

```mermaid
flowchart LR
    A["Aplicação"] -->|"escreve e lê"| P["Primário"]
    P -->|"copia as operações"| S1["Secundário"]
    P -->|"copia as operações"| S2["Secundário"]
```

Só o primário aceita escritas. Os secundários copiam a lista de operações dele, o *oplog*, e aplicam em ordem.

```javascript
rs.initiate({
  _id: "rs0",
  members: [
    { _id: 0, host: "m1:27017", priority: 2 },
    { _id: 1, host: "m2:27017" },
    { _id: 2, host: "m3:27017" }
  ]
})
```

Use `rs.status()` para ver o estado de cada um.

### A eleição

Os nós conversam a cada 2 segundos. Se o primário não responde por 10, um dos outros pede votos. Ele precisa de **mais da metade** do total:

| Nós | Maioria | Pode perder |
|---|---|---|
| 1 | 1 | 0 |
| 2 | 2 | **0** |
| 3 | 2 | 1 |
| 5 | 3 | 2 |

Dois não são melhores que um. Quatro toleram o mesmo que três.

### Teste 1: matei o primário

Uma aplicação escrevia sem parar, com a configuração padrão:

| | |
|---|---|
| Escritas que deram erro | 0 |
| Maior espera de uma escrita | **10,7 segundos** |
| Escritas perdidas | 0 |

O driver esperou o novo primário e tentou de novo sozinho. Em uma troca planejada, com `rs.stepDown()`, a espera foi de 0,5 segundo: use para manutenção.

### Teste 2: só sobrou um

Matei dois de três. O que sobrou **não** virou primário: ele recusa escritas (`NotWritablePrimary`), e aceita leituras se você permite secundários. É de propósito: ele não sabe se os outros morreram ou se é ele que está isolado.

### Teste 3: a escrita que foi apagada

Isolei o primário da rede e escrevi nele:

| Escrita | Resposta |
|---|---|
| `w: 1` | aceita |
| `w: "majority"` | erro: `WriteConcernTimeout` |

Os outros dois elegeram um novo primário. Quando o antigo voltou, as duas escritas **sumiram** da coleção: ele desfez o que os outros não tinham. Uma cópia ficou em um arquivo, na pasta `rollback` do servidor.

Por isso o padrão é `w: "majority"`: quem recebe "ok" não perde. A que deu erro pode ou não ter sido gravada: tente de novo de um jeito que não duplique.

### Onde colocar

Três servidores, em três lugares diferentes (zonas). Se dois estão no mesmo lugar e ele cai, você perde a maioria.

Um *arbiter* vota, mas não tem dados. Parece economia, mas com um nó de dados fora não há maioria para confirmar escritas. Prefira três nós com dados.

## Trade-offs

- **Réplica não é backup.** Um `deleteMany` por engano é copiado para todos em milissegundos.
- **O oplog tem tamanho limitado.** Um nó que fica fora mais tempo do que ele cobre precisa copiar tudo de novo.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulos 10-11, "Setting Up a Replica Set" e "Components of a Replica Set", p. 227-259](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Replica Sets](https://www.mongodb.com/docs/manual/replication/): doc
- [MongoDB Documentation: Replica Set Elections](https://www.mongodb.com/docs/manual/core/replica-set-elections/): doc
- [MongoDB Documentation: Replica Set Members](https://www.mongodb.com/docs/manual/core/replica-set-members/): doc
- [MongoDB Documentation: Replica Set Arbiter](https://www.mongodb.com/docs/manual/core/replica-set-arbiter/): doc
- [MongoDB Documentation: Delayed Replica Set Members](https://www.mongodb.com/docs/manual/core/replica-set-delayed-member/): doc
- [MongoDB Documentation: Replica Set Rollbacks](https://www.mongodb.com/docs/manual/core/replica-set-rollbacks/): doc
- [MongoDB Documentation: Replica Set Limits](https://www.mongodb.com/docs/manual/reference/limits/#replica-sets): doc
- [MongoDB Documentation: Replica Set Configuration Reference](https://www.mongodb.com/docs/manual/reference/replica-configuration/): doc
