---
version: 1.1
updatedAt: 2026-12-24
title: "O Padrão Saga"
description: "Um pedido que passa por três serviços e falha no terceiro. Sem gravar o progresso, 447 de 1.000 pedidos pararam pela metade depois de quedas. Com ele, nenhum. Como desfazer, o que não dá para desfazer, e a ordem dos passos."
difficulty: Advanced
readingTime: 7
tags:
  - Sistemas Distribuídos
  - Microsserviços
  - Consistência de Dados
  - Arquitetura Orientada a Eventos
  - Tolerância a Falhas
prerequisites:
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
related:
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
---

## Visão Geral

Um pedido reserva o estoque, cobra o cartão e pede a entrega, cada um em um serviço diferente. No meu teste, o processo caía em momentos aleatórios. De 1.000 pedidos, **447 pararam pela metade**: clientes cobrados sem entrega, produtos presos. Gravando o progresso e continuando depois, **nenhum** parou.

Uma saga divide uma operação grande em passos. Cada passo é confirmado no seu próprio serviço. Se um falha, os anteriores são desfeitos por uma operação contrária, chamada de **compensação**.

```mermaid
flowchart LR
    A["Reservar estoque"] --> B["Cobrar"]
    B --> C["Pedir entrega"]
    C -.->|"falhou"| D["Devolver o dinheiro"]
    D -.-> E["Liberar estoque"]
```

## Duas Formas de Organizar

- **Orquestração**: um componente conhece todos os passos e chama cada serviço.
- **Coreografia**: não há chefe. Cada serviço escuta um evento e publica outro.

| | Orquestração | Coreografia |
|---|---|---|
| Saber onde o pedido parou | olhar um lugar | juntar os logs de todos |
| Adicionar um passo | mudar um lugar | mudar vários serviços |
| Boa para | três passos ou mais | dois passos simples |

Comece com orquestração. Quando algo der errado de madrugada, você vai querer saber em que passo estava.

## O Código

```javascript
const steps = [
  { run: reserveStock, undo: releaseStock },
  { run: charge, undo: refund },
  { run: ship }
];

async function runSaga(id) {
  const saga = await load(id);
  if (['done', 'undone'].includes(saga.status)) return;

  while (saga.status === 'running' && saga.step < steps.length) {
    try {
      await steps[saga.step].run(id);
      saga.step++;
    } catch (error) {
      if (!(error instanceof BusinessError)) throw error;
      saga.status = 'undoing';
    }
    await save(saga);
  }

  while (saga.status === 'undoing' && saga.step > 0) {
    await steps[saga.step - 1].undo(id);
    saga.step--;
    await save(saga);
  }

  saga.status = saga.status === 'undoing' ? 'undone' : 'done';
  await save(saga);
}
```

Três coisas fazem isto funcionar:

1. **O progresso é gravado depois de cada passo.** Se o processo cair, outro chama `runSaga` com o mesmo `id`, e ele continua dali.
2. **Cada passo pode rodar duas vezes.** O processo pode cair depois de cobrar e antes de gravar. Por isso todos os passos e compensações precisam ser [idempotentes](idempotency).
3. **Existem dois tipos de erro.** "Sem saldo" é uma resposta: desfaça. "A rede falhou" não é: tente o mesmo passo de novo.

No teste havia 10% de chance de cair antes e depois de cada operação:

| | Completos | Desfeitos | Pela metade |
|---|---|---|---|
| Sem continuar depois da queda | 320 | 233 | **447** |
| Continuando os que pararam | 686 | 314 | **0** |

Você precisa de uma tarefa que procure sagas paradas de tempos em tempos e as continue. Sem ela, gravar o progresso não adianta.

## Compensar Não É Voltar no Tempo

Entre o passo e a compensação, outras pessoas usaram os dados. Uma conta tinha 100. A saga tirou 30, e depois alguém depositou 50:

| Compensação | Saldo |
|---|---|
| Grava o valor antigo de volta | 100: **o depósito sumiu** |
| Soma os 30 de novo | 150 |

Compense com a operação contrária, e nunca gravando o valor antigo.

Algumas coisas não têm compensação. Um e-mail não pode ser desenviado, só seguido de um pedido de desculpas. **Coloque esses passos por último.** A ordem que ajuda:

1. O que pode ser desfeito: reservar, bloquear um valor.
2. O que pode falhar e decide tudo: cobrar.
3. O que não pode ser desfeito, mas funciona se você insistir: mandar o e-mail.

## Os Outros Veem o Meio

Uma transação de banco esconde o que não terminou. Uma saga não: por alguns segundos, o estoque está reservado e o pagamento ainda não existe.

Coloque um status no dado, como `pending`, e mostre isso. Assim a tela diz "processando seu pedido" em vez de uma informação errada.

E se a compensação falhar? Tente de novo, por bastante tempo. Se ainda assim não funcionar, avise uma pessoa. Inclua isso no projeto desde o começo.

## Trade-offs

- **Muito mais código** que uma transação: cada passo tem o seu contrário, o seu status e os seus testes.
- **Se os dados estão no mesmo banco**, use uma transação normal. Talvez os serviços não devessem estar separados.
- **Ferramentas prontas** como o Temporal gravam o progresso e repetem os passos. Valem a pena quando há muitas sagas.
- O número de quedas deste teste é muito maior que o da vida real. Ele serve para mostrar os casos, e não a frequência deles.

## Perguntas de Entrevista

- O que acontece se o processo cai depois de cobrar e antes de gravar o progresso?
- Por que gravar o valor antigo de volta é uma compensação errada?
- Quais passos devem ficar por último em uma saga?
- Quando uma transação comum é melhor?

## Referências

- [Hector Garcia-Molina e Kenneth Salem, "Sagas" (ACM SIGMOD Record, Vol. 16, No. 3, 1987)](https://dl.acm.org/doi/10.1145/38714.38742) — o artigo original, escrito para transações de banco de dados de longa duração, que introduziu o modelo sequência-de-transações-mais-compensações.
- Chris Richardson, [*Microservices Patterns*](https://www.manning.com/books/microservices-patterns) (Manning, 2018) — Capítulo 4, "Managing transactions with sagas": orquestração vs. coreografia, transações compensatórias, e as contramedidas de isolamento (lock semântico, atualizações comutativas, visão pessimista, reler valor, arquivo de versão).
- [Chris Richardson — "Pattern: Saga" (microservices.io)](https://microservices.io/patterns/data/saga.html)
- [Emily Fortuna, "Compensating Actions: Part of a Complete Breakfast (with Sagas)" (Temporal blog, 2023)](https://temporal.io/blog/compensating-actions-part-of-a-complete-breakfast-with-sagas) — o tratamento prático de um motor de execução durável para registrar e rodar compensações.
