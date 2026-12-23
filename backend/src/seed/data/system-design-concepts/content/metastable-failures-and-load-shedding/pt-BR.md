---
version: 1.0
updatedAt: 2026-12-23
title: "Falhas metaestáveis e descarte de carga"
description: "Por que um serviço continua fora do ar depois que a causa passou, visto em uma simulação: as novas tentativas o mantêm ocupado com requisições que ninguém mais espera. O que evita isso (fila curta, prazos, orçamento de tentativas), e o que de fato funciona para sair."
difficulty: Advanced
readingTime: 9
tags:
  - Resiliência
  - Sistemas Distribuídos
  - Confiabilidade
  - Desempenho
prerequisites:
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Rate Limiting"
    slug: rate-limiting
  - label: "Queueing Theory for Backend Developers"
    slug: queueing-theory-for-backend-developers
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
---

## Visão Geral

Um serviço fica lento por 10 segundos. A causa some. O serviço **continua fora do ar**, por horas, até alguém intervir. Bronson e colegas deram um nome a isso em 2021: **falha metaestável**. O gatilho a inicia, mas o que a mantém viva é um ciclo dentro do próprio sistema, quase sempre as novas tentativas.

Não é raro. Huang e colegas estudaram 22 dessas falhas em 11 organizações, e as encontraram em pelo menos 4 de 15 grandes quedas da AWS em uma década. A defesa é aceitar menos trabalho do que chega, de propósito: o **descarte de carga** (load shedding).

## Vendo Acontecer

Uma simulação com números comuns. O serviço atende 100 requisições por segundo (10 workers, 100 ms cada). Recebe 80 por segundo. Cada cliente espera 1 segundo e tenta até mais 3 vezes. Entre o segundo 30 e o segundo 40, cada requisição demora 4 vezes mais.

| Período | Respostas úteis por segundo |
|---|---|
| antes | 79 |
| durante a lentidão | 4 |
| 40 a 60 s, a causa já passou | **0** |
| 120 a 180 s | **0** |

O serviço não está parado. Trabalha a 100%, em requisições cujo cliente já desistiu. Cada requisição abandonada volta até 3 vezes, então chegam 321 por segundo em vez de 80. O trabalho jogado fora gera mais trabalho.

## Os Dois Estados

```mermaid
stateDiagram-v2
    Estavel --> Sobrecarregado: gatilho (lentidão, deploy, pico)
    Sobrecarregado --> Sobrecarregado: novas tentativas mantêm a fila cheia
    Sobrecarregado --> Estavel: só com intervenção
```

A 80 requisições por segundo, o sistema está **vulnerável**: funciona, mas basta um empurrão para mudar de estado. Com o mesmo gatilho e outras cargas:

| Carga normal | Depois do gatilho |
|---|---|
| 24 por segundo | volta sozinho |
| 30 por segundo | não volta |
| 80 por segundo | não volta |

O limite não é a capacidade de 100. É a capacidade dividida pela amplificação: com 3 novas tentativas, cada requisição pode virar 4, então 100 / 4 = 25. Acima disso, o sistema depende de nada dar errado.

## O Que Evita

A mesma lentidão a 80 requisições por segundo, mudando uma coisa por vez:

| Defesa | 40 a 60 s | 60 a 120 s |
|---|---|---|
| nenhuma | 0 | 0 |
| nenhuma nova tentativa | 0 | 78 |
| orçamento de 10% para novas tentativas | 0 | 40 |
| **fila limitada a 50** | **82** | 81 |
| **descartar o que já venceu** | **91** | 81 |

Tirar as novas tentativas quebra o ciclo, mas a fila antiga ainda precisa ser esvaziada. Limitar a fila, ou descartar as requisições vencidas, resolve na hora.

### O tamanho da fila

Com o limite em 100 em vez de 50, o sistema **não** volta. O motivo é aritmética: 100 requisições esperando, a 100 por segundo, são 1 segundo de fila, exatamente o timeout do cliente. Tudo que sai da fila já está morto.

> fila máxima < capacidade × (timeout do cliente − tempo de serviço)

Uma fila sem limite é o padrão em muitas bibliotecas, e é a pior escolha aqui.

### Descartar o que já venceu

Envie o prazo junto com a requisição, e confira **antes** de começar o trabalho:

