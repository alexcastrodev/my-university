---
version: 1.1
updatedAt: 2026-12-24
title: Tratamento de Requisições e Data Binding no Spring MVC
summary: Como um controller Spring MVC combina handlers @GetMapping/@PostMapping com um Model para renderizar views e com o binding implícito de command objects para processar envios de formulário, e como os records do Java agora oferecem uma alternativa sem dependências ao Lombok para tipos de domínio imutáveis.
---
## Objective

O Spring MVC divide uma requisição web em três peças: uma classe de domínio
que modela os dados, um `@Controller` que decide o que acontece para um dado
método e path HTTP, e uma view que renderiza o resultado. Um handler
`@GetMapping` constrói um `Model` e o entrega a uma view; um handler
`@PostMapping` recebe um objeto Java simples cujos campos o Spring já
preencheu a partir do formulário submetido, sem nenhum código de binding
explícito.

## Use Cases

- Uma página com formulário (como uma página de cadastro ou checkout) onde
  um `GET` renderiza o formulário vazio e um `POST` no mesmo path processa
  a submissão.
- Qualquer controller que precise canalizar vários métodos HTTP relacionados
  (`GET`, `POST`, `PUT`, `DELETE`) sob um único path base via um
  `@RequestMapping` em nível de classe.
- Fluxos de múltiplos passos onde o `POST` de um handler redireciona o
  browser para o `GET` de um controller diferente (`redirect:/orders/current`),
  em vez de retornar uma view diretamente.

## Deep Dive

### Classes de domínio com Lombok

Uma classe de domínio só precisa declarar seus campos; o Lombok gera os
getters, setters, `equals()`, `hashCode()`, e `toString()` em tempo de
compilação.

```java
@Data
@RequiredArgsConstructor
public class Ingredient {
    private final String id;
    private final String name;
    private final Type type;

    public enum Type { WRAP, PROTEIN, VEGGIES, CHEESE, SAUCE }
}
```

`@Data` cobre accessors e `equals`/`hashCode`/`toString`;
`@RequiredArgsConstructor` adiciona um construtor para os campos `final`.
Uma classe de domínio mutável usada puramente para carregar dados de
formulário (sem campos `final`) só precisa de `@Data`:

```java
@Data
public class Taco {
    private String name;
    private List<String> ingredients;
}
```

### Classe controller e annotations de request-mapping

Um `@RequestMapping` em nível de classe define o path base; `@GetMapping` /
`@PostMapping` em nível de método o restringem a um método HTTP específico.

```java
@Controller
@RequestMapping("/design")
public class DesignTacoController {

    @GetMapping
    public String showDesignForm(Model model) {
        List<Ingredient> ingredients = /* ... */;
        for (Ingredient.Type type : Ingredient.Type.values()) {
            model.addAttribute(type.toString().toLowerCase(),
                filterByType(ingredients, type));
        }
        model.addAttribute("design", new Taco());
        return "design";
    }
}
```

`Model` é o objeto de repasse: atributos adicionados aqui são copiados para
atributos de requisição que o template da view lê. O valor de retorno do
método ("design") é o nome lógico da view, não um path — o Spring o resolve
para um template real.

### Vinculando submissões de formulário a um command object

Um handler `@PostMapping` pode receber um objeto de domínio simples como
parâmetro. O Spring MVC vincula cada campo submetido do formulário à
propriedade correspondente nesse objeto — sem annotation `@ModelAttribute`
e sem chamadas manuais a `request.getParameter(...)`:

```java
@PostMapping
public String processDesign(Taco design) {
    log.info("Processing design: " + design);
    return "redirect:/orders/current";
}
```

Isso funciona porque `Taco` não é um tipo de valor simples (`String`,
`int`, ...) e nenhum outro argument resolver reivindica esse parâmetro,
então o Spring o trata como um `@ModelAttribute` implícito e roda sua
máquina de data-binding contra os parâmetros da requisição.

### Views de redirecionamento

Retornar um nome de view prefixado com `redirect:` diz ao Spring para emitir
um redirect HTTP em vez de renderizar um template — o browser faz uma nova
requisição `GET` ao path de destino:

```java
@PostMapping
public String processOrder(Order order) {
    log.info("Order submitted: " + order);
    return "redirect:/";
}
```

Isso é o que conecta `processDesign()` (que redireciona para
`/orders/current`) ao handler `@GetMapping("/current")` de um
`OrderController` separado — dois controllers compostos através de um
redirect em vez de um único controller fazendo tudo.

```mermaid
sequenceDiagram
    participant B as Browser
    participant DC as DesignTacoController
    participant OC as OrderController

    B->>DC: GET /design
    DC->>DC: build Model, add "design"
    DC-->>B: view "design" rendered

    B->>DC: POST /design (form fields)
    DC->>DC: bind fields onto Taco (implicit @ModelAttribute)
    DC-->>B: redirect:/orders/current

    B->>OC: GET /orders/current
    OC-->>B: view rendered
```

## Trade-offs

