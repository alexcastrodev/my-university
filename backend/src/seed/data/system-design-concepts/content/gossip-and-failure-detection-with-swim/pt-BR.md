---
version: 1.0
updatedAt: 2026-12-23
title: "Gossip e detecção de falhas com SWIM"
description: "Como milhares de máquinas sabem quem está vivo sem todas falarem com todas. Uma simulação do protocolo SWIM: 2 mensagens por nó, com 10 ou 10 mil nós, e sondagens indiretas que reduzem as acusações falsas de 190 para 8 por período."
difficulty: Advanced
readingTime: 7
tags:
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Escalabilidade
  - Fundamentos
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
related:
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "Consistent Hashing"
    slug: consistent-hashing
  - label: "Merkle Trees: Hash Trees for Efficient Verification and Anti-Entropy"
    slug: merkle-trees
---

## Visão Geral

Um cluster precisa saber quais máquinas estão vivas, para dividir os dados e enviar requisições. Há dois problemas nessa pergunta: **perceber** que uma morreu, e **contar** às outras.

A solução direta é todas enviarem "estou viva" para todas. Com 1.000 máquinas, é quase 1 milhão de mensagens por período. O SWIM, publicado em 2002, faz as duas coisas com **cerca de 2 mensagens por máquina**, seja qual for o tamanho do cluster. O Consul e outras ferramentas o usam pela biblioteca `memberlist`.

## Perceber: Pergunte a Uma, ao Acaso

A cada período (1 segundo, por exemplo), cada membro escolhe **um** outro ao acaso e envia um `ping`.

1. Respondeu com um `ack`: tudo bem.
2. Não respondeu: peça a **k** outros membros que tentem (`ping-req`).
3. Nenhum conseguiu: o membro é suspeito.

```mermaid
sequenceDiagram
  participant A
  participant C
  participant B
  A->>B: ping
  Note over A,B: sem resposta no prazo
  A->>C: ping-req(B)
  C->>B: ping
  B-->>C: ack
  C-->>A: B está vivo
```

Parece pouco perguntar só a um. Mas todos fazem isso, então cada membro é escolhido, em média, uma vez por período. Simulei, contando os períodos até **alguém** perceber uma morte:

| Membros | Primeiro a perceber | Mensagens por membro | Todos contra todos |
|---|---|---|---|
| 10 | 1,56 período | 2,5 | 9 |
| 100 | 1,63 | 2,1 | 99 |
| 1.000 | 1,59 | 2,0 | 999 |
| 10.000 | 1,60 | 2,0 | 9.999 |

Nem o tempo nem a carga crescem. O paper prevê `e / (e - 1)`, que é 1,58.

## Por Que Pedir a Outros

Um pacote perdido não é uma morte. Talvez só o caminho entre A e B esteja ruim. Na simulação, com 1.000 membros **saudáveis**, quantos foram acusados em cada período:

| Perda de pacotes | Só ping | k = 1 | k = 3 |
|---|---|---|---|
| 1% | 20 | 0,8 | 0 |
| 5% | 98 | 18 | 0,6 |
| 10% | **190** | 66 | **8** |

Com 10% de perda e 3 ajudantes, custou 4,3 mensagens em vez de 2, e só quando o primeiro ping falhava.

## Contar: Gossip

Quem descobre não avisa todo mundo. Pega carona: anexa a notícia às mensagens de `ping` e `ack` que já ia enviar. Quem recebe faz o mesmo. O número dos que sabem quase dobra a cada período:

| Membros | Períodos até todos saberem |
|---|---|
| 10 | 6,6 |
| 100 | 12,6 |
| 1.000 | 18,0 |
| 10.000 | 24,0 |

Dez vezes mais máquinas custam 6 períodos a mais. E resiste a perdas: com 10% das mensagens perdidas, 1.000 membros levaram 19,9 períodos em vez de 18. Contando a 3 vizinhos por período, em vez de 1, caiu para 8,1.

O preço é que, por alguns segundos, **membros diferentes têm listas diferentes**.

## Suspeite Antes de Declarar Morto

Mesmo com ajuda, há enganos: uma pausa longa de GC parece uma morte. Por isso o SWIM primeiro espalha "B é **suspeito**", e dá tempo para ele se defender. Se B ouvir, responde "estou vivo" com um **número de encarnação** maior, que cancela a suspeita. Só B pode aumentar o próprio número, então uma suspeita velha não vence uma defesa nova.

Sobra um caso: quando o lento é **quem acusa**. Ele não processa as respostas a tempo e acusa membros saudáveis. A extensão Lifeguard, da HashiCorp, faz um membro que desconfia de si mesmo esperar mais antes de acusar os outros.

## O Que o Gossip Não Resolve

- **Escolher um líder ou garantir um só dono.** Dois membros podem ter listas diferentes no mesmo instante. Para isso, use consenso (Raft, etcd, ZooKeeper).
- **Uma rede dividida.** Cada lado declara o outro morto e segue. O que fazer depois é uma decisão da aplicação.
- **Dados importantes.** Serve para o estado do cluster, pequeno e que pode atrasar.

Um desenho comum usa os dois: gossip para saber quem está vivo entre milhares, e consenso entre 3 ou 5 para decidir.

## Trade-offs

- **Período curto ou poucos enganos.** Detectar em 1 segundo significa acusar mais. Comece com o padrão da biblioteca.
- **Abaixo de algumas dezenas de máquinas, não precisa.** Um heartbeat no banco, ou a própria plataforma (Kubernetes), basta.
- **Cifre e autentique.** Quem entra no gossip pode declarar os outros mortos.
- **Membros removidos podem voltar.** Guarde o registro da morte por um tempo, ou uma mensagem velha ressuscita o membro.
- **A simulação é simples.** As perdas são independentes e não há máquinas lentas. Redes reais falham em grupo.

## Perguntas de Entrevista

- Por que o tempo de detecção no SWIM não cresce com o cluster?
- O que muda se você tirar o `ping-req`?
- Um membro foi declarado morto por engano. Como ele volta?
- Por que não usar gossip para escolher quem processa um pagamento?

## Referências

- [Das, Gupta e Motivala, "SWIM: Scalable Weakly-consistent Infection-style Process Group Membership Protocol", DSN 2002](https://doi.org/10.1109/DSN.2002.1028914)
- [Dadgar, Phillips e Currey, "Lifeguard: Local Health Awareness for More Accurate Failure Detection", 2017](https://arxiv.org/abs/1707.00788)
- [HashiCorp memberlist](https://github.com/hashicorp/memberlist)
