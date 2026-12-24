---
version: 1.1
updatedAt: 2026-12-24
title: "O API Gateway"
description: "Um gateway é uma entrada só para muitos serviços. No teste, um cabeçalho enviado pelo cliente bastou para entrar como outro usuário quando o gateway não o limpava. Rotas, login, juntar respostas e o que não colocar ali."
difficulty: Intermediate
readingTime: 6
tags:
  - Microsserviços
  - Design de API
  - Autenticação
  - Redes
prerequisites:
  - APIs REST
  - Load Balancing Strategies
  - Noções básicas de rede cliente-servidor
related:
  - Load Balancing Strategies
  - Rate Limiting
  - Message Brokers: Queues vs. Log-Based Streaming
---

## Visão Geral

O cliente mandou o cabeçalho `X-User-Id: 1`, e o serviço acreditou que era o usuário 1. Havia um gateway na frente, mas ele repassou o cabeçalho sem mexer. Esta lição mostra o que um gateway faz e como evitar essa porta aberta.

Um API gateway é uma entrada única para vários serviços. Ele recebe o pedido, verifica quem está chamando, aplica limites e manda para o serviço certo.

```mermaid
flowchart LR
    C["Cliente"] --> G["Gateway"]
    G -->|"/orders"| O["Pedidos"]
    G -->|"/files"| F["Arquivos"]
    G -.->|"quem é?"| A["Login"]
```

Fiz os testes com nginx e Node.js 24.

## O Que Ele Faz

- **Rotas**: `/orders` vai para um serviço e `/files` para outro.
- **Verifica o login** uma vez, em vez de repetir em cada serviço.
- **Limita pedidos**, como em [Rate Limiting](rate-limiting).
- **Esconde os serviços**, que ficam em uma rede privada.

Ele é diferente de um load balancer, que divide pedidos entre cópias **iguais** de um serviço. Muitos produtos fazem os dois.

## A Identidade do Usuário

O gateway confirma o token e diz ao serviço quem é o usuário, em um cabeçalho. A regra é: **o gateway sempre escreve esse cabeçalho, e nunca repete o que veio de fora**.

```nginx
location /orders/ {
    auth_request /check;
    auth_request_set $user_id $upstream_http_x_user_id;
    proxy_set_header X-User-Id $user_id;
    proxy_pass http://orders:3000/;
}

location = /check {
    internal;
    proxy_pass http://auth:3001/;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
}
```

| Pedido | Gateway que só repassa | Gateway acima |
|---|---|---|
| Cabeçalho `X-User-Id: 1`, sem token | entra como usuário 1 | `401` |
| Cabeçalho `X-User-Id: 1`, com o token do usuário 7 | entra como usuário 1 | entra como usuário **7** |

Isso não basta se o serviço puder ser alcançado por outro caminho. Chamando o serviço direto, o cabeçalho falso funcionou. Então feche a rede, e deixe só o gateway chegar aos serviços. Para mais segurança, o serviço também pode verificar o token: conferir uma assinatura levou 44 microssegundos.

## Login Não É Permissão

O gateway sabe **quem** é o usuário. Só o serviço de pedidos sabe se **este** pedido é dele. Verifique isso no serviço. Se ficar só no gateway, o usuário 7 consegue abrir `/orders/1` de outra pessoa.

Há outro limite: um token assinado (JWT) vale até vencer, mesmo que o usuário saia ou seja bloqueado. Use uma duração curta, como 15 minutos, ou consulte uma lista de tokens bloqueados.

## Juntar Respostas

Uma tela precisa de três serviços. O gateway pode chamar os três e devolver uma resposta:

| Como | Tempo |
|---|---|
| Três chamadas de 100 ms, uma depois da outra | 312 ms |
| As três juntas | 103 ms |
| Três juntas, uma delas parada, com prazo de 300 ms | 310 ms, com duas respostas |

Sem prazo, um serviço parado segura a tela inteira. Decida o que mostrar quando falta uma parte.

Se essa junção começar a ter regras de negócio, tire do gateway. Um serviço feito para um tipo de tela se chama *Backend for Frontend*.

## Trade-offs

- **É um ponto único de falha.** Se ele cai, tudo cai. Rode pelo menos dois.
- **Um passo a mais** em cada pedido.
- **Pode virar um gargalo para a equipe**, se cada mudança em um serviço depender de mudar o gateway.
- **Com dois ou três serviços**, um nginx com rotas basta. Você não precisa de um produto grande.

## Perguntas de Entrevista

- Por que o gateway deve sobrescrever o cabeçalho com a identidade do usuário?
- Por que o serviço ainda precisa verificar se o pedido é do usuário?
- O que acontece com um JWT quando o usuário é bloqueado?
- O que você faz se um dos três serviços de uma tela não responde?

## Referências

- [NGINX Documentation — API Gateway](https://www.nginx.com/learn/api-gateway/)
- [microservices.io — Pattern: API Gateway](https://microservices.io/patterns/apigateway.html)
- [IETF RFC 7519 — JSON Web Token (JWT)](https://datatracker.ietf.org/doc/html/rfc7519)
- Sam Newman, *Building Microservices* (O'Reilly, 2nd Edition) — Capítulo sobre comunicação entre serviços e gateways
