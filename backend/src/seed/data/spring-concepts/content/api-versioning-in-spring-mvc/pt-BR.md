---
version: 1.0
updatedAt: 2026-12-23
title: "Versionamento de API no Spring MVC"
summary: "A versão como parte do mapeamento, no Spring Framework 7. Com as duas configurações que surpreendem: sem versão padrão, até endpoints não versionados respondem 400, e com required=false um cliente antigo recebe a versão mais nova. E como anunciar o fim de uma versão com Deprecation e Sunset."
---
## Objective

Uma API usada por outros não pode mudar livremente: remover um campo quebra programas que você não vê. O **versionamento** deixa o contrato antigo e o novo existirem lado a lado enquanto os clientes migram. Desde o Spring Framework 7, a versão faz parte do mapeamento, junto do caminho e do método.

A parte técnica é a menor. Espinha, Zaidman e Gross estudaram a evolução das APIs do Google Maps, Twitter, Facebook e Netflix. No Google Maps v2, o prazo anunciado de 1 ano virou 3 anos, mais uma extensão de 6 meses, e mesmo assim muitos desenvolvedores esperaram até o último momento. Desligar uma versão é um problema de comunicação, e os cabeçalhos HTTP para isso também existem no Spring.

As saídas vêm do Spring Boot 4.2.1.

## Use Cases

- **Mudar o formato de uma resposta** que clientes externos ou aplicativos móveis usam.
- **Manter uma versão antiga** enquanto os clientes migram.
- **Anunciar o fim de uma versão** de um jeito que programas conseguem ler.

## Deep Dive

### Antes: precisa de uma versão nova?

Adicionar um campo opcional ou um endpoint novo não quebra um cliente que ignora o que não conhece. Remover, renomear, mudar um tipo ou tornar um campo obrigatório quebra. Só o segundo grupo precisa de uma versão. A versão mais barata é a que não foi criada.

### O mapeamento

```properties
spring.mvc.apiversion.use.header=API-Version
spring.mvc.apiversion.default=1.0
```

```java
@RestController
@RequestMapping("/orders")
class OrderController {

    @GetMapping(path = "/{id}", version = "1.0")
    OrderV1 v1(@PathVariable int id) { ... }

    @GetMapping(path = "/{id}", version = "2.0+")
    OrderV2 v2(@PathVariable int id) { ... }
}
```

`"2.0"` atende só essa versão. `"2.0+"` atende essa e as seguintes, até outro método declarar uma versão maior. Um endpoint que não mudou não precisa de uma cópia em cada versão.

| `API-Version` | Resultado |
|---|---|
| (ausente) | v1, por causa do `default` |
| `1.0` ou `1` | v1 |
| `2.0` | v2 |
| `2.5`, `3.0` | **400** |
| `abc` | 400 |

`2.5` dá 400 mesmo com `2.0+`: a aplicação só aceita versões que conhece, que são as que aparecem nos mapeamentos. Para publicar a 3.0 com mudanças em só alguns endpoints, declare-a. Os outros passam a atendê-la com o método `2.0+`:

```properties
spring.mvc.apiversion.supported=3.0
```

### As duas configurações que surpreendem

**Sem `default`, a versão vira obrigatória para tudo.** Ligando só o `use.header`, um endpoint que não tem versão nenhuma parou de funcionar:

```
GET /stock/1   (sem versão no mapeamento, sem cabeçalho)   ->  400 Bad Request
```

Em uma API que já existe, isso quebra todos os clientes atuais no dia do deploy.

**Com `required=false` e sem `default`, quem não envia versão recebe a mais nova:**

```
GET /orders/1   (sem cabeçalho)   ->  v2
```

Um cliente antigo, que nunca ouviu falar de versões, muda de contrato sozinho. Para uma API que já tem usuários, a opção segura é o `default` com a versão que eles usam hoje.

### Onde vai a versão

