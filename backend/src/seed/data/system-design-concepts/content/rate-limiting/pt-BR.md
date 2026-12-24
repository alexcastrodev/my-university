---
version: 1.1
updatedAt: 2026-12-24
title: Rate Limiting (Limitação de Taxa)
description: "Como limitar os pedidos de cada cliente. Um limite de 100 por janela deixou passar 200 em 153 ms, e uma versão comum do log deslizante deixou passar 1.000. O token bucket, testado no Redis, e onde colocá-lo."
difficulty: Intermediate
readingTime: 7
tags:
  - Escalabilidade
  - Caching
  - Design de API
  - Tolerância a Falhas
prerequisites:
  - Noções básicas de requisição/resposta HTTP
  - Caching Strategies and CDNs
related:
  - The API Gateway
  - Caching Strategies and CDNs
  - Load Balancing Strategies
---

## Visão Geral

Um limitador com a regra "100 pedidos por janela" aceitou 200 pedidos em 153 ms. Outro, que parecia mais preciso, aceitou 1.000. Os dois são comuns em exemplos na internet. Esta lição mostra por que falham e traz uma versão que aguentou.

Limitar a taxa é recusar pedidos acima de um limite, com o status `429 Too Many Requests`. Isso protege o sistema de um cliente com defeito, de um pico e de abuso.

Fiz os testes com o Redis 8, com até 50 conexões ao mesmo tempo.

## A Janela Fixa

Conte os pedidos de cada cliente em cada minuto. Quando o minuto muda, a conta volta a zero.

O problema é a virada da janela. O cliente manda 100 pedidos no fim de uma e 100 no começo da outra. As duas janelas respeitaram o limite, e seu servidor recebeu o dobro.

| Limite de 100 | Pedidos aceitos |
|---|---|
| 150 no fim de uma janela e 150 no começo da outra | 200, em 153 ms |

Ainda é uma boa escolha quando o limite é folgado. Ela só precisa de um contador pequeno por cliente.

## O Log Deslizante

Guarde a hora de cada pedido, apague os antigos e conte o resto. Não existe virada de janela. Mas três detalhes estragam tudo:

| Erro | O que aconteceu |
|---|---|
| Usar a hora como identificador: dois pedidos no mesmo milissegundo viram um | 1.000 pedidos juntos, limite de 100: **1.000 aceitos** |
| Contar também os pedidos recusados | um cliente que insistia 20 vezes por segundo, com limite de 10, só passou 10 vezes em 3 s |
| Ler o contador e gravar em dois comandos | 1.000 pedidos juntos, limite de 100: **1.000 aceitos** |

O terceiro vale para qualquer algoritmo: ler, decidir e gravar precisa ser uma operação só. O log também gasta mais memória: 39 KB para um cliente com 1.000 pedidos, contra 83 bytes do balde abaixo.

## O Token Bucket

Cada cliente tem um balde com fichas. Cada pedido gasta uma. O balde enche de novo em velocidade constante, até um máximo. Assim, uma rajada curta passa, e uma taxa alta por muito tempo não.

Este script roda dentro do Redis, em uma operação só:

```lua
local time = redis.call('TIME')
local now = time[1] * 1000 + time[2] / 1000
local capacity = tonumber(ARGV[1])
local perSecond = tonumber(ARGV[2])

local saved = redis.call('HMGET', KEYS[1], 'tokens', 'at')
local tokens = tonumber(saved[1]) or capacity
local at = tonumber(saved[2]) or now

tokens = math.min(capacity, tokens + (now - at) / 1000 * perSecond)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end

redis.call('HSET', KEYS[1], 'tokens', tokens, 'at', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(capacity / perSecond * 1000))
return { allowed, math.ceil((1 - tokens) / perSecond * 1000) }
```

Ele recebe o tamanho do balde e quantas fichas voltam por segundo. Responde se o pedido pode passar e, se não, quantos milissegundos esperar. Com balde de 20 e 10 por segundo:

| Teste | Aceitos |
|---|---|
| 1.000 pedidos juntos | 20 |
| Insistindo por 3 s depois disso | 30 |

Exatamente a regra. Cada verificação levou cerca de 47 microssegundos na minha rede, que era local.

## Onde Colocar

```mermaid
flowchart LR
    C["Cliente"] --> G["Gateway"]
    G -->|"dentro do limite"| S["Serviço"]
    G -.->|"acima: 429"| C
    G <--> R[("Redis: um balde por cliente")]
```

Coloque antes do trabalho caro. Recusar depois de consultar o banco não protege nada. E guarde a conta em um lugar compartilhado: com 10 servidores e um contador na memória de cada um, o limite real é 10 vezes maior.

Na recusa, mande o cabeçalho `Retry-After` com a espera em segundos. Sem ele, o cliente tenta de novo na hora.

## Quem É o Cliente

- **Usuário ou chave de API**: o melhor, quando existe login.
- **Endereço IP**: para o que é aberto. Uma empresa ou uma rede de celular pode ter milhares de pessoas atrás de um endereço, então use um limite maior.
- **Login**: limite por IP e também por conta. Só por IP, um atacante com muitos endereços testa senhas da mesma conta sem barreira.

Se você lê o IP do cabeçalho `X-Forwarded-For`, aceite só o que vem do seu próprio proxy. O cliente pode escrever qualquer coisa ali.

## Trade-offs

- **Janela fixa**: a mais barata, e deixa passar o dobro na virada.
- **Log**: exato, mas gasta memória para cada pedido.
- **Token bucket**: pequeno, e aceita rajadas. Você precisa escolher dois números em vez de um.
- **Se o Redis cair**, decida antes: deixar tudo passar mantém o site no ar, recusar tudo protege o sistema. Para o login, recusar é mais seguro.

## Perguntas de Entrevista

- Por que um limite de 100 por janela aceitou 200 pedidos em 153 ms?
- O que acontece se o limitador lê o contador e grava em dois comandos?
- Quais são os dois números do token bucket, e o que cada um controla?
- Por que um limite só por IP não basta na página de login?

## Referências

- [Cloudflare Learning Center — What is Rate Limiting?](https://www.cloudflare.com/learning/bots/what-is-rate-limiting/)
- [Stripe Engineering — Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters)
- [Redis Documentation — Rate limiting patterns](https://redis.io/glossary/rate-limiting/)
- [AWS — Throttling a tiered, multi-tenant REST API](https://aws.amazon.com/blogs/architecture/throttling-a-tiered-multi-tenant-rest-api-at-scale-using-api-gateway-part-1/)