```java
if (Instant.now().isAfter(request.deadline())) {
    return;                    // ninguém mais está esperando
}
```

O gRPC propaga o prazo sozinho. Em HTTP, use um cabeçalho seu.

### Recusar cedo e barato

```java
if (!slots.tryAcquire()) {
    return ResponseEntity.status(503).header("Retry-After", "2").build();
}
```

A recusa precisa custar muito menos que o trabalho, e acontecer antes de ler o corpo, abrir uma transação ou chamar outro serviço.

## Quais Requisições Recusar

Recusar ao acaso é uma má ideia quando uma ação do usuário faz várias chamadas. Se cada uma de 4 chamadas tem 50% de chance de passar, a ação completa só dá certo em 6% dos casos, e o resto do trabalho é desperdiçado.

O sistema do WeChat, o DAGOR, resolve isso dando a cada requisição uma prioridade **na entrada**, por tipo de ação e por usuário, que acompanha todas as chamadas internas. Um serviço sobrecarregado recusa abaixo de um nível e avisa quem o chama, para que parem de enviar.

Uma versão simples basta para a maioria: três níveis.

1. Crítico: pagar, entrar na conta.
2. Normal: navegar.
3. Pode esperar: recomendações, relatórios, pré-carregamento.

## Como Sair Dela

Quando já aconteceu, as medidas intuitivas não funcionam. Ainda na simulação:

| Intervenção no segundo 60 | Resultado |
|---|---|
| reiniciar, esvaziando a fila | cai de novo |
| recusar 100% das novas por 60 s, mantendo a fila | não volta |
| esvaziar a fila e recusar 50% por 10 s | não volta |
| esvaziar a fila e recusar 80% por 10 s | **volta** |

Esvaziar não basta, porque os clientes já têm novas tentativas agendadas. É preciso esvaziar **e** reduzir a carga abaixo do limite de recuperação (aqui, 25 por segundo) até as tentativas acabarem, e só então abrir aos poucos. Tenha essa chave pronta: durante um incidente não é hora de escrevê-la.

## Outros Ciclos do Mesmo Tipo

- **Cache frio**: o cache cai, o banco recebe tudo, fica lento, e as respostas não chegam a tempo de encher o cache.
- **Verificação de saúde**: a réplica sobrecarregada não responde à verificação a tempo, é morta, e as outras recebem a carga dela.
- **Failover automático**: mover o tráfego de uma região para outra que já estava perto do limite.

A pergunta a fazer a cada desenho é: **quando isto fica lento, ele faz mais trabalho ou menos?**

## Trade-offs

- **A recusa é visível.** Alguns usuários veem um erro para que os outros sejam atendidos. Sem ela, ninguém é.
- **Folga custa dinheiro.** Operar abaixo do limite de recuperação desperdiça máquinas. As defesas são mais baratas que capacidade ociosa.
- **Uma fila curta recusa picos normais.** Meça os picos antes de escolher o tamanho.
- **A simulação é um modelo.** Ela mostra o mecanismo, não os seus números. Repita em um teste de carga que passe da capacidade **e volte**: a maioria dos testes para antes da volta.

## Perguntas de Entrevista

- Um serviço ficou sobrecarregado por um minuto por causa de um deploy. O deploy foi desfeito e ele continua fora do ar. O que você olha primeiro?
- Por que uma fila maior pode reduzir o número de requisições atendidas com sucesso?
- Um serviço atende 1.000 requisições por segundo, e os clientes tentam mais 2 vezes. Até que carga ele volta sozinho?
- Por que é melhor atribuir a prioridade na entrada do que em cada serviço?

## Referências

- [Bronson, Aghayev, Charapko e Zhu, "Metastable Failures in Distributed Systems", HotOS 2021](https://doi.org/10.1145/3458336.3465286)
- [Huang et al., "Metastable Failures in the Wild", OSDI 2022](https://www.usenix.org/conference/osdi22/presentation/huang-lexiang)
- [Zhou et al., "Overload Control for Scaling WeChat Microservices", SoCC 2018](https://doi.org/10.1145/3267809.3267823)
- [Amazon Builders' Library: Using load shedding to avoid overload](https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/)
- [Google SRE Book: Handling Overload](https://sre.google/sre-book/handling-overload/)
