---
version: 1.1
updatedAt: 2026-12-24
title: Estratégias de Caching e CDNs
description: "Uma chave popular venceu e 1.000 leituras juntas viraram 1.000 idas ao banco. Com uma trava, uma só. Os padrões de cache, como um valor antigo fica preso no cache, e o que uma CDN precisa saber."
difficulty: Intermediate
readingTime: 7
tags:
  - Caching
  - Performance
  - CDN
  - Escalabilidade
prerequisites:
  - Noções básicas de requisição/resposta HTTP
  - Noções básicas de leitura/escrita em banco de dados
related:
  - Consistent Hashing
  - Read/Write Splitting and CQRS-Lite
  - CAP Theorem
---

## Visão Geral

Uma chave popular venceu no cache, e 1.000 pessoas pediram por ela ao mesmo tempo. O banco recebeu **1.000** consultas iguais. Com uma mudança pequena, recebeu **uma**.

Um cache guarda uma cópia dos dados em um lugar mais rápido. Ele dá velocidade e cobra um preço: a cópia pode estar velha. Esta lição mostra os padrões e os dois problemas que mais aparecem: muitas idas ao banco e valores antigos que não saem.

Fiz os testes com o Redis 8.

## Os Padrões

```mermaid
flowchart LR
    R["Leitura"] --> C{"Está no cache?"}
    C -->|"sim"| V["Devolve"]
    C -->|"não"| D[("Banco")]
    D --> P["Guarda no cache com um prazo"]
    P --> V
```

| Padrão | Como funciona | Atenção |
|---|---|---|
| **Cache-aside** (o desenho) | a aplicação lê o cache e, se faltar, o banco | o mais comum, e a primeira leitura é lenta |
| **Write-through** | grava no banco e no cache juntos | cada escrita fica mais lenta |
| **Write-behind** | grava no cache, e no banco depois | se o cache cair antes, o dado se perde |

Comece com cache-aside. Use write-behind só para o que pode ser perdido, como um contador de visitas.

## Muitas Idas ao Banco

É o problema do começo, chamado de *cache stampede*. Mandei 1.000 leituras juntas para uma chave vencida, e cada consulta levava 100 ms:

| Como | Consultas no banco |
|---|---|
| Cache-aside simples | 1.000 |
| Com uma trava no Redis | 1 |
| Com uma consulta por processo, dividida por quem espera | 1 para cada processo |

```javascript
async function getUser(id) {
  const key = `user:${id}`;
  for (;;) {
    const cached = await redis.get(key);
    if (cached) return JSON.parse(cached);

    if (await redis.set(`${key}:lock`, '1', 'PX', 3000, 'NX')) {
      const user = await loadFromDatabase(id);
      const ttl = 3600 + Math.floor((Math.random() - 0.5) * 720);
      await redis.set(key, JSON.stringify(user), 'EX', ttl);
      await redis.del(`${key}:lock`);
      return user;
    }
    await sleep(20);
  }
}
```

Só o primeiro consegue a trava e consulta o banco. Os outros esperam 20 ms e olham de novo. Se o primeiro morrer, a trava some sozinha em 3 segundos.

Se a consulta levar mais de 3 segundos, uma segunda pessoa pode consultar também. Aqui isso é só uma consulta a mais, então não importa.

**O prazo também tem uma parte sorteada.** Calculei 10.000 chaves guardadas juntas por 1 hora: sem a parte sorteada, todas vencem no mesmo segundo. Com 10% a mais ou a menos, no máximo 26 por segundo.

## O Valor Antigo Que Não Sai

Quando o dado muda, apague a chave do cache. A ordem importa, mas nenhuma ordem é perfeita:

| Ordem | O que eu vi |
|---|---|
| Apaga do cache, depois grava no banco | alguém lê no meio e guarda o valor antigo de novo |
| Grava no banco, depois apaga do cache | uma leitura que já tinha começado guarda o valor antigo depois da exclusão |

Prefira a segunda: o intervalo é muito menor. E use **sempre** um prazo, porque é ele que corrige o resto. Sem prazo, um valor antigo pode ficar lá para sempre.

O write-through também não resolve isso. Duas escritas juntas podem chegar ao cache na ordem contrária.

## CDN

Uma CDN é um cache espalhado pelo mundo, perto dos usuários. O servidor diz o que ela pode guardar, no cabeçalho:

```
Cache-Control: public, max-age=60, s-maxage=3600, stale-while-revalidate=30
```

- `max-age`: quanto tempo o navegador guarda, em segundos.
- `s-maxage`: quanto tempo a CDN guarda.
- `stale-while-revalidate`: nesse tempo, ela pode entregar a cópia velha enquanto busca a nova.
- `private`: só o navegador daquele usuário pode guardar.
- `no-store`: ninguém guarda.

**O erro perigoso** é deixar uma página com dados pessoais como `public`. A CDN guarda a página de um usuário e entrega para outro. Para o que depende de login, use `private` ou `no-store`.

Para imagens, CSS e JavaScript, coloque um código do conteúdo no nome (`app.3f9a.js`) e um prazo de um ano. Quando o arquivo muda, o nome muda, e não há nada para apagar.

Esta parte da CDN segue a documentação: não medi.

## Trade-offs

- **Prazo maior**: menos consultas, e dados mais velhos. Decida para cada tipo de dado.
- **O cache não é o lugar da verdade.** O sistema precisa funcionar, mesmo devagar, com o cache vazio.
- **Um cache vazio depois de reiniciar** manda tudo para o banco de uma vez. Teste isso antes que aconteça.
- **Antes de colocar um cache**, olhe a consulta. Às vezes falta um índice.

## Perguntas de Entrevista

- O que acontece no banco quando uma chave popular vence?
- Por que apagar a chave depois de gravar no banco, e não antes?
- Por que colocar uma parte sorteada no prazo?
- O que pode acontecer se uma página com dados pessoais sai com `public`?

## Referências

- [MDN — HTTP Caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)
- Rajesh Nishtala et al., ["Scaling Memcache at Facebook"](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala) (NSDI 2013)
- [AWS — Caching Best Practices](https://aws.amazon.com/caching/best-practices/)
- [Cloudflare Learning Center — What is a CDN?](https://www.cloudflare.com/learning/cdn/what-is-a-cdn/)
