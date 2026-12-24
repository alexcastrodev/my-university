---
version: 1.1
updatedAt: 2026-12-24
title: Serviços de Consenso e Coordenação
description: "Com um de três nós vivo, o etcd recusou gravar. E uma trava dele não impediu dois servidores de gravarem juntos, até o armazenamento conferir um número. Como a maioria decide, e para que usar o etcd."
difficulty: Advanced
readingTime: 6
tags:
  - Sistemas Distribuídos
  - Consenso
  - Tolerância a Falhas
  - Coordenação
prerequisites:
  - Noções básicas de replicação de banco de dados
  - Leituras/escritas de quórum
  - CAP Theorem
related:
  - label: CAP Theorem
    slug: cap-theorem
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - Linearizability
  - Two-Phase Commit
---

## Visão Geral

Peguei uma trava no etcd, que existe exatamente para isso. O servidor A congelou, a trava venceu, o servidor B a pegou e gravou. Então o A voltou e **gravou por cima**. A trava funcionou como documentado, e mesmo assim dois servidores gravaram.

Esta lição mostra como várias máquinas concordam sobre algo, o que uma trava delas garante, e a pequena verificação que falta.

Fiz os testes com o etcd 3.5 e três nós.

## A Maioria Decide

**Consenso** é várias máquinas concordarem com um valor, mesmo que algumas falhem. A regra é simples: uma decisão vale quando a **maioria** aceita. Duas maiorias diferentes sempre têm um nó em comum, então duas decisões contrárias não passam juntas.

| Nós | Maioria | Quantos podem falhar |
|---|---|---|
| 2 | 2 | 0 |
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

Quatro nós não são melhores que três. Use 3 ou 5.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant L as Líder
    participant A as Nó 2
    participant B as Nó 3
    C->>L: gravar x
    L->>A: gravar x
    L->>B: gravar x
    A-->>L: gravado
    Note over L: 2 de 3: decidido
    L-->>C: ok
```

Um nó é o **líder** e recebe as escritas. Se ele some, os outros votam em outro. O algoritmo mais usado é o **Raft**.

| Teste | Resultado |
|---|---|
| Gravar com tudo funcionando | 0,9 ms, na mesma máquina |
| O líder foi isolado | a maioria voltou a gravar entre 0,8 e 1,1 s depois |
| Dois dos três nós parados, gravar | erro |
| Dois dos três parados, leitura normal | erro |
| Dois dos três parados, leitura que aceita dado velho | respondeu |

Sem maioria, ele prefere parar. Mais nós não deixam a escrita mais rápida: o líder precisa esperar mais respostas.

## Você Não Escreve Isso

O Raft é difícil de implementar direito. Use um serviço pronto: **etcd**, **ZooKeeper** ou **Consul**. O Kubernetes guarda todo o seu estado no etcd.

Eles servem para informação pequena e importante:

- Quem é o líder.
- Quais servidores estão vivos.
- Travas entre máquinas.
- Configuração que todos precisam ver ao mesmo tempo.

Não servem para os dados da aplicação. O limite recomendado do etcd é de 8 GB.

## Uma Trava Sozinha Não Basta

Uma trava entre máquinas tem um prazo. Sem ele, um servidor que morre ficaria com a trava para sempre. No teste, com 2 segundos, o B conseguiu pegá-la 2,3 segundos depois.

O problema é o A estar vivo e lento. Ele não sabe que perdeu a trava.

| Armazenamento | O A, que voltou atrasado |
|---|---|
| Aceita qualquer escrita | **gravou por cima do B** |
| Confere o número da trava | foi recusado |

No etcd, cada mudança recebe um número que só cresce (`revision`). O A tinha 204 e o B tinha 206. Mande o número junto com a escrita, e o armazenamento recusa os menores:

```sql
UPDATE files SET content = $1, lock_number = $2
WHERE id = $3 AND lock_number <= $2;
```

Se alterou zero linhas, alguém mais novo já passou. Isso se chama *fencing token*.

Se o armazenamento não sabe conferir, trate a trava como algo que **reduz** trabalho repetido, e não como algo que o impede.

## Talvez Você Não Precise

Se o sistema inteiro usa um PostgreSQL, ele já é o ponto central. Uma trava consultiva (`pg_advisory_lock`) ou uma linha com prazo resolve a maioria dos casos, sem outro sistema para cuidar.

No Kubernetes, use o objeto `Lease` para escolher um líder: ele já usa o etcd que está lá.

## Trade-offs

- **Nunca decide duas coisas**, e para sem maioria.
- **Coloque os nós em lugares diferentes.** Três nós na mesma máquina falham juntos.
- **Entre regiões distantes**, cada escrita espera a viagem da rede.
- **Um prazo curto** descobre uma falha cedo, e troca de líder por qualquer lentidão.

## Perguntas de Entrevista

- Por que quatro nós não toleram mais falhas que três?
- O que acontece com o etcd com só um de três nós vivo?
- Como dois servidores podem gravar juntos, mesmo com uma trava?
- O que é um fencing token, e quem o confere?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2ª Edição](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Capítulo 10, "Consistency and Consensus", seções "Consensus" e "Coordination Services"
- Diego Ongaro e John Ousterhout, ["In Search of an Understandable Consensus Algorithm"](https://raft.github.io/raft.pdf) (artigo do Raft, USENIX ATC 2014)
- [etcd Documentation — Why etcd](https://etcd.io/docs/v3.5/learning/why/)
- [Apache ZooKeeper — ZooKeeper Recipes and Solutions](https://zookeeper.apache.org/doc/r3.9.4/recipes.html) (locks, eleição de líder)
- [Kubernetes Documentation — Operating etcd clusters for Kubernetes](https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/)