- **O Lombok remove boilerplate, mas adiciona uma dependência de
  build-time.** Todo desenvolvedor e toda IDE precisam do annotation
  processor do Lombok instalado, ou o projeto não compila corretamente no
  editor deles. Para classes imutáveis, de campos `final`, como
  `Ingredient`, um `record` Java ganha os mesmos `equals`/`hashCode`/`toString`
  gerados e o construtor nativamente, sem nenhum annotation processor:
  ```java
  public record Ingredient(String id, String name, Type type) {
      public enum Type { WRAP, PROTEIN, VEGGIES, CHEESE, SAUCE }
  }
  ```
  Desde o Spring Framework 6.1, objetos de formulário também podem ser records: o
  Spring chama o construtor com os campos enviados, inclusive aninhados
  (`address.street`). Uma classe mutável só é necessária quando o mesmo objeto muda
  ao longo de várias etapas.
- **Todo campo que tem setter pode ser preenchido pelo cliente.** Coloquei um campo
  `admin` no `Taco`, que não estava no formulário, e enviei `admin=true` no `POST`:
  o objeto chegou com `admin` verdadeiro. Isso se chama *mass assignment*. Nunca
  receba uma entidade do banco diretamente. Use uma classe só com os campos do formulário.
- **O binding implícito de command object é conciso mas não é óbvio à
  primeira vista.** Um leitor precisa conhecer a regra de resolução de
  argumento do Spring (parâmetro de tipo não-simples, nenhum outro
  resolver reivindica → `@ModelAttribute` implícito) para perceber que
  `processDesign(Taco design)` está vinculando parâmetros de requisição —
  não há nenhuma annotation para dar grep. A própria documentação do Spring
  agora recomenda adicionar `@ModelAttribute` explicitamente para builds de
  imagem nativa GraalVM, já que o binding implícito não pode ser inferido
  para hints de reflection do AOT.
- **`@RequestMapping` em nível de classe mais `@GetMapping`/`@PostMapping`
  em nível de método mantém as declarações de rota DRY, mas o path completo
  de qualquer handler fica dividido em duas annotations** — ler
  `showDesignForm()` isoladamente não diz que ele trata `GET /design` sem
  também checar a declaração da classe.

## Lab

Neste lab você recebe um fluxo de cadastro em duas etapas com o controller **pela metade**: o formulário, o objeto `SignupForm` e a página de sucesso existem, mas os handlers principais lançam `UnsupportedOperationException`. A ideia central é sentir o fluxo clássico do Spring MVC: um `GET` monta o `Model`, um `POST` recebe um objeto Java já preenchido pelo binding implícito, e um nome de view com prefixo `redirect:` vira um redirecionamento HTTP de verdade.

**O cenário**

`GET /signup` mostra um formulário vazio, `POST /signup` recebe os campos e redireciona o navegador para `GET /signup/success`.

- `SignupController`: o controller em `@RequestMapping("/signup")`. `showSignupForm` e `processSignup` estão vazios, `showSuccessPage` já devolve `"signup-success"`.
- `SignupForm`: POJO com `username` e `email`, getters e setters.
- `MvcRequestApplication`: a classe `@SpringBootApplication`.
- `SignupControllerTest`: usa `@WebMvcTest` com `MockMvc`, um teste de fatia que verifica nomes de view, atributos do modelo e redirecionamento sem precisar de template engine.

**O que você vai fazer, passo a passo**

1. **Montar o modelo do formulário (TODO-00).** Em `showSignupForm`, adicione um `new SignupForm()` ao `Model` com o nome `"signupForm"` e devolva a view `"signup-form"`. O teste confere o nome da view e que o atributo é uma instância de `SignupForm`.
2. **Passar o usuário por flash attribute (TODO-01).** Em `processSignup`, use `redirectAttributes.addFlashAttribute("username", form.getUsername())`. O flash sobrevive ao redirecionamento e some depois, ao contrário de um parâmetro de URL.
3. **Redirecionar (TODO-02).** Devolva `"redirect:/signup/success"`. Sem o prefixo `redirect:`, o Spring trataria a string como nome de template e responderia 200 em vez de 3xx.

**Como saber que terminou**

`mvn test` fica verde. Você deve conseguir explicar por que o `POST` não renderiza uma página e redireciona (evitar reenvio do formulário), e como `username` e `email` chegam ao `SignupForm` sem nenhum código de binding seu.

**Desafios opcionais**

- **TODO-03:** adicione `@ModelAttribute("signupForm")` explícito ao parâmetro `form` de `processSignup`. O binding implícito já funciona, mas o Spring recomenda a forma explícita para a geração de hints do GraalVM native-image.

**Pré-requisitos:** Spring MVC básico (`@Controller`, `@GetMapping`, `@PostMapping`), códigos HTTP 3xx e a abstração `Model`.

**Como rodar:** clone o repositório, entre em `spring-concepts/spring-mvc-request-handling` e rode `mvn test`. Os testes falham com `UnsupportedOperationException` até você resolver os TODOs de `SignupController`.

## Documentation Links

- Craig Walls, "Spring in Action", 5th Edition (Manning, 2019) — Chapter 2,
  "Developing web applications", sections 2.1 "Displaying information" and 2.2
  "Processing form submission", p. 29-44 — doc
- [Spring Framework Reference — Mapping Requests (@GetMapping, @PostMapping)](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html) — doc
- [Spring Framework Reference — @ModelAttribute Method Arguments (implicit binding, GraalVM note)](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/modelattrib-method-args.html) — doc
- [Spring Data JPA Reference — Class-based Projections/DTOs (records as a Lombok alternative)](https://docs.spring.io/spring-data/jpa/reference/repositories/projections.html) — doc
- [Spring Boot 3.0 Migration Guide — javax → jakarta package rename](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide) — doc
