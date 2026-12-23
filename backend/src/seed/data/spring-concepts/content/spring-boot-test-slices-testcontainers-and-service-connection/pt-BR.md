---
version: 1.0
updatedAt: 2026-12-23
title: "Testes no Spring Boot: slices, Testcontainers e @ServiceConnection"
summary: "O que cada tipo de teste do Spring inicia e quanto custa, por que testar no banco real e não no H2, o falso positivo do @DataJpaTest sem flush, e o cache de contexto, que faz a segunda classe levar 9 ms e também compartilha dados entre os testes. Tudo medido."
---
## Objective

Um teste de Spring pode não iniciar nada, iniciar uma parte da aplicação, ou ela inteira. Quanto mais inicia, mais prova e mais custa. O Spring Boot oferece as **slices** (fatias) para o meio do caminho, e o Testcontainers põe no teste um banco de verdade, em vez de uma imitação.

Um teste também precisa dar a mesma resposta todas as vezes. Em 2014, Luo e colegas analisaram 201 correções de testes instáveis em 51 projetos de código aberto. As três causas mais comuns foram esperar por algo assíncrono (45%), concorrência (20%) e dependência da ordem dos testes (12%). A terceira é fácil de criar com o Spring, e este concept mostra como.

As medições são do Spring Boot 4.2.1, Testcontainers 2.0.5 e PostgreSQL 18, com uma aplicação pequena: uma entidade, um repositório, um serviço, um controller.

## Use Cases

- **Testar um controller** (rotas, validação, JSON) sem banco.
- **Testar consultas** no mesmo banco da produção.
- **Alguns testes de ponta a ponta** da aplicação inteira.
- **Acelerar uma suíte lenta** sem apagar testes.

## Deep Dive

### O que cada um inicia

| Teste | Beans | Primeira classe | O que prova |
|---|---|---|---|
| JUnit puro, `new PriceService(...)` | 0 | milissegundos | a regra |
| `@WebMvcTest` | 127 | 0,9 s | a camada web |
| `@DataJpaTest` com H2 | 81 | 0,8 s | o mapeamento, em outro banco |
| `@DataJpaTest` com PostgreSQL | 81 + contêiner | 3,8 s | o mapeamento e as consultas |
| `@SpringBootTest` com PostgreSQL | 239 | 1,3 s | que tudo se encaixa |

Os 3,8 s do terceiro incluem carregar o Testcontainers pela primeira vez. Depois disso, um contêiner do PostgreSQL iniciou em cerca de 1 s.

### A camada web

```java
@WebMvcTest(ProductController.class)
class ProductControllerTest {
    @Autowired MockMvcTester mvc;
    @MockitoBean ProductService service;

    @Test
    void returnsTheName() {
        when(service.name("A1")).thenReturn("Pen");

        assertThat(mvc.get().uri("/products/A1"))
            .hasStatusOk()
            .hasBodyTextEqualTo("Pen");
    }
}
```

Não havia repositório neste contexto. O serviço é substituído com `@MockitoBean`, que tomou o lugar do `@MockBean`, removido no Spring Boot 4. Nessa versão os pacotes também mudaram: `@WebMvcTest` está em `org.springframework.boot.webmvc.test.autoconfigure`, e precisa do `spring-boot-starter-webmvc-test`.

### A camada de dados: use o banco de verdade

```java
@TestConfiguration(proxyBeanMethods = false)
class Containers {
    @Bean
    @ServiceConnection
    PostgreSQLContainer postgres() {
        return new PostgreSQLContainer("postgres:18-alpine");
    }
}

@DataJpaTest
@Import(Containers.class)
class ProductRepositoryTest { ... }
```

`@ServiceConnection` lê o endereço, o usuário e a senha do contêiner e configura o `DataSource`. Nenhuma propriedade é necessária. Use a mesma versão da produção.

Por que não o H2? Este repositório usa um comando do PostgreSQL:

```sql
insert into product(sku, name) values (?, ?)
on conflict (sku) do update set name = excluded.name returning id
```

No PostgreSQL o teste passou. No H2:

```
Syntax error in SQL statement "insert into product(sku, name) values (?, ?) [*]on conflict ..."
```

Este é o caso bom, em que ele falha. O ruim é quando os dois aceitam o comando e fazem coisas diferentes: locks, isolamento, comparação de textos, fusos horários.

### O falso positivo no @DataJpaTest

Cada teste roda em uma transação desfeita no fim. Os dados não vazam: dois testes da mesma classe encontraram 0 linhas cada um. Mas o JPA só envia um `update` ao banco no `flush`, e uma transação que é desfeita pode nunca chegar a ele. Dois produtos ficaram com o mesmo `sku`, que tem uma restrição de unicidade:

