---
version: 1.1
updatedAt: 2026-12-24
title: "Cloud vs. Self-Hosting, e Quando Distribuir de Fato"
description: "Uma loja que precisa de 20 servidores por duas horas ao dia usa só 31% do que compraria para o pico. Quando alugar sai mais barato, quando comprar sai, e os custos que não aparecem na tabela de preços."
difficulty: Beginner
readingTime: 5
tags:
  - Arquitetura em Nuvem
  - Sistemas Distribuídos
  - Fundamentos
  - Trade-offs
prerequisites:
  - Arquitetura cliente-servidor básica
related:
  - label: Stateless Services and Decoupling Compute from Data
    slug: stateless-services-and-decoupling
  - label: Horizontal vs. Vertical Scaling
    slug: horizontal-vs-vertical-scaling
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Visão Geral

Uma loja precisa de 2 servidores de madrugada, 8 durante o dia e 20 entre 19h e 21h. Quanto ela usa se comprar para o pico?

| | Servidores |
|---|---|
| Comprados, para o pico | 20 |
| Usados, em média | 6,3 |
| Uso do que foi comprado | **31%** |

Se a nuvem cobra por hora, ela pode custar até **3,2 vezes** mais por servidor e ainda empatar. Com uma carga constante, essa vantagem some: o uso ficaria perto de 100%, e cada hora alugada custa mais que cada hora comprada.

Isso é uma conta, não uma cotação de preços. Faça a mesma com a sua carga, antes de qualquer discussão de opinião.

## Não É Sim ou Não

```mermaid
flowchart LR
    A["Seus servidores"] --> B["Servidores alugados"] --> C["Banco e fila gerenciados"] --> D["Produto pronto"]
    A -.- X["mais controle, mais trabalho"]
    D -.- Y["menos controle, menos trabalho"]
```

Cada parte do sistema pode estar em um ponto diferente. É comum alugar o banco, rodar a própria aplicação e comprar um produto pronto para e-mail.

A pergunta para cada parte: **é isso que faz os clientes nos escolherem?** Se não, prefira que outra pessoa cuide.

## O Que a Tabela de Preços Não Mostra

| Na nuvem | Por conta própria |
|---|---|
| Dados que saem, cobrados por GB | Uma máquina que quebra no domingo |
| Cada ambiente de teste, ligado o tempo todo | Atualizações, backups e segurança |
| Logs e métricas, por volume | Comprar semanas antes de precisar |
| O salto de preço ao passar de um limite | Alguém para ser chamado à noite |

O tráfego de saída é o que mais surpreende. Um site de vídeos ou arquivos pode pagar mais por ele que pelos servidores.

E o salário pesa mais que a máquina em empresas pequenas. Se o banco gerenciado custa 200 a mais por mês e economiza um dia de trabalho, ele já é mais barato.

## Onde Cada Um Ganha

**Nuvem:**
- Carga que varia muito, ou que ninguém conhece ainda.
- Equipe pequena, sem ninguém para operar.
- Coisas prontas que são difíceis de construir: armazenamento que não perde arquivos, várias regiões.

**Próprio, ou um servidor alugado fixo:**
- Carga grande e constante.
- Muitos dados saindo.
- Regras sobre onde os dados podem ficar.
- Equipamento especial, usado o dia inteiro.

Entre os dois há uma opção boa e esquecida: um **servidor simples de preço fixo**, com Docker. Ele aguenta mais usuários do que a maioria dos projetos vai ter.

## Uma Máquina Vai Longe

Um estudo de 2015, "Scalability! But at what COST?", comparou sistemas de grafos espalhados por muitos processadores com **uma única thread** de um bom programa em um notebook. Em vários casos, a thread ganhou. Antes de alugar dez máquinas, veja o que uma consegue.

## Ficar Preso

Sair de uma nuvem é caro, e evitar tudo o que é exclusivo dela também é: você paga para usar só o mais simples. Um caminho do meio:

- Prefira o que existe em muitos lugares: PostgreSQL, Redis, contêineres, armazenamento compatível com S3.
- Use o que é exclusivo quando o ganho for grande, e anote o que seria preciso para sair.
- Mantenha uma **cópia dos dados** fora, que você saiba restaurar. Sem os dados, não há como sair.

## Não Esqueça o Limite

Um erro em um laço, ou um ataque, vira uma fatura. No primeiro dia: um alerta de gasto, e um máximo em tudo o que cresce sozinho. Muitos alertas chegam horas depois, então o máximo importa mais.

## Trade-offs

- **Nuvem**: começa em minutos e cresce sem comprar, com preço por hora maior e menos controle.
- **Por conta própria**: barato com carga constante, e exige pessoas.
- **Uma mistura** é normal: a base que nunca muda em servidores fixos, e o pico na nuvem.

## Perguntas de Entrevista

- Como a variação da carga muda a escolha mais barata?
- Que custos costumam faltar na comparação?
- O que você faria no primeiro dia para evitar uma fatura surpresa?
- Quando vale a pena usar algo exclusivo de uma nuvem?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 1, "Trade-Offs in Data Systems Architecture", sections "Cloud Versus Self-Hosting" and "Distributed Versus Single-Node Systems"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- Frank McSherry, Michael Isard, and Derek G. Murray — ["Scalability! But at what COST?"](https://www.usenix.org/system/files/conference/hotos15/hotos15-paper-mcsherry.pdf) (HotOS XV, 2015), o caso medido de que um programa single-threaded pode vencer um cluster grande
- David Heinemeier Hansson — ["Why we're leaving the cloud"](https://world.hey.com/dhh/why-we-re-leaving-the-cloud-654b47e0) (37signals), uma contabilidade concreta de quando carga estável torna auto-hospedar mais barato
- Martin Fowler — ["Microservice Trade-Offs"](https://martinfowler.com/articles/microservice-trade-offs.html), sobre o que a implantabilidade independente realmente custa
