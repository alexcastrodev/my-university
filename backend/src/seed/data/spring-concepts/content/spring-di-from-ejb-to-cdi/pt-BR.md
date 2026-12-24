---
version: 1.1
updatedAt: 2026-12-24
title: Injeção de Dependência — do EJB ao Jakarta CDI
summary: Como a injeção de dependência gerenciada por container evoluiu dos deployment descriptors XML do EJB para a especificação formal Jakarta CDI, e por que @Autowired/@Component e @Inject/@Named são dois dialetos do mesmo modelo subjacente no Spring e no Quarkus.
---
## Objective

`@Autowired` e `@Inject` fazem a mesma coisa — isso não é coincidência, é o
fim de uma linhagem. A injeção de dependência no Java enterprise não
começou como uma feature do Spring: ela surgiu dos componentes gerenciados
por container do EJB no fim dos anos 1990, amadureceu até virar uma
especificação formal e independente de framework (Jakarta CDI — Contexts
and Dependency Injection), e hoje Spring, Quarkus e todo servidor Jakarta
EE sério implementam (ou interoperam com) os mesmos conceitos subjacentes:
beans, tipos de bean, qualifiers e escopos. Entender o CDI como o
vocabulário compartilhado — não uma ideia específica do Spring — explica
por que `@Inject`/`@Autowired`, `@Named`/`@Component` e `@Qualifier`
existem lado a lado e significam quase a mesma coisa.

## Use Cases

- Ler código Jakarta EE / Quarkus desconhecido que usa
  `@Inject`/`@ApplicationScoped`/`@Singleton` e reconhecer que é o mesmo
  modelo mental do `@Autowired`/`@Component`/beans singleton do Spring, só
  escrito de forma diferente.
- Desambiguar múltiplas implementações da mesma interface com um qualifier
  (`@Qualifier`/anotação customizada no CDI, `@Qualifier`/`@Primary` no
  Spring) em vez de recorrer a nomes de bean baseados em string.
- Entender quando cada framework encontra uma dependência que falta: durante o build ou ao iniciar.
- Escrever código de DI portável (`jakarta.inject.@Inject`/`@Named`/`@Singleton`)
  quando uma base de código pode precisar rodar em mais de um container,
  em vez de se comprometer com anotações proprietárias de framework em
  todo lugar.

## Deep Dive

### De onde veio a DI: EJB e o deployment descriptor

Antes das anotações, o gerenciamento de dependências no Java EE era
declarado inteiramente em XML. O tipo de um EJB, o comportamento
transacional e o papel de segurança viviam em `ejb-jar.xml`, separados do
código-fonte Java:

```xml
<ejb-jar>
  <enterprise-beans>
    <session>
      <ejb-name>OrderService</ejb-name>
      <ejb-class>com.company.ejb.OrderServiceBean</ejb-class>
      <session-type>Stateless</session-type>
      <transaction-type>Container</transaction-type>
    </session>
  </enterprise-beans>
</ejb-jar>
```

O container EJB cuidava da instanciação, ciclo de vida, transações e
segurança para o desenvolvedor — uma implementação antiga e funcional de
Inversão de Controle — mas cada pequena mudança significava editar XML,
recompilar e fazer redeploy. O Java EE 5 (2006) substituiu isso por
anotações diretamente na classe:

```java
@Stateless
public class OrderServiceBean {
    @PersistenceContext
    private EntityManager em;

    public void processOrder(Order order) {
        em.persist(order);
    }
}
```

Mesmo comportamento, sem arquivo externo — o container lê `@Stateless` e
`@PersistenceContext` diretamente da classe no momento do deploy.

### CDI: injeção de dependência como especificação, não como feature de framework

O Jakarta CDI formaliza o que significa "o container resolve suas
dependências", independentemente de quem o implementa. Seu vocabulário
central:

- **Bean** — qualquer classe que o container gerencia (instancia,
  acompanha o ciclo de vida, injeta onde necessário).
- **Bean Type** — todo tipo pelo qual um bean pode ser injetado (suas
  interfaces, superclasses e ele mesmo).
- **Qualifier** — uma anotação que desambigua entre múltiplos beans do
  mesmo tipo.
- **Scope** — por quanto tempo uma instância de bean vive
  (`@ApplicationScoped`, `@RequestScoped`, `@Dependent`, ...).

```java
public interface PaymentProcessor {
    void process(Payment payment);
}

@ApplicationScoped
public class PaypalProcessor implements PaymentProcessor { /* ... */ }

@Inject
PaymentProcessor processor;  // container resolves this to a PaypalProcessor instance
```

O código consumidor nunca nomeia a classe concreta — ele declara a
abstração de que precisa, e o container fornece uma instância. Quando mais
de uma implementação existe, uma anotação marcada com `@Qualifier`
desambigua:

