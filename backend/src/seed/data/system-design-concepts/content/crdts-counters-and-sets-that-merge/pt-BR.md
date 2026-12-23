---
version: 1.0
updatedAt: 2026-12-23
title: "CRDTs: contadores e conjuntos que se juntam"
description: "Réplicas que aceitam escritas sem conversar entre si e ainda chegam ao mesmo estado. Um contador e um conjunto construídos em poucas linhas e testados em 2.000 rodadas aleatórias, e as duas coisas que eles não dão: regras de negócio e remoção de graça."
difficulty: Advanced
readingTime: 8
tags:
  - Replicação
  - Consistência
  - Offline
  - Sistemas Distribuídos
prerequisites:
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
related:
  - label: "CAP Theorem"
    slug: cap-theorem
  - label: "Logical Clocks and Ordered ID Generation"
    slug: logical-clocks-and-ordered-ids
  - label: "Designing a File Storage and Sync Service"
    slug: designing-a-file-storage-and-sync-service
---

## Visão Geral

Duas pessoas editam o mesmo dado sem conexão, e depois sincronizam. Quem ganha? Um **CRDT** (tipo de dado replicado sem conflito) é uma estrutura desenhada para que a pergunta não exista: qualquer réplica aceita escritas sem consultar as outras, e as que receberam as mesmas atualizações chegam sempre ao mesmo estado.

A lição `multi-leader-and-leaderless-replication` apresenta os CRDTs entre as formas de resolver conflitos. Aqui construímos dois deles, e vemos onde eles não ajudam.

## O Problema: o Último Ganha

Um contador está em 10. Três réplicas, sem comunicação, somam 1 cada. Sincronizando pela escrita mais recente (last write wins):

```
réplica A: 11    réplica B: 11    réplica C: 11    ->  11
```

Dois incrementos sumiram, sem erro. A resposta certa é 13.

## A Regra Que Faz Funcionar

Shapiro e colegas mostraram em 2011 que basta a função que junta dois estados ter três propriedades:

| Propriedade | Na prática |
|---|---|
| comutativa | a ordem das mensagens não importa |
| associativa | juntar em grupos não importa |
| idempotente | receber a mesma mensagem duas vezes não importa |

O máximo de dois números tem as três. A soma não tem a última. Com elas, a rede pode atrasar, trocar a ordem e repetir: uma fila com entrega "pelo menos uma vez" basta.

## Um Contador

Cada réplica só altera a **sua própria** linha, e juntar é pegar o máximo de cada linha:

```python
class Counter:
    def __init__(self, me):
        self.me, self.plus, self.minus = me, {}, {}

    def add(self, n):
        side = self.plus if n > 0 else self.minus
        side[self.me] = side.get(self.me, 0) + abs(n)

    def value(self):
        return sum(self.plus.values()) - sum(self.minus.values())

    def merge(self, other):
        for mine, theirs in ((self.plus, other.plus), (self.minus, other.minus)):
            for replica, n in theirs.items():
                mine[replica] = max(mine.get(replica, 0), n)
```

Os mesmos três incrementos agora dão 13. Os dois dicionários existem porque o máximo só funciona com números que nunca diminuem, então as subtrações são contadas à parte.

## Um Conjunto em Que Dá para Remover

O celular remove "leite" da lista. Ao mesmo tempo, o notebook, ainda sem saber, adiciona "leite" de novo. Em um **OR-Set** (observed-remove set), cada adição recebe uma etiqueta única, e remover apaga só as etiquetas que a réplica **já viu**:

```python
class ORSet:
    def __init__(self, me):
        self.me, self.n, self.added, self.removed = me, 0, set(), set()

    def add(self, x):
        self.n += 1
        self.added.add((x, self.me, self.n))

    def remove(self, x):
        self.removed |= {t for t in self.added if t[0] == x}

    def items(self):
        return {t[0] for t in self.added - self.removed}

    def merge(self, other):
        self.added |= other.added
        self.removed |= other.removed
```

Depois de sincronizar, os dois têm "leite": o celular não conhecia a etiqueta do notebook, então não a removeu. A adição ganha, dos dois lados, sempre.

### Conferindo a convergência

Com 3 réplicas, 30 operações aleatórias e sincronizações em ordem aleatória, algumas repetidas, em 2.000 rodadas: **0 divergências** no contador e no conjunto. Faça esse teste com todo CRDT que você escrever. É curto, e acha um erro no `merge` na hora.

## O Que Eles Não Resolvem

Há 1 unidade em estoque. Duas lojas sem conexão a vendem, cada uma com um contador correto. Depois de sincronizar:

```
estoque = -1
```

As réplicas concordam perfeitamente sobre um valor impossível. Um CRDT garante **convergência**, não **regras de negócio**. "Não pode ser negativo", "o nome precisa ser único" e "só um pode ganhar" exigem coordenação antes de aceitar: uma transação, uma trava, ou uma reserva de cotas por loja.

O outro caso: o resultado pode ser correto para a estrutura e estranho para uma pessoa. Duas pessoas reescrevem a mesma frase, e o texto fica com as duas versões.

## O Preço: o Que Foi Apagado Ainda Ocupa Espaço

Adicionando e removendo o mesmo item 10 mil vezes no conjunto acima:

```
itens visíveis: 0     etiquetas guardadas: 20.000
```

Para recusar algo que já foi removido, é preciso lembrar dele. Bibliotecas reais comprimem isso com vetores de versão, mas limpar completamente exige saber que todas as réplicas já viram a remoção, e aquele celular desligado há um ano é uma réplica.

## Quando Usar

- **Aplicações offline e edição colaborativa.** Use uma biblioteca pronta: Yjs ou Automerge. Texto é muito mais difícil que um conjunto.
- **Contadores e presença em várias regiões.** Curtidas, visualizações, quem está online.
- **Bancos que já os oferecem.** O Redis Enterprise no modo active-active e o Riak têm contadores e conjuntos desse tipo.

Se há um só banco e todos estão online, `UPDATE ... SET n = n + 1` resolve.

## Trade-offs

- **Disponibilidade em vez de acordo imediato.** Cada réplica sempre responde, e pode responder com um valor antigo.
- **Metadados.** Etiquetas e contadores por réplica ocupam mais que o próprio dado em conjuntos pequenos.
- **A regra é escolhida no desenho.** "A adição ganha" é uma decisão de produto. Para uma lista de usuários bloqueados, o certo seria o contrário.
- **Uma réplica nova precisa de identidade própria.** Se duas usam o mesmo identificador (um backup restaurado, por exemplo), o contador perde incrementos.

## Perguntas de Entrevista

- Por que juntar dois contadores por soma falha se a mensagem for entregue duas vezes?
- Um carrinho de compras é um OR-Set. O usuário remove um item no celular e ele reaparece. Como isso pode acontecer, e é um erro?
- Como você venderia os últimos 100 ingressos em três regiões sem uma chamada entre regiões a cada venda?
- O que torna difícil apagar as etiquetas antigas?

## Referências

- [Shapiro, Preguiça, Baquero e Zawirski, "Conflict-Free Replicated Data Types", SSS 2011](https://doi.org/10.1007/978-3-642-24550-3_29)
- [CRDT.tech: papers, implementações e recursos](https://crdt.tech/)
