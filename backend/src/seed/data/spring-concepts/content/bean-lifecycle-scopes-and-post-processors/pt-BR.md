---
version: 1.0
updatedAt: 2026-12-23
title: "Ciclo de vida, escopos e post-processors de beans"
summary: "A ordem em que o Spring cria, inicializa, troca por um proxy e destrói um bean, impressa por uma aplicação real, e o que ela explica. Com os escopos: por que um campo em um singleton devolveu o dado de outro usuário em 197 de 200 requisições, e por que um prototype injetado é sempre o mesmo."
---
## Objective

Um bean do Spring é um objeto comum cuja vida é conduzida por outro. O container o cria, injeta as dependências, chama os métodos de inicialização, pode trocá-lo por um proxy, e mais tarde o destrói. Conhecer essa ordem responde a perguntas que, sem ela, parecem azar: por que um campo está `null` no construtor, por que `@Transactional` não faz nada dentro de `@PostConstruct`, por que um usuário vê o dado de outro.

Este concept mostra a ordem como foi impressa por uma aplicação Spring Boot 4.2.1, e depois os escopos, que decidem quantas instâncias existem e por quanto tempo.

## Use Cases

- **Abrir e fechar um recurso** junto com a aplicação: uma conexão, um arquivo, um consumidor.
- **Executar algo uma vez na inicialização**, no momento certo.
- **Guardar dados da requisição atual** sem passá-los por todos os métodos.
- **Entender o framework**: `@Autowired`, `@Transactional` e `@ConfigurationProperties` são todos implementados por post-processors.

## Deep Dive

### A ordem, impressa

Um bean implementa todos os ganchos, e cada um escreve uma linha:

```
0  BeanFactoryPostProcessor (nenhum bean existe ainda)
1  construtor
2  injeção por setter
3  BeanPostProcessor before
4  @PostConstruct
5  afterPropertiesSet
6  initMethod
7  BeanPostProcessor after (os proxies são criados aqui)
8  afterSingletonsInstantiated
9  SmartLifecycle.start
10 ApplicationRunner
11 ApplicationReadyEvent
   ... a aplicação roda ...
12 SmartLifecycle.stop
13 @PreDestroy
14 DisposableBean.destroy
```

Os passos 1 a 7 acontecem para cada bean, um depois do outro. A partir do 8, todos os singletons existem.

### O que a ordem explica

- **Entre 1 e 2**, campos e setters ainda estão vazios. Use injeção por construtor, e a dependência ainda pode ser `final` e nunca faltar.
- **Entre 4 e 7**, o proxy ainda não existe. A chamada a um método `@Transactional` dentro de `@PostConstruct` não tem transação, porque o proxy que a abriria só é criado no passo 7.
- **No 4, outros beans podem não estar prontos.** Só as suas próprias dependências estão. O trabalho que precisa da aplicação inteira vai em um `ApplicationRunner` ou em um listener de `ApplicationReadyEvent`.

Você raramente vai precisar de mais do que dois deles:

```java
@Component
class PriceFeed {
    @PostConstruct void open()  { /* valida, abre */ }
    @PreDestroy    void close() { /* fecha */ }
}
```

`@PreDestroy` roda em um desligamento normal (`SIGTERM`). Com `kill -9`, ou quando o contêiner fica sem memória, nada roda. Não deixe ali algo de que a correção dos dados dependa.

### Post-processors: como o framework funciona

Um `BeanPostProcessor` recebe cada bean e o devolve, ou devolve algo no lugar. É assim que aparece o proxy do `@Transactional` (veja `spring-aop-proxies-aspects-and-self-invocation`). `@Autowired` e `@PostConstruct` também são processados por um.

Um `BeanFactoryPostProcessor` age antes, sobre as **definições**, quando nenhum objeto existe. É ali que `${...}` é resolvido. Se você declarar um em um método `@Bean`, faça o método `static`, para o Spring não precisar criar a classe de configuração cedo demais.

Você quase nunca vai escrever um. Um caso legítimo é uma biblioteca que precisa agir sobre todos os beans com certa anotação.

### Singleton: uma instância, muitas threads

