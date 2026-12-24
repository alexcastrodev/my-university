---
version: 1.1
updatedAt: 2026-12-24
title: "Autenticação e Autorização em Escala"
description: "Um token feito para o serviço de fotos entrou no serviço de pedidos, porque faltava uma opção. Conferir um token assinado levou 123 microssegundos, e buscar a sessão no banco, 106. Como escolher, e o que conferir."
difficulty: Advanced
readingTime: 5
tags:
  - Segurança
  - Sistemas Distribuídos
  - Microsserviços
  - Design de API
  - Autenticação
prerequisites:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Rate Limiting"
    slug: rate-limiting
related:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Service Mesh and the Sidecar Pattern"
    slug: service-mesh-and-sidecar-pattern
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
---

## Visão Geral

Entreguei tokens diferentes ao serviço de pedidos:

| Token | Conferindo só a assinatura | Conferindo tudo |
|---|---|---|
| Certo | aceito | aceito |
| Feito para o **serviço de fotos** | **aceito** | recusado |
| Com o conteúdo trocado | recusado | recusado |
| Sem assinatura (`alg: none`) | recusado | recusado |

O segundo tem uma assinatura verdadeira. Foi feito pelo mesmo servidor de login, para o mesmo usuário, com outra finalidade. Quem confere só a assinatura deixa entrar, e aí o serviço de fotos, se for atacado, pode usar os tokens que recebe para ler pedidos.

Duas perguntas diferentes:

- **Autenticação**: quem é você?
- **Autorização**: você pode fazer isto, com isto?

## Sessão ou Token

Medi os dois, na mesma máquina, com o Node.js 24:

| | Tempo | Tamanho | Sair passa a valer |
|---|---|---|---|
| Sessão no PostgreSQL | 106 µs | 43 caracteres | na hora |
| Sessão no Redis | 66 µs | 43 caracteres | na hora |
| Token assinado (ES256) | 123 µs | 266 caracteres | **quando vence** |

"JWT é mais rápido porque não vai ao banco" não aconteceu aqui. Com o banco em outra máquina, some a rede às sessões, em geral menos de 1 ms. A vantagem verdadeira é outra: um serviço consegue conferir **sem depender** do banco do login.

- **Uma aplicação com um site**: use uma sessão em um cookie `HttpOnly`, `Secure`, `SameSite`.
- **Muitos serviços, ou várias empresas**: um token assinado que dura minutos, e um segundo para renovar, que pode ser cancelado.

## Conferir um Token

```javascript
import { createRemoteJWKSet, jwtVerify } from 'jose';

const keys = createRemoteJWKSet(new URL('https://id.example.com/jwks.json'));

export async function authenticate(token) {
  const { payload } = await jwtVerify(token, keys, {
    issuer: 'https://id.example.com',
    audience: 'orders-api',
    algorithms: ['ES256'],
  });
  return payload.sub;
}
```

- **`audience`**: é para mim? É o da tabela.
- **`issuer`**: quem fez?
- **`algorithms`**: aceite só o que você usa. Nunca deixe o token escolher.

As chaves públicas são buscadas e guardadas pela biblioteca, que procura novas quando elas mudam.

## Entrar com Outra Empresa

O *OAuth 2.0* dá **permissão**: "este app pode ler minha agenda". O *OpenID Connect* acrescenta **identidade**: "esta é a Ana". Para "entrar com...", é o segundo.

```mermaid
sequenceDiagram
    participant A as Aplicação
    participant U as Navegador
    participant L as Login
    A->>U: vá ao login, com o hash de um segredo
    U->>L: senha ou passkey
    L->>U: volte com um código
    U->>A: código
    A->>L: código + segredo
    L-->>A: tokens
```

O segredo criado no começo é o **PKCE**: quem rouba o código não o tem. Use sempre. Não use os fluxos antigos, que mandavam o token no endereço ou pediam a senha na aplicação.

## Você Pode Ver Este Documento?

O erro de segurança mais comum em APIs é simples: `/doc/7` mostra o documento 7 a qualquer um que esteja logado. Peça a permissão **junto com o dado**:

```sql
SELECT d.id, d.title
FROM doc d
JOIN member m ON m.org = d.org AND m.uid = $2
WHERE d.id = $1;
```

Quem não está na organização recebe zero linhas, e você responde 404. Levou 113 µs, com 1 milhão de documentos. Não há um momento entre conferir e ler, nem como esquecer.

Não ponha permissões detalhadas no token: elas mudam, e ele guarda as antigas até vencer.

Se as regras crescerem ("editores da pasta de cima, exceto..."), há sistemas prontos inspirados no Zanzibar, do Google, como OpenFGA e SpiceDB. São mais um sistema para operar. Comece com uma tabela.

## Entre Serviços

"Veio da rede interna, então pode" falha com a primeira máquina invadida. Cada serviço prova quem é, com um certificado ou um token próprio, e cada um confere o usuário de novo.

## Trade-offs

- **Sessão**: simples e cancelada na hora, e todos dependem de onde ela fica.
- **Token**: conferido por qualquer um, e vale até vencer.
- **Um serviço de login pronto** (Keycloak ou um pago): evita erros que saem caros, e é mais uma dependência. Não escreva seu próprio armazenamento de senhas sem um bom motivo.

## Perguntas de Entrevista

- Como um token com assinatura verdadeira entrou no serviço errado?
- O que o JWT ganha, se não é velocidade?
- Por que pedir a permissão na mesma consulta do dado?
- O que o PKCE impede?

## Referências

- [RFC 6749 — The OAuth 2.0 Authorization Framework](https://datatracker.ietf.org/doc/html/rfc6749) — IETF, outubro de 2012
- [RFC 9700 — Best Current Practice for OAuth 2.0 Security](https://datatracker.ietf.org/doc/html/rfc9700) — IETF, janeiro de 2025
- [OpenID Connect Core 1.0 incorporating errata set 2](https://openid.net/specs/openid-connect-core-1_0.html) — OpenID Foundation
- [NIST SP 800-207 — Zero Trust Architecture](https://csrc.nist.gov/pubs/sp/800/207/final) — Rose, Borchert, Mitchell, Connelly; NIST, agosto de 2020
- *[Zero Trust Networks: Building Secure Systems in Untrusted Networks](https://www.oreilly.com/library/view/zero-trust-networks/9781491962183/)* — Evan Gilman e Doug Barth, O'Reilly Media, 2017
- [Critical vulnerabilities in JSON Web Token libraries](https://auth0.com/blog/critical-vulnerabilities-in-json-web-token-libraries/) — Tim McLean, Auth0 blog
