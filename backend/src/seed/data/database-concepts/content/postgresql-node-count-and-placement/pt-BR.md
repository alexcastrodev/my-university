---
version: 1.1
updatedAt: 2026-12-24
title: "Contagem de Nós e Posicionamento Geográfico do PostgreSQL"
summary: Por que um cluster de PostgreSQL precisa de um número ímpar de votos, onde colocar cada servidor e o que acontece quando faltam votos.
---
## Objective

Dois servidores com uma cópia dos dados parecem suficientes. Mas, se eles param de se ver, qual está certo? Nenhum tem como saber. Esta lição mostra por que o número precisa ser ímpar, onde colocar cada um e o que acontece com o banco quando faltam votos.

## Use Cases

- Escolher quantos servidores ter.
- Dividi-los entre zonas ou data centers.
- Economizar com um servidor pequeno que só vota.

## Deep Dive

Testei com três PostgreSQL 17, Patroni e três etcd.

### Por que dois não bastam

Com dois, "o outro caiu" e "a rede entre nós caiu" são iguais. Se a réplica assume sozinha, pode haver dois principais. Se ela não assume, não há troca automática. Um terceiro voto resolve: quem tem 2 de 3 decide.

| Votos | Maioria | Pode perder |
|---|---|---|
| 2 | 2 | **0** |
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |

Quatro não são melhores que três: custam mais, e só podem perder um do mesmo jeito.

### Quem vota não precisa ter os dados

```mermaid
flowchart TB
    subgraph Z1 ["Zona A"]
        P["PostgreSQL principal<br/>etcd 1"]
    end
    subgraph Z2 ["Zona B"]
        R1["PostgreSQL réplica<br/>etcd 2"]
    end
    subgraph Z3 ["Zona C"]
        W["só etcd 3"]
    end
    P -->|WAL| R1
    P -.-|etcd| W
    R1 -.-|etcd| W
```

O terceiro pode ser uma máquina bem pequena, só com o etcd. Você precisa de três lugares para os **votos**, e de pelo menos dois para os **dados**.

### Distribua pelo que pode falhar junto

A pergunta não é "quantos?", e sim "o que cai junto?".

- **A mesma máquina física:** duas máquinas virtuais nela são uma só.
- **A mesma zona:** energia e rede caem para todos.
- **Dois data centers, votos 2 + 1:** se cai o que tem 2, o outro não tem maioria. O terceiro lugar precisa ser independente de verdade.

### Quando faltam votos, as escritas param

Desliguei 2 dos 3 etcd, com todos os PostgreSQL saudáveis. Em menos de 20 segundos, **os três ficaram somente leitura**. É de propósito: sem maioria, o principal não tem como ter certeza de que ainda é o principal.

Então o etcd é tão importante quanto o banco. Dê a ele um disco rápido, monitore, e nunca atualize dois ao mesmo tempo. Se você prefere continuar escrevendo nesse caso, o Patroni tem o `failsafe_mode`, que exige que o principal alcance **todos** os membros.

### Quantas cópias dos dados?

| | Quando |
|---|---|
| 1 servidor + backup | sistema interno, pode parar por horas |
| 2 com dados + 1 voto | uma escolha comum; resiste à perda de um |
| 3 com dados | uma cópia síncrona que continua existindo durante uma manutenção |
| mais 1, longe | perda de uma região inteira, com troca manual |

O backup fica em outro lugar, em qualquer uma das linhas.

## Trade-offs

- **Mais servidores são mais coisas que quebram.** Três bem cuidados valem mais que sete esquecidos.
- **Entre cidades distantes, cada voto demora mais.** Mantenha os votos na mesma região e envie só uma cópia para longe.
- **Em um serviço gerenciado, essa escolha já vem pronta** com a opção "Multi-AZ".

## Documentation Links

- [PostgreSQL 12 High Availability Cookbook, 3rd Edition (Packt, 2020), Chapter 1: "Architectural Considerations", recipes "Picking redundant copies" and "Selecting locations", p. 15-21](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [PostgreSQL Documentation: Synchronous Replication](https://www.postgresql.org/docs/current/runtime-config-replication.html) - doc
- [PostgreSQL Documentation: High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/warm-standby.html) - doc
- [Patroni Documentation: Architecture and DCS-based quorum](https://patroni.readthedocs.io/en/latest/) - doc
