---
version: 1.0
updatedAt: 2026-12-23
title: "Imagem nativa e cache AOT no Spring Boot"
summary: "Três formas de iniciar mais rápido, medidas na mesma aplicação: cache AOT (1,9 s para 0,8 s), cache com Spring AOT (0,65 s) e imagem nativa (0,14 s e 174 MB, com 152 s de build). E o que cada uma quebra sem avisar: o cache ignorado, o bean condicional que não nasce, a classe que não existe."
---
## Objective

Uma aplicação Spring Boot gasta os primeiros segundos fazendo o mesmo trabalho em toda inicialização: carregar milhares de classes, decidir quais autoconfigurações valem, criar os beans. O resultado é sempre o mesmo, então dá para fazer isso **antes**, uma vez.

Há três níveis, cada um com um preço maior: um cache da JVM (**cache AOT**), o mesmo cache com o contexto do Spring preparado no build, e uma **imagem nativa**, sem JVM. Wimmer e outros descreveram a última em 2019, partindo de uma suposição que explica todos os seus limites: as classes conhecidas no build são as únicas que vão existir.

Este concept mede os três na mesma aplicação (web, JPA, Actuator, H2) com o Spring Boot 4.2.1 e o Java 25.

## Use Cases

- **Escalar com o tráfego**, quando uma réplica nova precisa responder rápido.
- **Funções e jobs** que iniciam, trabalham alguns segundos e terminam.
- **Reduzir memória** quando há muitos serviços pequenos.

## Deep Dive

### Os números

Tempo do comando até a primeira resposta de um endpoint que grava e lê no banco:

| Forma | Primeira resposta | Memória (RSS) | A mais no build |
|---|---|---|---|
| `java -jar` | 1,9 s | 420 MB | |
| cache AOT | 0,8 a 0,9 s | 440 MB | uma execução, arquivo de 110 MB |
| cache AOT + Spring AOT | 0,65 s | 390 MB | o mesmo, mais uma etapa |
| imagem nativa | **0,14 a 0,17 s** | **174 MB** | **152 s e 10,6 GB de memória** |

As duas primeiras linhas rodam exatamente o mesmo programa. O ganho de quase três vezes na terceira vem sem abrir mão da JVM. A quarta é outra troca.

### Nível 1: cache AOT

O Java 24 em diante guarda as classes já carregadas e ligadas. O Java 25 faz isso com uma opção. Antes, extraia o jar, porque o cache não funciona com jars dentro de um jar:

```bash
java -Djarmode=tools -jar app.jar extract --destination app
java -XX:AOTCacheOutput=app.aot -Dspring.context.exit=onRefresh -jar app/app.jar
java -XX:AOTCache=app.aot -jar app/app.jar
```

A segunda linha é o treino: a aplicação inicia, `spring.context.exit=onRefresh` a encerra quando o contexto está pronto, e o arquivo é gravado. Em um contêiner:

```dockerfile
FROM eclipse-temurin:25-jre
WORKDIR /app
COPY app/ ./
RUN java -XX:AOTCacheOutput=app.aot -Dspring.context.exit=onRefresh -jar app.jar
ENTRYPOINT ["java", "-XX:AOTCache=app.aot", "-jar", "app.jar"]
```

O treino roda no build, então **não pode depender do banco de produção**. Se o contexto se conecta a algo ao iniciar, dê a ele um perfil de treino.

O cache só vale para a mesma JVM e os mesmos jars. Com outros, a JVM avisa e o ignora:

```
[warning][aot] This file is not the one used while building the AOT cache: ... size has changed
[error  ][aot] shared class paths mismatch
```

A aplicação sobe, devagar, e ninguém percebe. Gere o cache na mesma imagem que vai rodá-lo, e acompanhe o tempo de inicialização.

### Nível 2: Spring AOT

O Spring também pode decidir no build quais beans existem, e gerar o código que os cria. O goal `process-aot` do plugin faz isso, e `-Dspring.aot.enabled=true` o usa.

O preço é que a decisão **é tomada no build**. Um bean com `@ConditionalOnProperty("feature.x")`, e a aplicação iniciada com `--feature.x=true`:

| Execução | O bean foi criado? |
|---|---|
| normal | sim |
| `spring.aot.enabled=true` | **não** |

Nenhum erro. Condições e perfis que mudam os beans têm de ser definidos no build. Valores que os beans só leem (endereços, senhas, limites) continuam podendo mudar.

### Nível 3: imagem nativa

```bash
./mvnw -Pnative native:compile
./target/app
```

O resultado é um executável de 174 MB, sem JVM. O que não era alcançável no build não existe. A aplicação tinha um endpoint que carrega uma classe pelo nome:

```
GET /reflect?c=x.Plugin
java.lang.ClassNotFoundException: x.Plugin
```

A classe está no projeto, e nada a usa diretamente. O Spring registra o que conhece (controllers, entidades, JSON), e a maioria das bibliotecas conhecidas vem com a sua configuração. Para o resto:

```java
@Configuration
@ImportRuntimeHints(PluginHints.class)
class PluginConfig { }

class PluginHints implements RuntimeHintsRegistrar {
    @Override
    public void registerHints(RuntimeHints hints, ClassLoader loader) {
        hints.reflection().registerType(Plugin.class, MemberCategory.INVOKE_DECLARED_CONSTRUCTORS);
    }
}
```

Esses erros só aparecem **ao rodar aquele caminho**. Testes na JVM não os encontram. Rode os testes no modo nativo (`-PnativeTest`), pelo menos antes de cada versão.

### O que escolher

1. O tempo de inicialização é um problema? Se a aplicação inicia uma vez por semana, pare aqui.
2. Use o cache AOT. É o mesmo programa, com as mesmas ferramentas, e são poucas linhas no Dockerfile.
3. Acrescente o Spring AOT se nenhuma condição muda entre os ambientes.
4. Vá para a imagem nativa se precisa iniciar em milissegundos ou se a memória é o que limita você, e se aceita o preço abaixo.

## Trade-offs

- **O build nativo é lento e pesado.** Dois minutos e meio e mais de 10 GB para uma aplicação pequena. Não cabe em qualquer máquina de CI, e ninguém espera isso a cada mudança: desenvolva na JVM.
- **O JIT continua importando.** A JVM otimiza com o que observa durante a execução. Em um processo longo sob carga, ela pode responder mais rápido do que a imagem nativa. Meça com o seu tráfego, e não só a inicialização.
- **As ferramentas mudam.** Agentes Java não funcionam na imagem nativa, e o diagnóstico é outro. Confirme antes que o seu monitoramento a suporta.
- **Menos memória nem sempre vem junto.** O cache AOT não a reduziu (440 contra 420 MB). Quem quer menos memória deve olhar primeiro o tamanho do heap e dos pools.

## Documentation Links

- [Initialize Once, Start Fast: Application Initialization at Build Time (Wimmer et al., OOPSLA 2019)](https://doi.org/10.1145/3360610) - paper
- [Spring Boot Reference: AOT Cache](https://docs.spring.io/spring-boot/reference/packaging/aot-cache.html) - doc
- [Spring Boot Reference: GraalVM Native Images](https://docs.spring.io/spring-boot/reference/packaging/native-image/index.html) - doc
- [JEP 514: Ahead-of-Time Command-Line Ergonomics](https://openjdk.org/jeps/514) - doc
