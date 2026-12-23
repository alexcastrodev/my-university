---
version: 1.0
updatedAt: 2026-12-23
title: "Spring AOP: proxies, aspectos e auto-invocação"
summary: "Como o Spring envolve um bean em um proxy para aplicar @Transactional, @Cacheable e os seus próprios aspectos, quais chamadas o proxy intercepta e por que uma chamada por this, um método private ou um método final passa sem o aspecto e sem nenhum erro."
---
## Objective

Medição de tempo, checagem de segurança, transação e cache são necessários em muitos métodos, e nenhum deles é o assunto desses métodos. Kiczales e seus colegas do Xerox PARC deram nome ao problema em 1997: algumas decisões de projeto **atravessam** (*cross-cut*) a funcionalidade básica, e escrevê-las no meio do código produz código *emaranhado*. O exemplo deles era um componente de um sistema de reconhecimento óptico de caracteres. A versão limpa tinha 768 linhas, e a versão com as otimizações misturadas tinha 35.213.

A programação orientada a aspectos leva essa decisão para um lugar só, o **aspecto**, e declara onde ela se aplica. O Spring implementa isso com **proxies**: o bean que você injeta não é o seu objeto, é um invólucro que executa o advice e depois chama o seu objeto. `@Transactional`, `@Async`, `@Cacheable`, `@Retryable` e o `@PreAuthorize` do Spring Security funcionam assim por padrão, e por isso têm todos o mesmo ponto cego. Uma chamada que não passa pelo invólucro não recebe advice, sem erro e sem aviso.

Este concept mostra como o proxy é montado, quais chamadas ele intercepta e quais ele perde. Todas as saídas foram produzidas com Spring Boot 4.2.1 no JDK 25.

## Use Cases

- **Explicar por que uma anotação "não faz nada".** A maioria dos relatos de `@Transactional` ou `@Cacheable` ignorado é uma chamada que nunca chegou ao proxy.
- **Medir ou auditar muitos métodos** sem editar cada um.
- **Aplicar uma regra da empresa**, como "todo método marcado com `@Audited` deixa um registro", em uma única classe testada.
- **Ler um stack trace** que traz `$$SpringCGLIB$$` e `ReflectiveMethodInvocation` entre dois métodos seus.

## Deep Dive

### Um aspecto, e o vocabulário

```java
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface Timed {}

@Aspect
@Component
class TimingAspect {

    @Around("@annotation(com.example.Timed)")
    Object time(ProceedingJoinPoint call) throws Throwable {
        long start = System.nanoTime();
        try {
            return call.proceed();
        } finally {
            log.info("{} took {} us", call.getSignature().toShortString(),
                (System.nanoTime() - start) / 1_000);
        }
    }
}
```

- O **advice** é o código que roda: o método `time`.
- O **pointcut** diz onde: qualquer método anotado com `@Timed`.
- O **join point** é uma interceptação concreta. No Spring AOP é sempre a execução de um método de um bean do Spring.

No Spring Boot 4 a dependência é `spring-boot-starter-aspectj`. Além de `@Around` existem `@Before`, `@AfterReturning`, `@AfterThrowing` e `@After`. Prefira o mais fraco que resolva, porque um advice `@Around` controla a chamada por completo. Este aqui esquece de chamar `proceed()`:

```java
@Around("@annotation(com.example.Forgetful)")
Object broken(ProceedingJoinPoint call) { return null; }
```

Quem chamou recebe `null`, e o corpo do método real nunca roda.

### O que você injeta é um invólucro

```java
System.out.println(reports.getClass().getSimpleName());
System.out.println(AopUtils.getTargetClass(reports).getSimpleName());
```

```
Reports$$SpringCGLIB$$1
Reports
```

O Spring encontrou um advice que casa com um método de `Reports` e colocou um proxy no contêiner no lugar do objeto. Um bean sem nenhum advice correspondente fica como está: `plain.getClass()` imprime só `Plain`.

Há dois tipos de proxy:

| | CGLIB | Proxy dinâmico do JDK |
|---|---|---|
| Como | gera uma subclasse da sua classe | gera uma classe que implementa as suas interfaces |
| Nome de classe visto | `GreeterImpl$$SpringCGLIB$$0` | `$Proxy43` |
| Injetar pela classe concreta | funciona | falha, ele não é um `GreeterImpl` |
| Usado quando | padrão no Spring Boot | `spring.aop.proxy-target-class=false` e o bean tem interface |

