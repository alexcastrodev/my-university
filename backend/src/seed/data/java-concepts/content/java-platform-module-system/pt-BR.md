---
version: 1.2
updatedAt: 2026-12-24
title: O Java Platform Module System (JPMS)
summary: "Uma classe pública que ninguém de fora consegue usar: é isso que um módulo faz. O que o module-info.java diz, os erros que ele causa, e por que a maioria das aplicações vive bem sem ter um."
---
## Objective

Em Java, `public` quer dizer "todo mundo pode usar". Em uma biblioteca, isso é um problema: classes internas precisam ser `public` para serem usadas entre pacotes, e então qualquer um passa a depender delas.

Um **módulo** resolve isso. Criei uma classe pública, `Tax`, em um pacote interno, e tentei usá-la de outro módulo:

| Onde o programa roda | Resultado |
|---|---|
| Com módulos | Não compila: `package shop.prices.internal is not visible` |
| Sem módulos (classpath) | Funciona, como se nada estivesse errado |

Esta lição mostra como escrever um, e também como entender os erros sobre módulos que aparecem até em projetos que **não têm nenhum**.

## Use Cases

- Publicar uma biblioteca e esconder o que é interno.
- Entender um `InaccessibleObjectException`.
- Montar um Java menor com o [jlink](jlink-custom-runtime-images).

## Deep Dive

Rodei tudo com Java 25.

### O arquivo `module-info.java`

Ele fica na raiz do código. O da biblioteca:

```java
module shop.prices {
    exports shop.prices.api;      // only this package can be seen
}
```

E o de quem a usa:

```java
module shop.app {
    requires shop.prices;         // I need that one
}
```

| Palavra | Quer dizer |
|---|---|
| `requires` | Preciso deste módulo |
| `requires transitive` | Quem me usa também o recebe |
| `exports` | Este pacote pode ser usado de fora |
| `opens` | Este pacote pode ser lido por reflexão |
| `uses` e `provides` | Procuro, ou ofereço, uma implementação |

### O erro vem mais cedo

Tirei a biblioteca e rodei o programa:

| | Quando falha |
|---|---|
| Com módulos | **Antes de começar**: `Module shop.prices not found, required by shop.app` |
| Classpath | Só ao chegar na linha que usa a classe: `NoClassDefFoundError` |

No classpath, isso pode ser horas depois, em produção.

### O `exports` não libera a reflexão

Bibliotecas como o Hibernate e o Jackson leem campos privados. Com um módulo, isso falha:

```text
InaccessibleObjectException: Unable to make field private int shop.prices.api.Prices.secret
accessible: module shop.prices does not "opens shop.prices.api" to module shop.app
```

A mensagem já diz a solução: acrescente `opens shop.prices.api;`. O compilador não avisa sobre isso. Só aparece ao rodar.

### O erro que aparece sem ter módulo

O próprio Java é dividido em módulos: são 69. Então um programa sem nenhum `module-info.java` também recebe esse erro, quando alguma biblioteca antiga tenta ler o interior do JDK:

```text
InaccessibleObjectException: ... module java.base does not "opens java.lang" to unnamed module
```

`unnamed module` é o seu código: tudo o que vem do classpath. A solução certa é **atualizar a biblioteca**. Enquanto isso não é possível, abra a porta à mão:

```bash
java --add-opens java.base/java.lang=ALL-UNNAMED -jar app.jar
```

### Bibliotecas sem módulo

Um jar comum colocado no caminho de módulos vira um **módulo automático**: o nome vem do nome do arquivo, e ele exporta tudo. Funciona para compilar e para rodar, mas o `jlink` não o aceita.

## Trade-offs

- **Uma aplicação não precisa**: o Spring Boot roda no classpath, e a maioria dos projetos é assim. Para separar partes de uma aplicação, veja o [Spring Modulith](/spring-concepts/spring-modulith-application-modules-and-verification).
- **Para uma biblioteca vale a pena**: quem a usa só vê o que você prometeu manter.
- **Dois módulos não podem ter o mesmo pacote**: com bibliotecas antigas, isso acontece e impede o programa de iniciar.
- **Muitos `--add-opens` são uma dívida**: anote o motivo de cada um, e tire quando atualizar.

## Documentation Links

- [Understanding the Module System — Java SE developer guide](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/module-summary.html) — doc
- [JEP 261: Module System](https://openjdk.org/jeps/261) — doc
- [jlink — Java SE Tools Reference](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jlink.html) — doc