O escopo padrão é `singleton`: uma instância por container. Em uma aplicação web, essa instância atende todas as requisições ao mesmo tempo. Este controller tem um bug:

```java
@RestController
class Web {
    private String user;                     // compartilhado por todos

    @GetMapping("/field")
    String field(@RequestParam String user) throws Exception {
        this.user = user;
        Thread.sleep(5);                     // qualquer trabalho
        return this.user;
    }
}
```

Foram 200 requisições, 20 por vez, cada uma com o seu nome. A resposta veio com o nome de outro usuário em **197** delas. Com uma requisição por vez, em um teste manual, sempre funciona.

A regra é simples: um singleton não tem campo que muda a cada requisição. Só dependências e configuração.

### Prototype, e a surpresa ao injetá-lo

`prototype` cria uma instância a cada pedido ao container. A surpresa é que a injeção é **um** pedido:

```java
@Component
class Holder {
    private final Report direct;                     // sempre o mesmo
    private final ObjectProvider<Report> provider;   // um novo a cada getObject()
}
```

| Acesso | Duas chamadas devolvem |
|---|---|
| o campo injetado | a mesma instância |
| `provider.getObject()` | instâncias diferentes |

E o container não acompanha um prototype depois de entregá-lo: o `@PreDestroy` do exemplo **nunca foi chamado**. Se o objeto precisa ser fechado, isso cabe a quem o pediu. Na maioria dos casos, `new Report()` é mais claro.

### Escopo de requisição

```java
@Component
@RequestScope
class CurrentUser { ... }
```

As mesmas 200 requisições, agora com este bean, deram **0** respostas erradas. O controller, um singleton, recebe um proxy (`CurrentUser$$SpringCGLIB$$0`), e cada chamada vai para a instância da requisição atual.

Fora de uma requisição não há instância para onde ir:

```
ScopeNotActiveException: Scope 'request' is not active for the current thread
```

Isso inclui um método `@Async`, uma tarefa agendada e um consumidor de mensagens. Nesses casos, passe o dado como parâmetro.

### Dependências circulares

`A` precisa de `B` no construtor, e `B` precisa de `A`. O Spring Boot se recusa a iniciar:

```
The dependencies of some of the beans in the application context form a cycle:
┌─────┐
|  a
↑     ↓
|  b
└─────┘
```

A mensagem cita `spring.main.allow-circular-references`. Ela esconde o problema. Um ciclo quase sempre indica uma terceira responsabilidade escondida nas duas. Extraia-a para `C`, ou publique um evento (veja `spring-application-events`).

## Trade-offs

- **Construtor ou `@PostConstruct`.** Para validar e atribuir, o construtor basta, e funciona em um teste sem Spring. Deixe `@PostConstruct` para o que precisa do bean completo.
- **Trabalho lento na inicialização atrasa a prontidão.** Carregar um cache por 40 segundos em `@PostConstruct` mantém a porta fechada, e o orquestrador pode matar a aplicação. Em um `ApplicationRunner` a porta já está aberta, mas a prontidão só é informada depois.
- **`@Lazy` e `lazy-initialization` iniciam mais rápido** e levam a falha do momento do deploy para a primeira requisição. Bom em desenvolvimento, arriscado em produção:
  ```properties
  spring.main.lazy-initialization=true
  ```
- **O escopo de requisição é cômodo e esconde uma dependência.** A assinatura do método deixa de mostrar do que ele precisa. Um parâmetro é mais explícito, e mais fácil de testar.
- **Um `BeanPostProcessor` roda para todos os beans.** Um lento, ou com erro, afeta a inicialização inteira.

## Documentation Links

- [Spring Framework Reference: Customizing the Nature of a Bean](https://docs.spring.io/spring-framework/reference/core/beans/factory-nature.html) - doc
- [Spring Framework Reference: Bean Scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html) - doc
- [Spring Framework Reference: Container Extension Points](https://docs.spring.io/spring-framework/reference/core/beans/factory-extension.html) - doc
- [Inversion of Control Containers and the Dependency Injection pattern (Martin Fowler)](https://martinfowler.com/articles/injection.html) - doc