### Quais chamadas são interceptadas

Dois aspectos, `outer` (`@Order(1)`) e `inner` (`@Order(2)`), foram aplicados aos métodos `@Timed`, e cada tipo de chamada foi testado:

| Chamada | Resultado |
|---|---|
| a partir de outro bean | `outer> inner> build <inner <outer` |
| `this.build()` dentro da mesma classe | `build` |
| a partir do `@PostConstruct` do próprio bean | `build` |
| método `private` | `priv` |
| método `static` | `st` |
| método `final` | roda, no objeto errado (veja abaixo) |
| método package-private, mesmo pacote | `outer> inner> pkg <inner <outer` |

A regra por trás da tabela: o proxy é uma subclasse que guarda uma referência ao seu objeto real. Uma chamada pelo proxy executa o advice e é repassada ao objeto real. Dali em diante, `this` é o objeto real, e ele não sabe nada sobre o proxy.

A ordem dos aspectos é a de camadas aninhadas: o menor valor de `@Order` entra primeiro e sai por último.

### A armadilha do método final

O CGLIB não consegue sobrescrever um método `final`, então a chamada roda direto **na instância do proxy**. O Spring cria essa instância sem executar o seu construtor, e por isso os campos dela estão vazios:

```java
@Timed
public final void fin() { log.add("fin self=" + self); }
```

```
fin self=null
```

`self` é um campo injetado, preenchido no objeto real. O resultado é uma `NullPointerException` em uma classe cuja injeção está correta. Em Kotlin, classes e métodos são `final` por padrão, e é por isso que existe o plugin de compilador `kotlin-spring`.

### Corrigindo a auto-invocação

Em ordem de preferência:

**1. Mova o método para outro bean.** A chamada passa a atravessar um proxy. Muitas vezes isso revela que a classe tinha duas responsabilidades.

```java
@Service
class Split {
    private final Reports reports;
    Split(Reports reports) { this.reports = reports; }
    void go() { reports.build(); }          // interceptada
}
```

**2. Use a API programática**, quando houver uma. Para transações é o `TransactionTemplate`, e não existe proxy para ser perdido.

**3. Injete o bean nele mesmo.** Funciona, e precisa de `@Lazy` para quebrar o ciclo. Deixe um comentário, porque quem ler depois vai querer "simplificar".

```java
@Autowired @Lazy Reports self;
public void viaSelf() { self.build(); }     // interceptada
```

**4. Faça weaving com AspectJ**, em tempo de compilação ou de carga. O advice vai para dentro do bytecode, então `this.build()` também é interceptada. O custo é um plugin de build ou um agente Java.

## Trade-offs

- **Um lugar só para mudar, mais um lugar para olhar.** O método deixa de mostrar tudo o que acontece quando é chamado. Uma anotação explícita como `@Timed` deixa uma pista no código. Um pointcut como `execution(* com.example..*Service.*(..))` não deixa nenhuma, e para de casar quando alguém renomeia um pacote.
- **A falha é silenciosa.** Uma chamada perdida compila, roda e devolve o valor certo. Cubra com um teste que verifique o efeito (a linha sofreu rollback, o cache foi usado), e não a presença da anotação.
- **Aspectos se compõem, e a ordem importa.** Um retry precisa ficar por fora da transação para ganhar uma nova a cada tentativa. Sem `@Order`, a ordem entre dois aspectos é indefinida.
- **Não serve para regra de negócio.** Aspectos combinam com preocupações técnicas que valem igualmente para muitos métodos. Se o advice precisa conhecer um método específico, uma chamada normal é mais clara:
  ```java
  audit.record(order);   // visível, pesquisável, testável
  ```
- **Proxies cobrem só beans do Spring.** Um objeto criado com `new`, como uma entidade JPA, nunca recebe advice do Spring AOP.

## Documentation Links

- [Aspect-Oriented Programming (Kiczales et al., ECOOP 1997)](https://doi.org/10.1007/BFb0053381) - paper
- [Spring Framework Reference: Proxying Mechanisms](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html) - doc
- [Spring Framework Reference: Aspect Oriented Programming with Spring](https://docs.spring.io/spring-framework/reference/core/aop.html) - doc
- [Spring Framework Reference: Declaring Advice](https://docs.spring.io/spring-framework/reference/core/aop/ataspectj/advice.html) - doc