| Estratégia | Propriedade | Exemplo |
|---|---|---|
| cabeçalho | `use.header=API-Version` | `API-Version: 2.0` |
| caminho | `use.path-segment=0` | `/2.0/orders/7` |
| parâmetro | `use.query-parameter=v` | `/orders/7?v=2.0` |
| media type | `use.media-type-parameter[application/json]=v` | `Accept: application/json;v=2.0` |

No caminho, ela é visível nos logs, fácil de testar no navegador e fácil de guardar em cache. Mas vale para a aplicação inteira: com `path-segment=0`, `GET /stock/1` deu 400, porque `stock` não é uma versão. Todos os caminhos precisam incluir o segmento, como em `/{version}/stock/{id}`.

No cabeçalho, o endereço do recurso não muda. Se houver um cache ou uma CDN no caminho, a resposta precisa de `Vary: API-Version`, ou um cliente vai receber a versão de outro.

Escolha uma, e use na API inteira.

### Anunciar o fim

```java
@Configuration
class VersioningConfig implements WebMvcConfigurer {

    @Override
    public void configureApiVersioning(ApiVersionConfigurer configurer) {
        var handler = new StandardApiVersionDeprecationHandler();
        handler.configureVersion("1.0")
                .setDeprecationDate(ZonedDateTime.parse("2027-01-15T00:00:00Z"))
                .setSunsetDate(ZonedDateTime.parse("2027-07-15T00:00:00Z"))
                .setDeprecationLink(URI.create("https://example.com/v1"));
        configurer.setDeprecationHandler(handler);
    }
}
```

Toda resposta da v1 passou a vir com:

```
Deprecation: @1799971200
Sunset: Thu, 15 Jul 2027 00:00:00 GMT
Link: <https://example.com/v1>; rel="deprecation"; type="text/html"
```

`Deprecation` (RFC 9745) diz a partir de quando não se deve usar. `Sunset` (RFC 8594) diz quando para de funcionar. As respostas da v2 não os têm. Pouca gente lê cabeçalhos, então envie também um aviso direto, e meça quem ainda chama a v1: sem esse número, a data de desligamento é um palpite.

### O cliente

Os clientes por interface (veja `http-service-clients-with-import-http-services`) também conhecem versões:

```properties
spring.http.serviceclient.shop.apiversion.insert.header=API-Version
```

```java
@GetExchange(url = "/orders/{id}", version = "2.0")
OrderV2 order(@PathVariable int id);
```

## Trade-offs

- **Cada versão é código para manter.** Correções e testes se repetem. Deixe a diferença na borda: dois formatos de resposta sobre o mesmo serviço, e não dois serviços.
- **Uma versão para a API inteira ou por endpoint.** Para a API inteira é mais fácil de explicar. Por endpoint muda menos. O mapeamento do Spring aceita as duas, e `supported` com `+` dá a primeira sem copiar métodos.
- **Prazo curto ou longo.** No caso do Google Maps, os autores sugerem que o prazo longo pode ter levado ao relaxamento. Uma data clara, com lembretes e com o uso medido, vale mais que uma data distante.
- **APIs internas podem não precisar.** Se você faz o deploy dos dois lados, é mais simples adicionar o campo novo, migrar o cliente e remover o antigo.

## Documentation Links

- [Web API Growing Pains: Loosely Coupled yet Strongly Tied (Espinha, Zaidman e Gross, Journal of Systems and Software, 2015)](https://doi.org/10.1016/j.jss.2014.10.014) - paper
- [Spring Framework Reference: API Versioning](https://docs.spring.io/spring-framework/reference/web/webmvc-versioning.html) - doc
- [RFC 9745: The Deprecation HTTP Response Header Field](https://www.rfc-editor.org/rfc/rfc9745) - doc
- [RFC 8594: The Sunset HTTP Header Field](https://www.rfc-editor.org/rfc/rfc8594) - doc
