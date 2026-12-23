---
version: 1.0
updatedAt: 2026-12-23
title: "Testes com simulação determinística"
description: "Um defeito que só aparece se o servidor cair entre duas linhas. Um simulador de 40 linhas, com relógio falso e uma semente, testou 1.029 horas de operação em 1,2 segundo, achou o defeito, e o repete idêntico quantas vezes você quiser."
difficulty: Advanced
readingTime: 7
tags:
  - Sistemas Distribuídos
  - Testes
  - Correção
  - Tolerância a Falhas
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
related:
  - label: "Checking Designs with TLA+"
    slug: checking-designs-with-tla-plus
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Chaos Engineering"
    slug: chaos-engineering
  - label: "Byzantine Faults and System Models"
    slug: byzantine-faults-and-system-models
---

## Visão Geral

Defeitos de sistemas distribuídos dependem da ordem: a mensagem que chegou tarde, a queda no instante errado. Em um teste comum eles aparecem uma vez a cada mil execuções, e somem quando você tenta olhar.

A **simulação determinística** tira o acaso. O código roda em uma só thread, com relógio falso, rede falsa e disco falso, e toda a aleatoriedade vem de **uma semente**. A mesma semente dá exatamente a mesma história. O FoundationDB foi desenvolvido assim, e estima ter rodado o equivalente a um trilhão de horas de CPU. O TigerBeetle roda o seu simulador 24 horas por dia em 1.024 núcleos.

## O Código com o Defeito

Uma conta recebe créditos por mensagens que podem se repetir. Os ids já vistos evitam creditar duas vezes:

```java
void handle(int id, long amount) {
    if (disk.seen.contains(id)) return;
    disk.balance += amount;
    // e se o servidor cair aqui?
    disk.seen.add(id);
}
```

Os testes unitários passam, inclusive o que envia a mesma mensagem duas vezes.

## O Simulador

É uma fila de eventos ordenada pelo tempo. "Esperar 1 segundo" é adiantar o relógio:

```java
class Sim {
    final Random rnd;                       // a única fonte de aleatoriedade
    final PriorityQueue<Event> queue = new PriorityQueue<>();
    long now, seq;

    Sim(long seed) { rnd = new Random(seed); }

    void after(long ms, Runnable action) { queue.add(new Event(now + ms, seq++, action)); }

    void run() {
        while (!queue.isEmpty()) {
            var e = queue.poll();
            now = e.at();
            e.action().run();
        }
    }
}
```

O `seq` desempata: sem ele, dois eventos no mesmo instante poderiam trocar de ordem. Em cima disso, uma rede que atrasa de 1 a 50 ms e perde 5% das mensagens, um cliente que repete depois de 1 segundo, e um servidor que cai com probabilidade de 0,1% por mensagem e volta em 500 ms.

## A Regra e o Resultado

Cada semente é uma história diferente. No fim, uma regra precisa ser verdadeira: **5 transferências de 100 dão um saldo de 500.**

| Versão | Sementes | Falhas | Tempo simulado | Tempo real |
|---|---|---|---|---|
| com o defeito | 100.000 | **548** | 103 h | 0,14 s |
| com o defeito, sem quedas | 100.000 | 0 | 103 h | 0,08 s |
| corrigida | 1.000.000 | 0 | **1.029 h** | **1,2 s** |

A segunda linha importa: sem injetar quedas, o defeito **não existe**. O simulador só acha falhas dos tipos que você colocou nele.

## A Falha Vira uma História

Procurando o menor caso, a semente 1360 falha com uma só transferência. Rodando com o log ligado:

```
   808 ms  cliente envia 0
   836 ms  servidor recebe 0
   836 ms  SERVIDOR CAI, saldo no disco 100
  1336 ms  servidor volta
  1808 ms  prazo de 0, cliente envia 0
  1827 ms  servidor recebe 0
  1827 ms  saldo 200                        <- esperado 100
```

Rodei duas vezes, e os dois logs foram idênticos. Você pode colocar um breakpoint, acrescentar logs, corrigir, e rodar **a mesma** semente para conferir. Depois ela vira um teste de regressão.

A correção é gravar o saldo e o id **na mesma transação**, para não haver um instante entre os dois.

## O Que Isso Exige do Código

Tudo o que varia precisa vir de fora:

| Em vez de | Receba |
|---|---|
| `System.currentTimeMillis()`, `Thread.sleep` | um relógio |
| `new Random()`, `UUID.randomUUID()` | um gerador com a semente |
| socket, cliente HTTP | uma interface de rede |
| arquivo, banco | uma interface de armazenamento |
| threads | tarefas na fila do simulador |

E há fontes escondidas: a ordem de um `HashMap` com objetos que usam o `hashCode` padrão, ou parallel streams. Para conferir, rode cada semente duas vezes e compare os logs.

Por isso é mais fácil nascer assim do que adaptar. Em um sistema que já existe, comece por um pedaço: a máquina de estados do pagamento, o cliente com repetição.

## Quem Faz o Quê

| Técnica | Testa | Acha |
|---|---|---|
| **TLA+** | o desenho | todas as ordens, em um modelo pequeno |
| **Simulação** | o seu código de verdade | ordens raras, repetíveis |
| **Jepsen** | o sistema pronto, por fora | o que o banco não entrega do que promete |
| **Chaos engineering** | a produção | o que falta na operação |

O Jepsen liga um cluster de verdade, corta a rede, registra as operações e confere se a história é possível. Não precisa do código-fonte, e já achou erros em muitos bancos conhecidos. Em troca, uma falha pode não se repetir.

## Trade-offs

- **O simulador pode estar errado.** Se o seu disco falso nunca perde uma escrita, você não descobre que falta um `fsync`. Complemente com testes no ambiente real.
- **As dependências externas ficam de fora.** Você simula como acha que o PostgreSQL se comporta, não o PostgreSQL.
- **Sem uma boa regra, nada é achado.** "Não lançou exceção" é fraco. Procure somas que precisam bater, e coisas que nunca podem acontecer.
- **Um milhão de sementes sem falha não é prova.** É muita evidência para aqueles tipos de falha.
- **Para um CRUD com banco, é demais.** A transação já faz a parte difícil.

## Perguntas de Entrevista

- Por que uma simulação determinística usa uma só thread, se o sistema real usa muitas?
- Um teste falha uma vez a cada 500 execuções no CI. O que você mudaria para conseguir repeti-lo?
- O que a simulação acha que o TLA+ não acha, e o contrário?
- Que regra você conferiria no fim da simulação de um controle de estoque?

## Referências

- [Zhou et al., "FoundationDB: A Distributed Unbundled Transactional Key Value Store", SIGMOD 2021](https://doi.org/10.1145/3448016.3457559)
- [FoundationDB: Simulation and Testing](https://apple.github.io/foundationdb/testing.html)
- [TigerBeetle: Safety](https://docs.tigerbeetle.com/concepts/safety/)
- [Jepsen: Analyses](https://jepsen.io/analyses)
