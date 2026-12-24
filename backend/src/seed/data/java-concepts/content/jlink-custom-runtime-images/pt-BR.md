---
version: 1.2
updatedAt: 2026-12-24
title: "jlink e jdeps: Imagens de Runtime Customizadas"
summary: "Um Java de 253 MB virou um de 41 MB. Mas o menor passou a mostrar R$ 1,234.50 em vez de R$ 1.234,50, sem nenhum erro. Como usar jdeps e jlink, e o que se perde no caminho."
---
## Objective

O JDK completo tem compilador, ferramentas e 69 módulos. A sua aplicação usa alguns deles. O `jlink` monta um Java **só com o que você precisa**:

| Java | Tamanho |
|---|---|
| JDK completo | 253 MB |
| Vários módulos de um servidor típico, comprimido | 62 MB |
| Só o `java.base` e uma aplicação pequena | 54 MB |
| O mesmo, comprimido | **41 MB** |

Isso tem um custo: o que falta **nem sempre dá erro**. No menor, o preço em reais saiu como `R$ 1,234.50`, com a vírgula e o ponto trocados.

## Use Cases

- Imagens de contêiner menores, que são baixadas mais rápido.
- Entregar um programa a quem não tem o Java instalado.
- Ter menos peças em produção, e menos alertas de segurança.

## Deep Dive

Rodei tudo com Java 25.

### 1. Descubra de quais módulos você precisa

```bash
jdeps --print-module-deps --ignore-missing-deps -q \
      --class-path 'lib/*' --multi-release 25 app.jar
# java.base,java.sql
```

O `jdeps` lê o código compilado e lista os módulos. Ele **não vê** o que é usado por reflexão ou por configuração. Então a lista é um ponto de partida.

### 2. Monte

```bash
jlink --add-modules java.base,java.sql \
      --strip-debug --no-header-files --no-man-pages \
      --compress zip-9 --output my-java

my-java/bin/java -jar app.jar
```

A aplicação continua igual: um jar comum roda nesse Java menor. Você não precisa ter um `module-info.java`.

### 3. Teste: o que falta

Um módulo esquecido dá um erro claro, quando se chega à linha que o usa:

```text
NoClassDefFoundError: java/sql/DriverManager
```

Mas os idiomas ficam em um módulo separado, o `jdk.localedata`, e o `jdeps` não o lista. Sem ele, só resta o inglês, e nada avisa você:

| Java | Preço | Data |
|---|---|---|
| Completo | `R$ 1.234,50` | `quinta-feira, 24 de dezembro` |
| Sem `jdk.localedata` | `R$ 1,234.50` | `Thu, 24 de Dec` |

A solução, levando só o idioma que você usa:

```bash
jlink --add-modules java.base,java.sql,jdk.localedata \
      --include-locales pt \
      --strip-debug --no-header-files --no-man-pages --output my-java
```

Continuou com 54 MB. Com todos os idiomas, vai para 80 MB. Atenção ao código: para o Brasil é `pt`. Com `pt-BR`, o `jlink` responde `No matching locales found`.

### Em um Dockerfile

```dockerfile
FROM eclipse-temurin:25 AS build
RUN jlink --add-modules java.base,java.sql,jdk.localedata --include-locales pt \
    --strip-debug --no-header-files --no-man-pages --compress zip-9 --output /my-java

FROM debian:stable-slim
ENV LANG=C.UTF-8
COPY --from=build /my-java /opt/java
COPY app.jar /app.jar
CMD ["/opt/java/bin/java", "-jar", "/app.jar"]
```

Sem a linha do `LANG`, o que foge do inglês simples é impresso errado: o preço saiu como `R$?1.234,50`.

As duas imagens precisam usar o mesmo tipo de sistema. Um Java montado no Debian não roda no Alpine.

### Com módulos seus

Se a sua aplicação tem um `module-info.java`, ela também pode ir dentro, com `--launcher`. Mas aí **todas** as bibliotecas precisam ser módulos de verdade:

```text
Error: automatic module cannot be used with jlink: old.lib
```

Como quase todo projeto tem uma que não é, o jeito com o jar do lado de fora é o mais comum.

## Trade-offs

- **As atualizações de segurança são com você**: uma versão nova do Java não chega a esta cópia. Monte a imagem de novo de tempos em tempos.
- **Tamanho não é velocidade**: isto diminui o download, não o início da aplicação. Para o início, veja o [cache AOT](project-leyden-aot-cache).
- **Compare com uma imagem JRE pronta**: a `eclipse-temurin:25-jre` já é menor do que o JDK, sem trabalho nenhum. Meça a diferença no seu caso.
- **Teste o que depende de idioma, certificados e drivers**: é onde o que falta se esconde.

## Documentation Links

- [The jlink Command — Java SE 25 Tools Reference](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jlink.html) — doc
- [The jdeps Command — Java SE 25 Tools Reference](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jdeps.html) — doc
- [JEP 282: jlink: The Java Linker](https://openjdk.org/jeps/282) — doc
- [JEP 493: Linking Run-Time Images without JMODs](https://openjdk.org/jeps/493) — doc
- [Creating Runtime and Application Images with jlink — dev.java](https://dev.java/learn/jlink/) — doc
