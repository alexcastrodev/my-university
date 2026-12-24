---
version: 1.1
updatedAt: 2026-12-24
title: Serviços Stateless e o Desacoplamento entre Computação e Dados
description: "Com a sessão na memória e 3 servidores, só 33% dos pedidos reconheceram o usuário. E um limite de 100 pedidos deixou passar 300. O que não pode ficar dentro de um servidor, e onde colocar."
difficulty: Beginner
readingTime: 4
tags:
  - Fundamentos
  - Escalabilidade
  - Sistemas Distribuídos
  - Tolerância a Falhas
prerequisites:
  - Fundamentos de rede cliente-servidor
related:
  - Horizontal vs. Vertical Scaling
  - Load Balancing Strategies
  - CAP Theorem
---

## Visão Geral

A aplicação funciona no seu computador e em um servidor. Você liga mais dois, e os usuários reclamam que são deslogados o tempo todo. Simulei: login guardado na memória, 3 servidores, cada pedido indo para qualquer um deles.

| | Esperado | Aconteceu |
|---|---|---|
| Pedidos que reconhecem o usuário | 100% | **33%** |
| Pedidos aceitos com limite de 100 | 100 | **300** |

Cada servidor só sabe do que passou por ele. Um serviço **sem estado** não guarda nada importante entre um pedido e outro. Aí qualquer servidor responde a qualquer pedido, e você pode criar, remover e atualizar à vontade.

## Onde o Estado Se Esconde

| O quê | O que dá errado com vários servidores | Onde colocar |
|---|---|---|
| Sessão | o usuário é deslogado | Redis, banco ou token assinado |
| Limite de pedidos | se multiplica pelos servidores | Redis |
| Arquivo enviado pelo usuário | existe em um só | armazenamento de objetos |
| Tarefa agendada | roda 3 vezes | trava no banco, ou agendador |
| Fila na memória | se perde ao atualizar | fila ou tabela |
| Conexão WebSocket | o aviso vai ao servidor errado | Redis para avisar entre eles |
| Cache | cada um mostra um valor | prazo curto, ou Redis |

O cache é a exceção que pode ficar na memória, se alguns segundos de atraso não fizerem mal. O teste: **se eu desligar este servidor agora, algo se perde ou fica errado?**

```mermaid
flowchart LR
    L["Balanceador"] --> A["Servidor 1"]
    L --> B["Servidor 2"]
    L --> C["Servidor 3"]
    A --> R[("Redis: sessões, limites")]
    B --> R
    C --> R
    A --> D[("Banco")]
    B --> D
    C --> D
```

O estado não sumiu. Mudou-se para sistemas feitos para cuidar dele.

## Sessão: Duas Opções

**No Redis ou no banco.** O cookie leva um número aleatório, e o servidor procura. Sair é apagar a linha. Custa menos de 1 ms.

**Em um token assinado (JWT).** O servidor só confere a assinatura, sem consultar nada. Mas sair é difícil: o token vale até vencer. Use prazos curtos, de minutos, e um segundo para renovar, que é conferido no banco.

Para um site comum, a primeira é mais simples e mais segura.

## A Tarefa Que Roda Três Vezes

O e-mail diário dentro da aplicação sai uma vez por servidor. No PostgreSQL, quem conseguir a trava faz:

`SELECT pg_try_advisory_lock(42)`

Se responder `false`, outro já está fazendo. Marque também no banco que o dia foi feito, para o caso de um começar depois de o outro terminar.

## Sessões "Grudadas"

O balanceador pode mandar sempre o mesmo usuário ao mesmo servidor. Resolve os 33%, e traz o problema de volta a cada atualização: aquele servidor desliga, e os usuários dele perdem tudo. Use para melhorar um cache, e nunca para guardar o que importa.

## Desligar Bem

Um servidor sem estado ainda tem pedidos no meio. Ao receber `SIGTERM`: pare de aceitar novos, termine os atuais e feche. Sem isso, cada atualização quebra alguns pedidos.

## Trade-offs

- **Estado fora**: servidores que podem ser trocados, e mais uma ida pela rede.
- **Estado na memória**: o mais rápido possível, e prende você a uma máquina.
- **O Redis vira essencial**: se ele cai, todos são deslogados. Dê a ele uma cópia, ou guarde as sessões no banco.

## Perguntas de Entrevista

- Por que um limite de 100 deixa passar 300?
- Como saber se algo na memória é um problema?
- Por que é difícil encerrar a sessão de um JWT?
- O que um servidor precisa fazer ao receber `SIGTERM`?

## Referências

- Martin Fowler — [Software Architecture Guide](https://martinfowler.com/architecture/) (sobre separação de preocupações como princípio arquitetural)
- Martin Kleppmann, *Designing Data-Intensive Applications*, 2ª Edição (O'Reilly) — Capítulo 1, "Reliable, Scalable, and Maintainable Applications"
- [The Twelve-Factor App — VI. Processes](https://12factor.net/processes) (execute a aplicação como um ou mais processos stateless)
- [AWS Well-Architected Framework — Reliability Pillar](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html)
