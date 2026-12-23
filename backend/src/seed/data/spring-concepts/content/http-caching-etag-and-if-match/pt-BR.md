---
version: 1.0
updatedAt: 2026-12-23
title: "Cache HTTP com ETag e edição segura com If-Match"
summary: "O filtro pronto do Spring respondeu 304 e fez todo o trabalho mesmo assim: 54 ms. Com uma versão barata de descobrir, 1 ms. E o mesmo cabeçalho impede que uma pessoa apague a edição da outra."
---
## Objective

Um celular pede a mesma lista de produtos 30 vezes por dia, e ela mudou uma vez. Nas outras 29, o servidor consultou, montou e enviou a mesma coisa.

O HTTP resolve isso há décadas, com alguns cabeçalhos. A resposta leva uma etiqueta da versão dela, o **ETag**. Da próxima vez, o cliente mostra a etiqueta que tem, e o servidor responde "não mudou" (`304`), sem corpo.

A mesma etiqueta resolve outro problema: duas pessoas editando o mesmo registro, e uma apagando o trabalho da outra sem perceber.

## Use Cases

- **Listas e detalhes** muito lidos e que mudam pouco.
- **Aplicativos de celular**, onde cada kilobyte e cada segundo contam.
- **Clientes que perguntam de tempos em tempos** se há algo novo.
- **Telas de edição** usadas por mais de uma pessoa.

## Deep Dive

### Duas perguntas, dois cabeçalhos

- **Por quanto tempo posso usar sem perguntar?** `Cache-Control: max-age=60`. Durante um minuto, o cliente nem chama o servidor.
- **Depois disso, mudou?** `ETag: "v1"`. O cliente envia `If-None-Match: "v1"`, e recebe `304` ou o conteúdo novo.

Os dois se completam. O primeiro economiza a viagem inteira, e aceita mostrar algo com até 60 segundos de idade. O segundo sempre pergunta, e economiza o corpo.

### O jeito fácil economiza metade

O Spring tem um filtro pronto, que calcula o ETag a partir da resposta:

```java
@Bean
FilterRegistrationBean<ShallowEtagHeaderFilter> etag() {
    var filter = new FilterRegistrationBean<>(new ShallowEtagHeaderFilter());
    filter.addUrlPatterns("/catalog/*");
    return filter;
}
```

Medi uma lista de 1.000 produtos, que leva 50 ms para montar:

| | Status | Corpo | Tempo | Consultou? |
|---|---|---|---|---|
| sem ETag | 200 | 44 KB | 52 ms | sim |
| filtro, segunda vez | **304** | 0 | **54 ms** | **sim** |
| versão, segunda vez | **304** | 0 | **1 ms** | **não** |

O filtro precisa da resposta completa para calcular a etiqueta. Então monta tudo, compara, e joga fora. Economiza a rede, o que em um celular já é muito, e não economiza nada no servidor.

### O jeito bom: uma versão barata de descobrir

```java
@GetMapping("/products")
List<Product> products(WebRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", CacheControl.maxAge(Duration.ofSeconds(60)).cachePrivate().getHeaderValue());
    if (request.checkNotModified("v" + catalog.version())) return null;   // 304
    return catalog.findAll();                                             // a parte cara
}
```

Se não mudou, a parte cara nem roda. A versão pode ser a coluna `@Version` de um registro ou, para uma lista, o `max(updated_at)` junto com a contagem, porque apagar uma linha não muda o máximo.

Defina o `Cache-Control` **antes** de retornar. A RFC diz que o `304` deve repetir os cabeçalhos que o `200` teria, e na minha primeira versão ele saiu sem.

### Cuidado com o que é privado

| Cabeçalho | Quem pode guardar |
|---|---|
| `private, max-age=60` | só o navegador da pessoa |
| `public, max-age=60` | também uma CDN ou um proxy no meio |
| `no-cache` | podem guardar, mas têm que perguntar toda vez |
| `no-store` | ninguém |

O nome `no-cache` engana: ele **permite** guardar. Para um extrato bancário, é `no-store`.

`public` em uma resposta que depende de quem está logado é vazamento de dados: a CDN entrega a página de uma pessoa para a próxima. O Spring Security já manda `no-store` por padrão em tudo, então o cache é sempre uma decisão sua, endpoint por endpoint. E se a resposta muda com um cabeçalho, como o idioma, declare `Vary: Accept-Language`.

### Duas pessoas editando

A Ana e o Rui abrem o mesmo produto, na versão 1. A Ana muda o preço para 12. O Rui, que ainda vê 10 na tela, muda o nome e salva tudo. O preço volta para 10, e ninguém fica sabendo.

Com o ETag, quem salva diz qual versão estava olhando, em `If-Match`:

```java
@PutMapping("/products/{id}")
ResponseEntity<Product> update(@PathVariable long id, @RequestBody Change change,
                               @RequestHeader(value = "If-Match", required = false) String ifMatch) {
    if (ifMatch == null) return ResponseEntity.status(428).build();
    return service.updateIfVersion(id, change, ifMatch)
            .map(p -> ResponseEntity.ok().eTag("\"" + p.version() + "\"").body(p))
            .orElseGet(() -> ResponseEntity.status(412).build());
}
```

| | Resposta |
|---|---|
| Ana: `If-Match: "1"` | 200, e o ETag vira `"2"` |
| Rui: `If-Match: "1"` | **412** Precondition Failed |
| alguém sem o cabeçalho | **428** Precondition Required |

No fim, o preço continuava 12. A tela do Rui recebe o `412`, mostra o que mudou, e ele decide.

A comparação tem que estar no banco, no mesmo comando que grava, ou duas requisições passam ao mesmo tempo:

```sql
UPDATE product SET name = ?, price = ?, version = version + 1
WHERE id = ? AND version = ?;
```

Se mudou 0 linhas, é `412`. Com JPA, o `@Version` faz o mesmo, mas cuidado: ele compara com a versão da entidade que **você acabou de carregar**, e não com a da tela do usuário. É preciso comparar a que veio no cabeçalho. Veja `jpa-optimistic-and-pessimistic-locking`.

### Arquivos com nome que muda

Para JavaScript, CSS e imagens, há algo melhor que perguntar: colocar o conteúdo no nome, `app.3f9a1c.js`, e mandar `max-age=31536000, immutable`. O nome muda quando o conteúdo muda, então nunca é preciso conferir. A página que aponta para eles é que fica com `no-cache`.

## Trade-offs

- **Não há como chamar de volta o que você já deixou guardar.** Se você mandar `max-age=86400` com um erro, os clientes ficam com ele por um dia. Comece com tempos curtos.
- **ETag por servidor.** Se cada instância calcula uma etiqueta diferente para o mesmo conteúdo, o cache nunca bate. Use algo que venha dos dados.
- **Com compressão**, alguns servidores mudam o ETag ou o tornam fraco (`W/"..."`). Para `If-None-Match` tudo bem. O `If-Match` exige um forte.
- **Não substitui o cache no servidor.** Ele ajuda um cliente que já veio. Para o primeiro acesso de muitos, use Redis ou uma CDN.
- **`If-Match` dá trabalho para quem usa a API.** Em uma tela interna usada por uma pessoa, "o último ganha" pode bastar. Decida, e escreva.

## Documentation Links

- [RFC 9110: HTTP Semantics, conditional requests](https://www.rfc-editor.org/rfc/rfc9110.html) - doc
- [RFC 9111: HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html) - doc
- [RFC 6585: 428 Precondition Required](https://www.rfc-editor.org/rfc/rfc6585) - doc
- [Spring Framework: HTTP Caching](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-caching.html) - doc
