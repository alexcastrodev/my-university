---
version: 1.1
updatedAt: 2026-12-24
title: Estratégias de Load Balancing
description: "Com um servidor lento entre dez, o round-robin fez o pedido médio levar 28 s, e o least connections 56 ms. Como os algoritmos se comparam, a diferença entre L4 e L7, e como verificar a saúde de um servidor."
difficulty: Intermediate
readingTime: 7
tags:
  - Load Balancing
  - Escalabilidade
  - Redes
  - Fundamentos
prerequisites:
  - Noções básicas de requisição/resposta HTTP
  - Noções básicas de rede cliente-servidor
related:
  - Consistent Hashing
  - Caching Strategies and CDNs
  - CAP Theorem
---

## Visão Geral

Dez servidores recebem o mesmo tráfego, e um deles tem metade da velocidade. Com round-robin, o pedido médio levou **28 segundos**. Com least connections, **56 milissegundos**. Os servidores eram os mesmos. Só mudou a forma de escolher.

Um load balancer divide pedidos entre servidores. O objetivo é dividir o **trabalho**, e não o número de pedidos. Esta lição compara as formas de escolher.

## Os Algoritmos

- **Round-robin**: um para cada servidor, em ordem.
- **Round-robin com pesos**: um servidor com peso 2 recebe o dobro.
- **Aleatório**: qualquer servidor.
- **Dois sorteados**: sorteia dois servidores e usa o que tem menos pedidos abertos.
- **Least connections**: usa o que tem menos pedidos abertos entre todos.

Simulei 300.000 pedidos, com 10 servidores a 80% da capacidade. De cada 10 pedidos, 9 levam 10 ms e 1 leva 200 ms.

| Algoritmo | Média | 99% levaram até |
|---|---|---|
| Aleatório | 309 ms | 1.568 ms |
| Round-robin | 258 ms | 1.365 ms |
| Dois sorteados | 110 ms | 539 ms |
| Least connections | 54 ms | 381 ms |

E com um dos servidores na metade da velocidade:

| Algoritmo | Média | 99% levaram até |
|---|---|---|
| Aleatório | 28.596 ms | 509.577 ms |
| Round-robin | 28.351 ms | 519.298 ms |
| Dois sorteados | 121 ms | 651 ms |
| Least connections | 56 ms | 401 ms |

O round-robin continua mandando um décimo do tráfego para um servidor que não dá conta, e a fila dele cresce sem parar. Pesos só resolvem isso se você souber antes qual servidor é lento.

**Dois sorteados** é quase tão bom e não precisa comparar todos os servidores. Isso ajuda quando eles são muitos, ou quando há vários balanceadores que não conversam entre si.

No nginx, o padrão é round-robin. Mude com uma linha:

```nginx
upstream orders {
    least_conn;
    server 10.0.0.1:8080 weight=2 max_fails=3 fail_timeout=10s;
    server 10.0.0.2:8080 max_fails=3 fail_timeout=10s;
}
```

Para dois sorteados, use `random two least_conn;`.

## Uma Armadilha do Least Connections

Um servidor com defeito responde erro muito rápido. Então ele sempre tem poucos pedidos abertos, e recebe cada vez mais tráfego. Por isso o balanceador também precisa olhar os erros, e não só as conexões.

## L4 e L7

| | L4 (transporte) | L7 (aplicação) |
|---|---|---|
| Enxerga | endereço e porta | caminho, cabeçalhos, cookies |
| Pode mandar `/api` para um grupo e `/images` para outro | não | sim |
| Custo | menor | maior: abre o TLS e lê o pedido |
| Divide | conexões | pedidos |

A última linha causa uma surpresa com HTTP/2 e gRPC. Eles mantêm uma conexão aberta para muitos pedidos. Um balanceador L4 escolhe o servidor uma vez, e todos os pedidos vão para o mesmo. Para gRPC, use L7.

## Health Checks

```mermaid
flowchart LR
    C["Cliente"] --> LB["Balanceador"]
    LB --> A["Servidor A"]
    LB --> B["Servidor B"]
    LB -.->|"removido: não respondeu"| D["Servidor C"]
```

O balanceador pergunta a cada servidor se ele está bem, e remove o que não responde.

- **Raso demais**: `/health` sempre responde `200`, mesmo sem conexão com o banco.
- **Fundo demais**: `/health` consulta o banco. Se o banco fica lento, **todos** os servidores saem juntos, e o site cai por completo.
- **Rápido demais**: uma falha remove o servidor. Exija umas 3 seguidas.

Um bom caminho é verificar só o que é daquele servidor, como "terminei de iniciar" e "não estou desligando".

O nginx gratuito não pergunta: ele percebe quando pedidos reais falham (`max_fails` e `fail_timeout`).

## Sticky Sessions

Elas sempre mandam o mesmo usuário para o mesmo servidor, em geral com um cookie. São necessárias quando o servidor guarda algo na memória. O custo: a carga deixa de ser igual, e quando aquele servidor cai, esses usuários perdem o que estava lá. Quando der, guarde a sessão no Redis ou no banco.

## Trade-offs

- **Round-robin** basta quando servidores e pedidos são parecidos.
- **Least connections** é a melhor escolha geral, e precisa saber os pedidos abertos.
- **L7** dá mais controle e gasta mais CPU.
- **O balanceador também é um ponto de falha**: tenha pelo menos dois.

## Perguntas de Entrevista

- Por que um servidor lento estraga a média com round-robin?
- Por que um servidor com erros pode atrair tráfego com least connections?
- Por que gRPC atrás de um balanceador L4 sobrecarrega um servidor?
- Qual é o perigo de um health check que consulta o banco?

## Referências

- [NGINX Documentation — Load Balancing](https://docs.nginx.com/nginx/admin-guide/load-balancer/http-load-balancer/)
- [AWS — Elastic Load Balancing: Application, Network, and Gateway Load Balancers](https://aws.amazon.com/elasticloadbalancing/)
- [Google Cloud Architecture Center — Load Balancing Overview](https://cloud.google.com/load-balancing/docs/load-balancing-overview)
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly, 2nd Edition) — Capítulo 6, "Partitioning" (aborda roteamento de requisições e hot spots)