| Fim do teste | Resultado |
|---|---|
| nada | **passou** |
| `repository.flush()` | `DataIntegrityViolationException` |

Quando o teste é sobre uma restrição, chame `flush()`. Quando é sobre leitura, chame também `entityManager.clear()`, ou o objeto vem da memória e não do banco.

### O cache de contexto

Iniciar o contexto é a parte cara, então o Spring o guarda entre as classes de teste. Três classes `@SpringBootTest` com a mesma configuração:

| Classe | Tempo | Contexto |
|---|---|---|
| 1ª | 1.298 ms | novo |
| 2ª | 9 ms | o mesmo |
| 3ª | 8 ms | o mesmo |

Outras três, cada uma substituindo um bean diferente com `@MockitoBean`:

| Classe | Tempo | Contexto |
|---|---|---|
| 1ª | 1.198 ms | novo |
| 2ª | 1.113 ms | novo |
| 3ª | 1.202 ms | novo |

A chave do cache é a configuração inteira: anotações, propriedades, perfis, mocks. Cada variação é mais uma aplicação iniciando, e aqui também mais um banco: a suíte iniciou 5 contêineres para 5 contextos. Em uma aplicação real, com 15 segundos por contexto, 20 variações são 5 minutos.

O que fazer: uma classe base ou uma única anotação com a configuração comum, e mocks só nas slices.

```java
@SpringBootTest
@AutoConfigureMockMvc
@Import(Containers.class)
abstract class IntegrationTest {}
```

Para ver o que está acontecendo, ligue `logging.level.org.springframework.test.context.cache=DEBUG`. E evite `@DirtiesContext`: ele joga o contexto fora, e a próxima classe paga por um novo.

### Um contexto compartilhado é estado compartilhado

O outro lado do cache: as três classes rápidas inseriram um produto cada uma, e contaram.

```
classe 1: linhas=1
classe 2: linhas=2
classe 3: linhas=3
```

`@SpringBootTest` não desfaz nada sozinho. Um `assertThat(count).isEqualTo(1)` passa sozinho e falha na suíte, ou passa até alguém criar mais uma classe. É a terceira causa do paper, e nela 74% das correções foram limpar o estado compartilhado. Limpe no **início** de cada teste, o que funciona mesmo que o anterior tenha sido interrompido:

```java
@BeforeEach
void clean() { jdbc.sql("truncate table product restart identity cascade").update(); }
```

Pôr `@Transactional` no teste também desfaz os dados, mas só quando o teste e o código rodam na mesma thread. Com `webEnvironment = RANDOM_PORT`, o servidor usa outra, e os commits dele ficam.

### Esperar sem dormir

Para a primeira causa, a correção não é um `Thread.sleep` maior. É esperar pela condição, com um limite:

```java
await().atMost(Duration.ofSeconds(5))
       .untilAsserted(() -> assertThat(orders.findById(id)).isPresent());
```

O `Awaitility` vem com o `spring-boot-starter-test`. Ele termina assim que a condição é verdadeira, e falha com uma mensagem clara.

## Trade-offs

- **Quantos de cada.** Muitos testes puros para as regras, slices para o que depende do framework, e poucos completos para os caminhos principais. Se a regra só pode ser testada com o Spring, ela provavelmente está no lugar errado.
- **Um mock diz aquilo em que você acredita.** O teste do controller acima passa mesmo que o serviço nunca devolva "Pen". Pelo menos um teste precisa atravessar todas as camadas.
- **O Testcontainers precisa do Docker**, na máquina e no CI. Em troca, o ambiente de teste está no código e é o mesmo para todos.
- **Reaproveitar o contêiner entre execuções** (`withReuse(true)`) poupa a inicialização durante o desenvolvimento, e traz de volta o estado compartilhado. Não use no CI:
  ```java
  new PostgreSQLContainer("postgres:18-alpine").withReuse(true)
  ```
- **Rodar de novo um teste instável o esconde.** No estudo, 24% das correções mudaram o código da aplicação, e quase todas essas corrigiram um bug real. Investigue antes de marcá-lo como instável.

## Documentation Links

- [An Empirical Analysis of Flaky Tests (Luo et al., FSE 2014)](https://doi.org/10.1145/2635868.2635920) - paper
- [Spring Boot Reference: Testing Spring Boot Applications](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) - doc
- [Spring Boot Reference: Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html) - doc
- [Spring Framework Reference: Context Caching](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html) - doc
- [Testcontainers for Java: Postgres Module](https://java.testcontainers.org/modules/databases/postgres/) - doc
