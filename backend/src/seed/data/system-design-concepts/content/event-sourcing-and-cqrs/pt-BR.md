---
version: 1.1
updatedAt: 2026-12-24
title: "Event Sourcing e CQRS"
description: "Gravar o que aconteceu em vez do estado atual. Sem um número de versão, cinco saques passaram juntos e o saldo ficou em -300. Como gravar eventos, quando usar uma foto do estado, e por que a maioria dos sistemas não precisa disso."
difficulty: Advanced
readingTime: 7
tags:
  - Modelagem de Dados
  - Arquitetura Orientada a Eventos
  - CQRS
  - Trilha de Auditoria
prerequisites:
  - Relational vs. Document Data Models
related:
  - label: Read/Write Splitting and CQRS-Lite
    slug: read-write-splitting-and-cqrs-lite
  - label: The Transactional Outbox Pattern
    slug: outbox-pattern
  - label: Change Data Capture (CDC)
    slug: change-data-capture
---

## Visão Geral

Uma conta tinha 100. Cinco saques de 80 chegaram ao mesmo tempo, e **os cinco** passaram. O saldo ficou em **-300**. Os eventos foram gravados certinho, um por um, e mesmo assim o resultado estava errado. Uma coluna com o número da versão resolveu.

Em um sistema comum, você grava o estado atual: `balance = 20`. Em event sourcing, grava o que aconteceu: "depositou 100", "sacou 80". O saldo é a soma dos eventos.

Fiz os testes com o PostgreSQL 18.

## Os Eventos

```sql
CREATE TABLE events (
  stream  int,
  version int,
  type    text NOT NULL,
  amount  int NOT NULL,
  PRIMARY KEY (stream, version)
);
```

Um **stream** é a história de uma coisa, aqui uma conta. As linhas nunca são alteradas nem apagadas. Para corrigir um erro, grave um evento novo que o corrige.

O que você ganha:

- **A história completa**, sem uma tabela de auditoria separada.
- **Respostas sobre o passado.** "Quantas pessoas tiraram um item antes de comprar?" pode ser respondido mesmo que ninguém tenha pensado nisso na época.
- **O motivo**, e não só o resultado: "cancelado pelo cliente" diz mais que `active = false`.

## A Versão Protege

Para sacar, você lê os eventos, calcula o saldo, decide e grava. Se duas pessoas fazem isso juntas, as duas veem o mesmo saldo.

Com a versão na chave primária, cada uma tenta gravar o próximo número. Só uma consegue:

| 5 saques de 80, saldo de 100 | Passaram | Saldo final |
|---|---|---|
| Sem versão | 5 | **-300** |
| Com versão | 1 | 20 |

As outras quatro recebem o erro de chave duplicada. Elas leem de novo, veem que não há saldo e recusam.

Isso tem um custo quando muita gente escreve no mesmo stream. Com 20 escritores e 500 eventos, houve 1.173 conflitos. Mantenha os streams pequenos: um por conta, e não um para o banco inteiro.

## Ler o Estado

| Eventos no stream | Tempo para somar |
|---|---|
| 100 | 0,3 ms |
| 10.000 | 6,8 ms |
| 1.000.000 | 679 ms |
| 1.000.000, com uma foto a cada 100 | 1,6 ms |

Uma foto do estado, ou **snapshot**, grava o resultado até uma versão, e depois você soma só o resto. Com centenas de eventos, não precisa dela.

## CQRS: Outro Modelo para Ler

"Quais contas têm mais de 1.000?" exigiria somar todas. Então você mantém tabelas prontas, atualizadas a partir dos eventos. Elas se chamam **projeções**.

```mermaid
flowchart LR
    C["Sacar 80"] --> V["Valida"]
    V --> E[("Eventos")]
    E --> P1["Saldos"]
    E --> P2["Relatório do mês"]
    P1 --> Q["Telas"]
    P2 --> Q
```

Separar o modelo que escreve do que lê é o **CQRS**. Você pode usá-lo sem event sourcing, e é muito mais comum assim: veja [Read/Write Splitting e CQRS-Lite](read-write-splitting-and-cqrs-lite).

Se uma projeção tem um defeito, apague-a, corrija o código e processe os eventos de novo. Para isso:

- O código precisa dar sempre o mesmo resultado. Não use a hora atual nem a cotação de hoje: grave esses valores no evento.
- **Não mande e-mails em uma projeção.** Ao processar de novo, todos seriam enviados outra vez.

## O Que Ninguém Conta no Começo

- **Eventos antigos ficam para sempre.** Se o formato muda, o código precisa entender o velho e o novo, de vez.
- **Apagar dados pessoais é difícil**, porque nada é apagado. Guarde os dados fora dos eventos, ou criptografe com uma chave por pessoa e apague a chave: veja [Data Deletion e Crypto-Shredding](data-deletion-and-crypto-shredding).
- **A projeção tem um atraso.** O usuário saca e ainda vê o saldo antigo por alguns momentos.

## Quando Usar

Use quando a história **é** o negócio: contas, estoque, reservas com muitas regras. E só nessa parte do sistema.

Se você só precisa saber quem mudou o quê, uma tabela de auditoria basta. Se só precisa avisar outros sistemas, use o [outbox](outbox-pattern).

## Trade-offs

- **Ganha história e ganha complexidade**: projeções, versões de eventos, fotos do estado.
- **É difícil sair depois.** Experimente em uma parte pequena primeiro.
- **Uma tela que só cadastra e lista** não ganha nada com isso.

## Perguntas de Entrevista

- Como o número da versão impede dois saques de passarem juntos?
- Quando você precisa de uma foto do estado?
- Por que uma projeção não deve mandar e-mails?
- Qual é a diferença entre event sourcing e uma tabela de auditoria?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 3, "Data Models and Query Languages", seção "Event Sourcing and CQRS"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- Martin Fowler, ["Event Sourcing"](https://martinfowler.com/eaaDev/EventSourcing.html) (padrões eaaDev)
- Greg Young, ["CQRS Documents"](https://cqrs.files.wordpress.com/2010/11/cqrs_documents.pdf) — o relato original coletado de CQRS e sua relação com event sourcing
- [Kurrent (anteriormente EventStoreDB) — What is Event Sourcing?](https://www.kurrent.io/event-sourcing)
