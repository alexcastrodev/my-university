---
version: 1.1
updatedAt: 2026-12-24
title: "O Problema com Sistemas Distribuídos: Falhas Parciais, Relógios, e Pausas"
description: "O cliente viu 100 erros, e o servidor fez 100 pagamentos. Por que um timeout não diz o que aconteceu, por que um servidor congelado é pior que um morto, e por que o relógio não pode decidir quem veio primeiro."
difficulty: Intermediate
readingTime: 6
tags:
  - Sistemas Distribuídos
  - Fundamentos
  - Tolerância a Falhas
  - Modelos de Consistência
prerequisites:
  - Noções básicas de rede cliente-servidor
  - O que é uma partição de rede
  - Noções básicas de garbage collection
related:
  - CAP Theorem
  - Consensus and Coordination Services
  - Distributed ID Generation
---

## Visão Geral

Mandei 100 pedidos de pagamento com limite de 300 ms. O serviço levava 500 ms. O cliente viu **100 erros**. O servidor fez **100 pagamentos**.

Em um computador, uma função devolve ou falha. Entre dois computadores existe um terceiro caso: **você não sabe**. Esta lição mostra as três fontes dessa dúvida: a rede, o relógio e as pausas.

Fiz os testes com o Node.js 24 em contêineres.

## A Rede: Lento ou Morto?

Quando nenhuma resposta chega, há várias explicações: o pedido se perdeu, o servidor caiu, ele está lento, ou ele fez tudo e a resposta se perdeu. De fora, todas são iguais.

| Estado do servidor | O que o cliente vê |
|---|---|
| O processo acabou, e a máquina está viva | recusado em 2 ms |
| O processo está congelado | nada: ainda esperava depois de 20 s |
| Congelado, com limite de tempo de 1 s | um erro depois de 1 s |

Um servidor morto é fácil: a própria máquina responde que não há ninguém ali. O congelado aceita a conexão e nunca responde. **Sem um limite de tempo, seu pedido espera junto com ele.**

Três regras saem daí:

1. **Toda chamada pela rede precisa de um limite de tempo.** Muitas bibliotecas vêm sem ele.
2. **Um erro por tempo não quer dizer que não aconteceu.** Antes de repetir, garanta que a operação pode rodar duas vezes: veja [Idempotência](idempotency).
3. **Não existe limite perfeito.** Um curto confunde um servidor lento com um morto. Um longo demora para perceber o morto.

## O Relógio

Cada máquina tem dois relógios:

| | Para que serve | Exemplo |
|---|---|---|
| Relógio de calendário | mostrar a data às pessoas | `Date.now()`, `System.currentTimeMillis()` |
| Relógio monotônico | medir quanto tempo passou | `performance.now()`, `System.nanoTime()` |

O relógio de calendário é ajustado pela rede, e pode **voltar**. Medir duração com ele pode dar um número negativo.

E os relógios de duas máquinas nunca são iguais. Simulei dois usuários mudando o mesmo dado, um até 1 segundo depois do outro, com a regra "a maior hora ganha":

| Um relógio atrasado em | Última escrita perdida |
|---|---|
| 0 ms | 0% |
| 50 ms | 5,2% |
| 500 ms | 50,3% |

Ninguém recebe erro. A mudança simplesmente some. Para saber o que veio primeiro, use um número que cresce: veja [Relógios Lógicos e IDs Ordenados](logical-clocks-and-ordered-ids).

## As Pausas

Um processo pode parar por segundos sem saber: coleta de lixo, uma máquina virtual que foi movida, um computador sem memória. Quando volta, para ele nenhum tempo passou.

```mermaid
sequenceDiagram
    participant A as Servidor A
    participant S as Armazenamento
    participant B as Servidor B
    A->>A: verifica: a trava é minha
    Note over A: congelado por 3 s
    Note over B: a trava venceu
    B->>S: pega a trava e grava
    A->>S: grava também
```

No meu teste, o processo verificou o prazo de 2 segundos e ele valia. Congelou por 3 segundos na linha seguinte. Quando ia gravar, o prazo já tinha passado. Verificar de novo logo antes não resolve: a pausa pode acontecer depois da verificação.

A solução está em quem **recebe** a escrita. Cada vez que alguém pega a trava, recebe um número maior. O armazenamento recusa um número menor que o último visto. Isso se chama *fencing token*, e aparece em [Consenso e Serviços de Coordenação](consensus-and-coordination-services).

## Trade-offs

- **Um limite de tempo curto** descobre falhas cedo, e cria alarmes falsos.
- **Perguntar a vários** e confiar na maioria é mais seguro que confiar em um, e mais lento.
- **Em uma máquina, quase nada disso existe.** Antes de dividir o sistema, veja se um servidor maior basta.

## Perguntas de Entrevista

- O que pode ter acontecido quando um pedido passa do limite de tempo?
- Por que um servidor congelado é pior que um morto?
- Que relógio você usa para medir quanto uma função demorou, e por quê?
- Por que verificar a trava de novo antes de gravar não resolve o problema da pausa?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/), 2ª Edição (O'Reilly, 2024) — Capítulo 9, "The Trouble with Distributed Systems"
- Google Research, ["Spanner: Google's Globally-Distributed Database"](https://research.google/pubs/spanner-googles-globally-distributed-database/) (OSDI 2012) — a API TrueTime
- [AWS — Amazon Time Sync Service](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/set-time.html) — orientação atual de sincronização de relógio de provedor de nuvem
- [Java Platform — Understanding G1 GC pause times](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-g1-garbage-collector1.html)
