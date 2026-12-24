---
version: 1.1
updatedAt: 2026-12-24
title: Teorema CAP
description: "Isolei um de três nós do etcd. Ele recusou gravar e ler, e os outros dois continuaram depois de cerca de 1 segundo. O que o teorema CAP diz de verdade, e a pergunta a fazer em vez de escolher duas letras."
difficulty: Beginner
readingTime: 5
tags:
  - Sistemas Distribuídos
  - Modelos de Consistência
  - Fundamentos
  - Trade-offs
prerequisites:
  - Noções básicas de rede cliente-servidor
  - O que é uma partição de rede
  - Fundamentos de replicação de banco de dados
related:
  - PACELC Theorem
  - Consistent Hashing
  - Read/Write Splitting and CQRS-Lite
  - Eventual Consistency
---

## Visão Geral

Eu tinha três nós do etcd e cortei a rede de um deles. Nesse nó, gravar falhou e ler falhou, embora a máquina estivesse saudável e os dados estivessem no disco dela. Ele preferiu **não responder** a arriscar uma resposta errada.

Essa é a escolha do teorema CAP. Quando a rede quebra entre as cópias de um dado, cada cópia tem dois caminhos: recusar, ou responder com o que tem.

Fiz o teste com o etcd 3.5.

## As Três Letras

- **C, consistência**: toda leitura vê a última escrita. Não é o C de ACID.
- **A, disponibilidade**: todo nó que está funcionando responde, sem erro.
- **P, tolerância a partição**: o sistema continua quando a rede entre os nós quebra.

"Escolha duas das três" é um resumo ruim. A rede **vai** quebrar em algum momento, e isso você não escolhe. A escolha real é:

> Quando a rede quebra, eu recuso ou respondo com um dado que pode estar velho?

E enquanto a rede está boa, você pode ter as duas coisas.

## O Que Eu Vi

```mermaid
flowchart LR
    subgraph M["Maioria"]
        B["Nó 2"] --- C["Nó 3"]
    end
    A["Nó 1, isolado"] -.-x M
```

Gravei `old`, isolei o nó 1, e gravei `new` pelo outro lado:

| Operação | Lado da maioria | Nó isolado |
|---|---|---|
| Gravar | funcionou | erro, depois de 3 s de espera |
| Leitura normal | `new` | erro, depois de 3 s de espera |
| Leitura que aceita dado velho | `new` | **`old`** |

O nó isolado era o líder. Os outros dois escolheram um novo, e a primeira gravação voltou a funcionar entre 0,8 e 1,1 segundo depois.

A última linha é a outra escolha: com a opção `serializable`, o etcd responde com o que tem. Ele respondeu, e a resposta era velha. O **mesmo sistema** faz as duas escolhas, dependendo do pedido.

## Qual Usar

| Dado | Quando a rede quebra |
|---|---|
| Saldo da conta, último item do estoque | recuse |
| Quem é o líder, quem tem a trava | recuse |
| Número de curtidas, feed | responda com dado velho |
| Carrinho de compras | aceite, e junte as versões depois |

Decida para cada tipo de dado, e não para o sistema inteiro. Cassandra e DynamoDB deixam escolher em cada pedido.

Se você aceita escritas dos dois lados, precisa dizer como juntá-las depois. "A última ganha" é simples e **perde** uma delas.

## E Quando a Rede Está Boa

O CAP não diz nada sobre os dias normais, que são quase todos. Ali existe outra escolha: **uma resposta rápida ou uma resposta recente**. Para ter certeza do último valor, o nó precisa perguntar aos outros, e isso leva tempo.

Essa extensão se chama **PACELC**. Na prática ela pesa mais que o CAP: você paga por ela em todo pedido, e a rede quebra poucas vezes por ano.

## Erros Comuns

- **"NoSQL é AP e SQL é CP."** Depende da configuração. O PostgreSQL com réplicas responde dado velho nas réplicas.
- **"Meu banco é CA."** Com uma máquina não há rede entre cópias, e o teorema não se aplica. Com mais de uma, isso não existe.
- **"Consistência eventual é aleatória."** Ela é uma promessa: sem novas escritas, todas as cópias ficam iguais.

## Trade-offs

- **Recusar** protege o dado, e o usuário vê um erro.
- **Responder** mantém o site no ar, e alguém precisa lidar com dado velho ou em conflito.
- **Com três nós**, um pode falhar. Com dois, nenhum: não existe maioria sem os dois.

## Perguntas de Entrevista

- Por que "escolha duas das três" é um resumo ruim?
- Por que um nó isolado, saudável e com os dados no disco, recusou uma leitura?
- Dê um exemplo de dado que deve recusar e um que deve responder.
- O que o PACELC acrescenta?

## Referências

- Eric Brewer, ["CAP Twelve Years Later: How the 'Rules' Have Changed"](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/) (InfoQ / IEEE Computer, 2012)
- Daniel Abadi, ["Problems with CAP, and Yahoo's Little Known NoSQL System"](http://dbmsmusings.blogspot.com/2010/04/problems-with-cap-and-yahoos-little.html) (DBMS Musings, 2010) — o post que introduziu o PACELC
- [Wikipedia — CAP theorem](https://en.wikipedia.org/wiki/CAP_theorem) — visão geral e histórico, incluindo a prova de Gilbert & Lynch
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/) (O'Reilly, 2017) — Capítulo 9, "Consistency and Consensus"
