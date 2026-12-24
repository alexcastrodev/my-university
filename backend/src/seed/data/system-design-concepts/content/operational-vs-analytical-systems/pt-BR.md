---
version: 1.1
updatedAt: 2026-12-24
title: "Sistemas Operacionais vs. Analíticos: OLTP, OLAP, e Data Warehousing"
description: "Quatro relatórios ao lado da loja deixaram as consultas mais lentas 3 vezes piores. E uma transação esquecida aberta fez uma tabela de 1.000 linhas crescer 17 vezes. Por que separar operação e análise, e os passos antes de um data warehouse."
difficulty: Beginner
readingTime: 5
tags:
  - Modelagem de Dados
  - Escalabilidade
  - Fundamentos
  - Data Warehousing
prerequisites:
  - Conceitos básicos de banco de dados relacional
related:
  - label: Polyglot Persistence
    slug: polyglot-persistence
  - label: Change Data Capture (CDC)
    slug: change-data-capture
  - label: Batch Processing in Distributed Systems
    slug: batch-processing-in-distributed-systems
---

## Visão Geral

A loja lê um pedido por vez. O relatório lê todos. Rodei os dois no mesmo PostgreSQL 18, com 6 milhões de pedidos:

| As consultas da loja | Por segundo | Mediana | Os 1% mais lentos |
|---|---|---|---|
| Sozinhas | 32.292 | 0,43 ms | 1,28 ms |
| Com 4 relatórios ao mesmo tempo | 27.612 | 0,38 ms | **3,66 ms** |

Piorou, e não parou. Para uma empresa pequena, isso é aceitável, e um relatório sozinho levou meio segundo. O teste foi em uma máquina com 14 processadores, com tudo na memória. Em um servidor pequeno, ou com dados no disco, a loja sofre muito mais.

Há outro dano, que os tempos não mostram.

## O Relatório Que Incha as Tabelas

O PostgreSQL guarda as versões antigas de uma linha enquanto alguma transação ainda pode vê-las. Atualizei uma tabela de 1.000 linhas por 4 segundos:

| | Tamanho |
|---|---|
| Sem nada aberto | 144 kB |
| Com a transação de um relatório aberta ao lado | **2.528 kB** |

Ela nem estava trabalhando: já tinha lido os dados, e esqueceu de fechar. Toda a limpeza do banco espera a transação mais antiga. Um relatório de 2 horas, ou uma janela esquecida de uma ferramenta de SQL, faz crescer **todas** as tabelas movimentadas.

Proteja-se: `idle_in_transaction_session_timeout` e `statement_timeout` para o usuário dos relatórios.

## Dois Tipos de Trabalho

| | Operação (OLTP) | Análise (OLAP) |
|---|---|---|
| Pergunta | o pedido 42 | as vendas por mês e região |
| Linhas lidas | algumas | milhões |
| Quem pergunta | a aplicação, milhares por segundo | pessoas, algumas por minuto |
| Dados | o estado atual | o histórico |
| Armazenamento | por linha | [por coluna](column-oriented-storage-for-analytics) |

A operação apaga o passado: o cliente se muda, e o endereço antigo some. A análise quer saber onde ele morava **quando** comprou.

## Os Degraus

```mermaid
flowchart LR
    P[("Banco da loja")] -->|"1"| R[("Cópia de leitura")]
    P -->|"2. toda noite"| F["Arquivos em colunas"]
    P -->|"3. log de mudanças"| W[("Data warehouse")]
    O["Pagamentos, anúncios, suporte"] --> W
    F --> D["DuckDB"]
    W --> B["Painéis"]
```

Suba só quando o degrau anterior não bastar:

1. **Uma cópia de leitura** só para relatórios. Resolve a disputa pelo processador. Mas uma consulta longa pode atrasar a cópia ou ser cancelada por ela.
2. **Exportar toda noite** para arquivos Parquet, e consultar com o DuckDB. Não custa quase nada e aguenta centenas de milhões de linhas.
3. **Um data warehouse**: BigQuery, Snowflake, ClickHouse. Vale a pena quando há muitas fontes para cruzar, muita gente perguntando ou bilhões de linhas.

## Carregar os Dados

Hoje se carregam primeiro os dados brutos e se transforma depois, dentro do warehouse (*ELT*). Se a regra muda, recalcule sem buscar tudo de novo.

- **Dê nome aos números uma vez.** "Cliente ativo" tem cinco definições em cinco painéis, e a reunião vira uma discussão sobre qual está certo.
- **Leve só o necessário.** Tire ou esconda os dados pessoais no caminho.
- **Mostre a idade do dado**: "atualizado hoje, às 3h".

E existe o caminho de volta: a nota calculada no warehouse volta para a aplicação. Trate como uma cópia, e não como a fonte.

## Trade-offs

- **O mesmo banco**: dados atuais, sem cópia, e um atrapalha o outro.
- **Cópia de leitura**: simples, e o formato continua ruim para análise.
- **Data warehouse**: feito para isso, algumas horas atrasado e mais um sistema.

## Perguntas de Entrevista

- Por que uma transação aberta faz outras tabelas crescerem?
- Por que a mediana não mostra o problema?
- O que a operação apaga que a análise precisa?
- Quando o DuckDB com arquivos resolve antes de um data warehouse?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 1, "Trade-Offs in Data Systems Architecture", seção "Operational Versus Analytical Systems"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Google Cloud — visão geral de armazenamento do BigQuery (armazenamento colunar e o formato Capacitor)](https://cloud.google.com/bigquery/docs/storage_overview)
- [Documentação do Snowflake — Key Concepts & Architecture](https://docs.snowflake.com/en/user-guide/intro-key-concepts)
- [Uber Engineering — Uber's Big Data Platform: 100+ Petabytes with Minute Latency](https://www.uber.com/blog/uber-big-data-platform/)
