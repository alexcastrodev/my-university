---
version: 1.0
updatedAt: 2026-12-23
title: "Conferindo desenhos com TLA+"
description: "Descreva um desenho e deixe um programa experimentar toda ordem possível dos eventos. Uma trava com validade é modelada em 20 linhas, a ferramenta acha em menos de um segundo a sequência que sobrescreve um dado mais novo, e depois confirma a correção."
difficulty: Advanced
readingTime: 8
tags:
  - Sistemas Distribuídos
  - Métodos Formais
  - Concorrência
  - Correção
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
related:
  - label: "Application-Level Locks for External-I/O Critical Sections"
    slug: application-level-locks-for-external-io-critical-sections
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Linearizability"
    slug: linearizability
---

## Visão Geral

Alguns defeitos só aparecem quando cinco coisas acontecem em uma ordem exata. Nenhum teste experimenta essa ordem, e nenhum revisor a imagina. **TLA+** é uma linguagem para descrever um desenho, e o **TLC** é um programa que experimenta **todas** as ordens e mostra a mais curta que quebra uma regra. Ele confere a ideia, antes de o código existir.

Engenheiros da Amazon relataram em 2015 que usaram TLA+ em 10 sistemas grandes, como o S3 e o DynamoDB, e que ele agregou valor em todos. Um dos defeitos do DynamoDB exigia uma sequência de 35 passos. Segundo eles, engenheiros sem experiência anterior tiveram resultados úteis em 2 a 3 semanas.

## O Desenho a Conferir

Uma trava com prazo de validade, o padrão do Redis e de muitos agendadores. Um processo pega a trava, faz o trabalho e grava o resultado. Se ele morre, a trava vence e outro assume.

A regra que queremos: **o dado gravado nunca volta para uma versão mais antiga.**

## Descrevendo o Sistema

Uma especificação tem as variáveis, o estado inicial e os passos que podem acontecer. Cada trava recebe um número crescente (`last`), e `held` guarda o número que cada processo **acredita** ter.

```tla
Init == /\ holder = None /\ last = 0 /\ stored = 0
        /\ held = [c \in Clients |-> 0]

Acquire(c) == /\ holder = None /\ held[c] = 0 /\ last < MaxToken
              /\ last' = last + 1
              /\ holder' = c
              /\ held' = [held EXCEPT ![c] = last + 1]
              /\ UNCHANGED stored

Expire == /\ holder # None
          /\ holder' = None                 \* o processo não é avisado
          /\ UNCHANGED <<last, held, stored>>

Write(c) == /\ held[c] # 0
            /\ stored' = IF Fencing /\ held[c] < stored THEN stored ELSE held[c]
            /\ held' = [held EXCEPT ![c] = 0]
            /\ holder' = IF holder = c THEN None ELSE holder
            /\ UNCHANGED last

Next == Expire \/ \E c \in Clients : Acquire(c) \/ Write(c)
Spec == Init /\ [][Next]_vars

NeverGoesBack == [][stored' >= stored]_stored
```

Como ler:

- `/\` é "e", `\/` é "ou", `#` é "diferente".
- `last'`, com o apóstrofo, é o valor no **próximo** estado.
- `Next` lista tudo que pode acontecer. A ordem não está escrita em lugar nenhum: o TLC experimenta todas.
- `Expire` pode acontecer a qualquer momento. Esse é o coração do modelo: uma pausa do coletor de lixo ou uma rede lenta não pedem licença.

## A Resposta do TLC

Com dois processos e `Fencing = FALSE`, em menos de um segundo:

```
Error: Action property NeverGoesBack is violated.
State 2: <Acquire(a)>   holder = a      held = (a :> 1 @@ b :> 0)   stored = 0
State 3: <Expire>       holder = None   held = (a :> 1 @@ b :> 0)   stored = 0
State 4: <Acquire(b)>   holder = b      held = (a :> 1 @@ b :> 2)   stored = 0
State 5: <Write(b)>     holder = None   held = (a :> 1 @@ b :> 0)   stored = 2
State 6: <Write(a)>     holder = None   held = (a :> 0 @@ b :> 0)   stored = 1
```

O processo `a` pegou a trava e pausou. A trava venceu, `b` a pegou e gravou a versão 2. Depois `a` acordou e gravou a versão 1 por cima. Ninguém fez nada errado: o desenho permite.

## Conferindo a Correção

Com `Fencing = TRUE`, o armazenamento recusa um número menor que o último que viu. Esse é o **fencing token** (veja `application-level-locks-for-external-io-critical-sections`).

```
Model checking completed. No error has been found.
67 states generated, 34 distinct states found, 0 states left on queue.
```

Com 3 processos e 8 travas, são 1.485 estados distintos, também sem erro e também em menos de um segundo. O `0 states left on queue` é o que separa isto de um teste: dentro desses limites, não sobrou ordem para experimentar.

## Rodando

A ferramenta é um só arquivo, `tla2tools.jar`, e precisa apenas de Java:

```
java -cp tla2tools.jar tlc2.TLC -config Lease.cfg Lease.tla
```

```
SPECIFICATION Spec
PROPERTY NeverGoesBack
CHECK_DEADLOCK FALSE
CONSTANTS
  Clients = {a, b}
  None = None
  MaxToken = 3
  Fencing = FALSE
```

Há uma extensão para o VS Code. **PlusCal** é uma sintaxe alternativa, mais próxima do código comum, que é traduzida para TLA+.

## Quando Vale a Pena

- Um protocolo seu: travas, eleição de líder, replicação, migração sem parada.
- Uma máquina de estados com dinheiro: pagamento, estorno e cancelamento chegando ao mesmo tempo.
- Um desenho que já falhou duas vezes por um motivo que ninguém previu.

Para um CRUD, um teste comum basta.

## Trade-offs

- **Ele confere o desenho, não o código.** A implementação ainda pode estar errada. Use as sequências achadas pelo TLC como ideias de teste.
- **É limitado a tamanhos pequenos.** Os estados crescem muito rápido. Na prática, muitos erros de desenho já aparecem com 2 ou 3 processos.
- **Um modelo errado dá falsa segurança.** Se você esquecer o `Expire`, tudo passa. Sempre quebre o desenho de propósito, para ver o TLC reclamar.
- **Não mede desempenho.** Um desenho correto ainda pode desabar sob carga (veja `metastable-failures-and-load-shedding`).
- **A notação assusta no início.** Metade do ganho vem de escrever, sem ambiguidade, o que pode acontecer.

## Perguntas de Entrevista

- Um processo segura uma trava com validade de 30 segundos. Por que conferir a trava antes de gravar não basta?
- Qual é a diferença entre um modelo conferido e um teste que passou um milhão de vezes?
- O que você tiraria da descrição de um sistema para poder modelá-lo?
- O TLC não achou erro. O que ainda pode estar errado?

## Referências

- [Newcombe et al., "How Amazon Web Services Uses Formal Methods", Communications of the ACM, 2015](https://doi.org/10.1145/2699417)
- [Leslie Lamport: The TLA+ Home Page](https://lamport.azurewebsites.net/tla/tla.html)
- [Hillel Wayne: Learn TLA+](https://learntla.com/)
- [TLA+ tools: repositório e downloads](https://github.com/tlaplus/tlaplus)