```java
@Qualifier
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.FIELD, ElementType.TYPE, ElementType.METHOD})
public @interface Paypal {}

@Paypal @ApplicationScoped
public class PaypalProcessor implements PaymentProcessor { /* ... */ }

@Inject @Paypal
PaymentProcessor processor;   // now unambiguous
```

### Spring e Quarkus: duas relações diferentes com a mesma especificação

O Spring é anterior à padronização do CDI — ele construiu seu próprio
container IoC e suas próprias anotações (`@Autowired`, `@Component`,
`@Service`, `@Repository`) antes de o CDI existir. Em vez de ficar isolado,
o Spring depois adicionou suporte às anotações equivalentes do JSR-330
(`jakarta.inject`), então os dois estilos funcionam hoje e são
funcionalmente equivalentes dentro de um `ApplicationContext`:

```java
// Spring's own annotation
@Autowired
private PaymentProcessor processor;

// The CDI/JSR-330 equivalent — resolves the same way
@Inject
private PaymentProcessor processor;
```

O Quarkus seguiu o caminho oposto: foi construído desde o início dentro da
era Jakarta EE e implementa o CDI diretamente através da sua própria
implementação de container, o Arc, otimizado para startup rápido e baixo
consumo de memória em vez do perfil clássico de application server. Código
Quarkus usando `@Inject`/`@ApplicationScoped`/`@Singleton` é, por design,
portável para qualquer container CDI compatível (Payara, WildFly, TomEE)
com pouca ou nenhuma mudança — a compatibilidade do Spring é um suporte
adicional mais pragmático do que uma implementação nativa.

### Quando cada um descobre um erro

Testei o Quarkus 4.0 e o Spring Boot 4.2 com os mesmos erros:

| Erro | Quarkus | Spring |
|---|---|---|
| nenhum bean do tipo pedido | o **build** falha: `UnsatisfiedResolutionException` | a aplicação não inicia |
| dois beans do mesmo tipo | o **build** falha: `AmbiguousResolutionException` | a aplicação não inicia |
| dois beans, e o campo tem o nome de um deles | o build falha | usa o bean com esse nome |

O Quarkus resolve as dependências durante o build. Por isso, o erro aparece antes mesmo de a aplicação rodar. O Spring resolve ao iniciar. Um teste com `@SpringBootTest` encontra o erro antes da produção.

A última linha merece cuidado. No Spring, trocar o nome de um campo pode trocar o bean que você recebe. Use um qualifier quando houver mais de um.

### Quando cada bean é criado

| Anotação | Quando é criado |
|---|---|
| singleton no Spring | ao iniciar |
| `@ApplicationScoped` no Quarkus | na primeira chamada a um método |
| `@Singleton` no Quarkus | quando é injetado |
| `@Dependent` no Quarkus | um para cada lugar que o injeta |

Com `@ApplicationScoped`, o Quarkus injeta um proxy, um objeto que fica no lugar do real. O construtor rodou duas vezes no meu teste: uma para o proxy e uma para o bean real. **Não faça trabalho importante no construtor;** use `@PostConstruct`.

## Trade-offs

- **O `@Inject` não tem `required = false`.** Para uma dependência opcional, use `Optional<T>`, `@Nullable` ou `Provider<T>`. Testei os três no Spring, e a aplicação iniciou sem o bean.
- **O `@Named` é singleton no Spring.** A especificação JSR-330 descreve uma instância nova para cada injeção, mas o Spring usa a regra dele. No Quarkus, uma classe só com `@Named` nem é um bean, e o build falhou. Se você leva código de um para o outro, escreva o escopo.
- **O `@Component` permite criar as suas anotações,** como `@UseCase`. O `@Named` não.
- **Escolha um estilo para o projeto.** Em uma aplicação Spring, use as anotações do Spring, que têm mais opções. No Quarkus e no Jakarta EE, use as do CDI.
- **Versões.** O livro usa o CDI 4.0. O Jakarta EE 11 tem o CDI 4.1, e o Jakarta EE 12 ainda está em desenvolvimento (dezembro de 2026). As ideias desta lição não mudaram.

## Documentation Links

- [Jakarta Contexts and Dependency Injection (CDI) — specification page](https://jakarta.ee/specifications/cdi/) — doc
- [Spring Framework Reference — Using JSR 330 Standard Annotations](https://docs.spring.io/spring-framework/reference/core/beans/standard-annotations.html) — doc
- [Spring Framework Reference — Autowiring Collaborators (@Autowired)](https://docs.spring.io/spring-framework/reference/core/beans/annotation-config/autowired.html) — doc
- [Quarkus — Introduction to Contexts and Dependency Injection (Arc)](https://quarkus.io/guides/cdi) — doc
