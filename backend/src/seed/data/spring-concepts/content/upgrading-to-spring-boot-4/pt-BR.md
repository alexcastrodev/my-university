---
version: 1.0
updatedAt: 2026-12-23
title: "Migrar para o Spring Boot 4"
summary: "Uma aplicação levada do Spring Boot 3.5 ao 4.2, com tudo que quebrou. Os erros de compilação são a parte fácil. O perigo é o que muda sem erro: o Flyway que deixa de rodar, o enum que passa de PAID para paid no JSON, e o campo ausente que vira 400. E uma ordem segura em quatro passos."
---
## Objective

O Spring Boot 4 traz o Spring Framework 7, o Jackson 3 e um framework dividido em módulos pequenos. A atualização quebra o build em vários lugares, e essa é a parte fácil: o compilador diz onde. A parte perigosa é o que continua compilando e passa a se comportar de outro jeito.

Adiar é comum. Em um estudo de 2017 com mais de 4.600 projetos, Kula e colegas encontraram 81,5% com dependências desatualizadas, e desenvolvedores que viam a atualização como trabalho extra. Fica mais caro depois: correções de segurança só saem para versões com suporte, e dois saltos juntos são mais difíceis do que um de cada vez.

Para este concept, uma aplicação pequena foi escrita no Spring Boot 3.5.7 e levada ao 4.2.1. Tudo abaixo aconteceu com ela.

## Use Cases

- **Planejar a migração** de uma aplicação no 3.x.
- **Revisar um pull request** que muda só o número da versão.
- **Entender um exemplo da internet** escrito para o 3.x que não compila.

## Deep Dive

### Antes: prepare-se no 3.5

1. Vá para o 3.5.x mais recente e remova todo uso de API depreciada. O que estava depreciado no 3.x é o que sumiu no 4.
2. Tenha um teste que compara o **JSON** dos principais endpoints com um arquivo salvo. É ele que vai pegar as mudanças que não dão erro.
3. Verifique se as suas bibliotecas têm versão para o Spring Boot 4. O mínimo é o Java 17, e a base é o Jakarta EE 11. O Undertow deixou de ser suportado.

### O que quebra fazendo barulho

| Erro | Correção |
|---|---|
| `spring-boot-starter-aop` sem versão | agora é `spring-boot-starter-aspectj` |
| `com.fasterxml.jackson.databind` não existe | `tools.jackson.databind` |
| `org.springframework.boot.web.client.RestTemplateBuilder` | `org.springframework.boot.restclient`, em `spring-boot-starter-restclient` |
| `@MockBean` não existe | `@MockitoBean`, do Spring Framework |
| `@AutoConfigureMockMvc` em outro pacote | `org.springframework.boot.webmvc.test.autoconfigure`, em `spring-boot-starter-webmvc-test` |

Esses levaram minutos. O `RestTemplate` ainda compila, com um aviso de que será removido. Use `RestClient` em código novo.

### O que quebra em silêncio: o Flyway

A aplicação tinha `flyway-core`, e isso bastava no 3.5. No 4.2:

```
3.5.7   tabelas criadas pelo Flyway: 1
4.2.1   tabelas criadas pelo Flyway: 0
```

