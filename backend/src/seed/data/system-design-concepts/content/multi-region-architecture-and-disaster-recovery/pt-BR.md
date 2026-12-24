---
version: 1.1
updatedAt: 2026-12-24
title: "Arquitetura Multi-Região e Recuperação de Desastres"
description: "Desligamos a região principal, e 673 pedidos já confirmados aos clientes sumiram. Esperar a outra região evita isso, e as escritas caíram de 6.468 para 563 por segundo. Como escolher quanto perder."
difficulty: Advanced
readingTime: 5
tags:
  - Confiabilidade
  - Sistemas Distribuídos
  - Escalabilidade
  - Replicação
  - SRE
prerequisites:
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "CAP Theorem"
    slug: cap-theorem
related:
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
---

## Visão Geral

Pus um PostgreSQL 18 em uma "região" e uma cópia em outra, com 40 ms de distância em cada sentido. Durante um fluxo de pedidos, desliguei a principal e promovi a cópia:

| | Pedidos |
|---|---|
| Confirmados aos clientes | 80.022 |
| Na cópia | 79.349 |
| **Perdidos** | **673** |

A cópia estava saudável e menos de um segundo atrasada. Mesmo assim, clientes receberam "pedido confirmado", e o pedido não existe.

Dá para evitar: só confirmar depois que a outra região tiver. Isso tem um preço:

| Escritas por segundo | Sem esperar | Esperando a outra região |
|---|---|---|
| 1 conexão | 644 | **12** |
| 50 conexões | 6.468 | 563 |
| 50 na **mesma linha** | 507 | **25** |

Nenhuma configuração escapa disso. A luz leva tempo, e você escolhe entre **perder um pouco** e **esperar sempre**.

## Dois Números

Pergunte ao negócio, antes de desenhar:

- **RPO**: quantos dados podem se perder? "Os últimos 5 segundos."
- **RTO**: quanto tempo pode ficar parado? "Uma hora."

| Estratégia | Perde | Volta em | Custo |
|---|---|---|---|
| Backup em outra região | horas | horas | muito baixo |
| Banco copiado, servidores desligados | segundos | dezenas de minutos | baixo |
| Tudo ligado, esperando | segundos | minutos | quase o dobro |
| As duas atendendo | segundos ou nada | segundos | o dobro, e código complexo |

A primeira linha basta para a maioria das empresas, **se o backup já foi restaurado uma vez**. Os tempos são ordens de grandeza típicas: meça os seus.

```mermaid
flowchart LR
    U["Usuários"] --> D["DNS"]
    D --> A["Região A: escreve"]
    D -.->|"se A cair"| B["Região B: esperando"]
    A -->|"cópia, 40 ms"| B
```

## Primeiro, Várias Zonas

Uma região tem várias **zonas**: prédios separados, a 1 ou 2 ms um do outro. Esperar uma cópia a essa distância custa pouco, e protege de incêndio, energia e rede de um prédio.

Faça isso primeiro. Outra região só protege do que afeta **todas** as zonas, o que é mais raro, mas acontece: em outubro de 2025, uma falha de DNS em um serviço de banco afetou grande parte de uma região da AWS por horas.

## Quem Aperta o Botão

A troca automática parece óbvia, e é perigosa. Se as regiões só param de **falar entre si**, as duas acham que a outra morreu e ambas aceitam pedidos. Depois, há duas histórias diferentes, e ninguém consegue juntar.

- Dentro de uma região: automática, com maioria de três votos.
- Entre regiões: muitas empresas preferem que **uma pessoa** decida, com **um comando** para executar.

## O Que Se Costuma Esquecer

O banco foi, e mesmo assim o site não volta:

- **Senhas e certificados** só existiam na região A.
- **As imagens** dos contêineres também.
- **O login** passa por A.
- **O limite de máquinas** em B é 10, e você precisa de 80.
- **O DNS** ficou guardado por uma hora.
- **Arquivos** enviados pelos usuários não foram copiados.
- A **página que explica o incidente** estava hospedada em A.

Só se descobre testando. Troque de região de propósito, em uma terça de manhã, e anote o tempo. Se você tem medo de fazer isso, já sabe a resposta sobre o plano.

## Atender das Duas

Dá velocidade a quem está longe, e a troca sai quase de graça. Mas duas regiões gravando os mesmos dados criam conflitos. A saída é cada dado ter **uma casa**: clientes da Europa gravam na Europa, os do Brasil no Brasil. Veja [Replicação com Vários Líderes](multi-leader-and-leaderless-replication).

## Cópia Não É Backup

Um `DELETE` sem `WHERE` chega à outra região em 40 ms. Guarde backups em **outra conta**, que as credenciais de produção não consigam apagar.

## Trade-offs

- **Não esperar**: rápido, e perde os últimos instantes.
- **Esperar**: não perde nada, e cada escrita paga a distância. Se a outra região cai, as escritas param, a menos que haja uma terceira.
- **Várias regiões** também multiplicam os jeitos de falhar. Para muitos produtos, ficar parado duas horas por ano sai mais barato.

## Perguntas de Entrevista

- Como pedidos confirmados sumiram com uma cópia saudável?
- Por que as escritas na mesma linha caíram para 25 por segundo?
- O que dá errado em uma troca automática se só a rede entre as regiões cai?
- Por que a cópia em outra região não substitui o backup?

## Referências

- [Site Reliability Engineering — Data Integrity: What You Read Is What You Wrote](https://sre.google/sre-book/data-integrity/) — Google SRE Book, Capítulo 26 (referencia exercícios DiRT validando procedimentos de restauração contra SLOs)
- [The Site Reliability Workbook — Data Processing Pipelines](https://sre.google/workbook/data-processing/) — Google SRE Workbook, Capítulo 13 (define Disaster Recovery Testing (DiRT) e seu uso em simular interrupções regionais)
- [AWS Well-Architected Framework — Reliability Pillar](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html) — Amazon Web Services
- [Disaster Recovery of Workloads on AWS: Recovery in the Cloud](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-workloads-on-aws.html) — AWS Whitepaper, define RTO/RPO e camadas de estratégia de DR (backup and restore, pilot light, warm standby, multi-site active/active)
- [Architecting disaster recovery for cloud infrastructure outages](https://docs.cloud.google.com/architecture/disaster-recovery) — Google Cloud Architecture Center
