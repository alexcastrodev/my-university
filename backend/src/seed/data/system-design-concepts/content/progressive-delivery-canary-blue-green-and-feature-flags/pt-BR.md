---
version: 1.1
updatedAt: 2026-12-24
title: "Entrega Progressiva: Canary, Blue-Green e Feature Flags"
description: "Com 100 pedidos, um canário percebeu um erro que dobrou em só 1% dos casos. Com 5.000, em 97%. Como liberar para poucos primeiro, quantos pedidos são precisos, e por que o banco é a parte difícil."
difficulty: Intermediate
readingTime: 5
tags:
  - Deployment
  - Confiabilidade
  - SRE
  - Sistemas Distribuídos
  - Operabilidade
prerequisites:
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
related:
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Chaos Engineering"
    slug: chaos-engineering
---

## Visão Geral

Você libera a versão nova para 5% dos usuários e olha os erros. Ele percebe o problema? Depende de quantos pedidos passaram. Simulei 2.000 vezes:

| Pedidos em cada versão | Erro de 1% para 10% | Erro de 1% para **2%** | Alarme falso |
|---|---|---|---|
| 100 | percebeu 76% | percebeu **1%** | 0% |
| 1.000 | percebeu 100% | percebeu 30% | 1% |
| 5.000 | percebeu 100% | percebeu **97%** | 1% |

Um canário de cinco minutos em um site com poucas visitas aprova quase tudo. Ele acha desastres, e não pioras pequenas. Não é inútil, mas você precisa saber o que ele não vê.

## Três Técnicas

| | O que faz | Voltar |
|---|---|---|
| **Blue-green** | dois ambientes completos, troca todo mundo de uma vez | imediato |
| **Canário** | alguns servidores com a versão nova, e aumenta | rápido |
| **Feature flag** | o código está lá, desligado, e liga por usuário | imediato, sem deploy |

```mermaid
flowchart LR
    A["Deploy, flag desligada"] --> B["Canário: 1% dos servidores"]
    B --> C["100% dos servidores"]
    C --> D["Flag: equipe"]
    D --> E["10% dos usuários"]
    E --> F["100%"]
    F --> G["Remover a flag"]
```

A melhor ideia de todas é a separação: **fazer deploy** é pôr o código lá, e **liberar** é deixar as pessoas usarem. Podem ser em dias diferentes.

Sem nenhuma ferramenta, comece por isto: um deploy gradual, com uma verificação de que o servidor novo responde, e um jeito fácil de voltar.

## Sempre os Mesmos 10%

Se o sorteio é feito a cada página, um usuário vê o botão novo, depois o antigo, depois o novo. Em 5 páginas, isso aconteceu com **41%** dos usuários. Use o hash do identificador:

```javascript
import { createHash } from 'node:crypto';

export function isEnabled(flag, userId, percent) {
  const hash = createHash('sha256').update(`${flag}:${userId}`).digest();
  return hash.readUInt32BE(0) % 100 < percent;
}
```

O mesmo usuário dá sempre o mesmo número. Ao subir de 10% para 50%, ninguém que estava dentro sai: testei com 10 mil. O nome da flag entra no hash para que não sejam sempre as mesmas pessoas a testar tudo.

## O Banco É a Parte Difícil

Durante a troca, as duas versões rodam **juntas**, no mesmo banco. Renomeei uma coluna, e a versão antiga respondeu:

`ERROR: column "name" does not exist`

E voltar para a versão antiga não resolveria. Divida em passos, cada um compatível com o anterior:

1. **Adicione** a coluna nova.
2. Deploy: gravar nas duas, ler da antiga. Preencha as linhas velhas, em lotes.
3. Deploy: ler da nova.
4. Dias depois, **remova** a antiga.

É chato, e é o que permite voltar a qualquer momento. O mesmo vale para mensagens em filas e para a API.

## O Que Comparar

- **Nova contra antiga ao mesmo tempo**, e não contra ontem. O horário muda tudo.
- Erros, o tempo dos 1% mais lentos, e **um número do negócio**: pedidos concluídos. Um botão que sumiu não dá erro.
- Inicie a versão antiga de comparação no mesmo momento, porque um servidor recém-iniciado é mais lento.

Defina antes o que faz voltar, e deixe automático.

## Flags Envelhecem

Cada flag dobra os caminhos possíveis. Com 10, são 1.024 combinações, e ninguém testou. Quando chegar a 100%, **apague** a flag e o código antigo. Ponha uma data nela ao criar.

As exceções são as chaves de emergência, que desligam uma função cara durante uma crise. Essas ficam, e precisam ser testadas.

## Trade-offs

- **Blue-green**: simples de entender, com o dobro de máquinas durante a troca, e todos recebem o erro ao mesmo tempo.
- **Canário**: poucos são afetados, e precisa de tráfego e boas métricas.
- **Flags**: controle preciso, e código que precisa ser limpo.

## Perguntas de Entrevista

- Por que um canário com poucos pedidos aprova uma versão ruim?
- Por que usar um hash em vez de um sorteio?
- Como renomear uma coluna sem parar?
- Por que comparar com a versão antiga agora, e não com ontem?

## Referências

- [Continuous Delivery: Reliable Software Releases through Build, Test, and Deployment Automation](https://www.pearson.com/en-us/subject-catalog/p/continuous-delivery-reliable-software-releases-through-build-test-and-deployment-automation/P200000009113/9780321670229) — Jez Humble e David Farley, Addison-Wesley, 2010
- [Alec Warner e Štěpán Davidovič com Alex Hidalgo, Betsy Beyer, Kyle Smith, e Matt Duftler — Google SRE Workbook, Capítulo 16, "Canarying Releases"](https://sre.google/workbook/canarying-releases/)
- [Blue Green Deployment](https://martinfowler.com/bliki/BlueGreenDeployment.html) — Martin Fowler
- [Feature Toggles (aka Feature Flags)](https://martinfowler.com/articles/feature-toggles.html) — Pete Hodgson, martinfowler.com