Compilou, iniciou e respondeu. As migrações simplesmente não rodaram. No Spring Boot 4, a autoconfiguração de cada tecnologia fica no seu próprio módulo, e a biblioteca sozinha não a traz mais. A correção é o starter:

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-flyway</artifactId>
</dependency>
```

O mesmo raciocínio vale para outras bibliotecas declaradas diretamente. Para cada uma, procure o `spring-boot-starter-*` correspondente.

### O que quebra em silêncio: o JSON

A mesma classe, o mesmo endpoint:

```json
3.5.7  {"zone":"EU","amount":3,"legacy":"1970-01-01T00:00:00.000+00:00","status":"PAID", ...}
4.2.1  {"amount":3,"legacy":"1970-01-01T00:00:00.000Z","status":"paid","zone":"EU", ...}
```

| Jackson 3 | Consequência |
|---|---|
| um enum usa `toString()` | `"PAID"` virou `"paid"`: um cliente que compara o texto **para de funcionar** |
| campos em ordem alfabética | quebra testes que comparam texto, e assinaturas sobre o corpo |
| `Date` termina em `Z`, e não em `+00:00` | o mesmo instante, outro texto |

E na entrada, com `record In(String name, int qty)`:

| Corpo | 3.5.7 | 4.2.1 |
|---|---|---|
| `{"name":"a"}` | 200, `qty=0` | **400** |
| `{"name":"a","qty":null}` | 200, `qty=0` | **400** |
| `{"name":"a","qty":1,"x":2}` | 200 | 200 |

O comportamento novo é melhor: um número ausente não é zero. Mas um cliente que omite o campo há anos vai receber um erro no dia do seu deploy.

Para separar as duas mudanças, existe uma propriedade que devolve o comportamento anterior:

```properties
spring.jackson.use-jackson2-defaults=true
```

Com ela, o JSON saiu idêntico ao do 3.5.7, e as duas entradas voltaram a ser aceitas. Atualize com ela ligada, e desligue depois, em um deploy próprio, após falar com quem consome a API.

### O ObjectMapper que não está lá

Se outra biblioteca traz o Jackson 2, o `import` antigo ainda compila. A falha vem na inicialização:

```
Parameter 0 of constructor in demo.Web required a bean of type
'com.fasterxml.jackson.databind.ObjectMapper' that could not be found.
```

O bean agora é `tools.jackson.databind.json.JsonMapper`. Ele é imutável: em vez de alterá-lo, configure com `JsonMapper.builder()` ou com um `JsonMapperBuilderCustomizer`. As anotações, como `@JsonProperty`, **continuaram** em `com.fasterxml.jackson.annotation`.

### Um atalho para chegar em duas etapas

`spring-boot-starter-classic` traz todos os módulos de autoconfiguração, como no 3.x:

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-classic</artifactId>
</dependency>
```

Com ele, o `flyway-core` sozinho voltou a funcionar. O jar foi de 27,5 MB para 31,6 MB. Para os testes, existe o `spring-boot-starter-test-classic`. Use os dois para fazer a aplicação rodar, e depois troque pelos starters específicos.

### Uma ordem que funciona

1. O 3.5.x mais recente, sem API depreciada, em produção.
2. O 4.x com `starter-classic` e `use-jackson2-defaults=true`. Os testes passam, deploy.
3. Troque o `classic` pelos starters específicos. Deploy.
4. Desligue `use-jackson2-defaults`. Deploy, observando os erros 400.

Cada passo pode ser desfeito sozinho. O OpenRewrite tem receitas que fazem as mudanças mecânicas (pacotes, starters, anotações). Ele não enxerga as mudanças de comportamento.

## Trade-offs

- **Tudo de uma vez ou em etapas.** De uma vez é menos trabalho no total, e quando algo falha você não sabe qual das mudanças causou. Em etapas são mais deploys, cada um com um suspeito.
- **A compatibilidade tem validade.** O `classic` e os padrões do Jackson 2 existem para a transição. Registre uma data para removê-los, ou eles serão o obstáculo na próxima.
- **Ficar no 3.5 é uma decisão com prazo.** Depois do fim do suporte não há correções de segurança gratuitas. Veja a data, e planeje de trás para a frente.
- **Uma suíte verde não basta.** Neste exemplo, tudo compilou e o teste passou com o enum mudado. O que pega isso é um teste sobre o contrato:
  ```java
  assertThat(mvc.get().uri("/order")).bodyJson().isStrictlyEqualTo("order.json");
  ```

## Documentation Links

- [Do Developers Update Their Library Dependencies? (Kula et al., Empirical Software Engineering, 2017)](https://arxiv.org/abs/1709.04621) - paper
- [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide) - doc
- [Spring Framework 7.0 Release Notes](https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-7.0-Release-Notes) - doc
- [Jackson: Migrating to Jackson 3](https://github.com/FasterXML/jackson/blob/main/jackson3/MIGRATING_TO_JACKSON_3.md) - doc
- [OpenRewrite: Spring Boot 4 Recipes](https://docs.openrewrite.org/recipes/java/spring/boot4) - doc
