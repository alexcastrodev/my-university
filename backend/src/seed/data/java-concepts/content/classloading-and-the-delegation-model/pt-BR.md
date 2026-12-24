---
version: 1.2
updatedAt: 2026-12-24
title: "Classloading: O Modelo de Delegação e Class Loaders Customizados"
summary: "A mensagem era Cannot cast Plugin to Plugin. Como o Java encontra e carrega uma classe, por que a mesma classe pode existir duas vezes, e como distinguir ClassNotFoundException de NoClassDefFoundError."
---
## Objective

O Java não carrega todas as classes no começo. Ele carrega cada uma **quando ela é usada pela primeira vez**, e quem faz isso é um **class loader**. Normalmente você não percebe. Até que aparece uma mensagem como esta:

```text
ClassCastException: Cannot cast Plugin to Plugin
```

Esta lição explica como uma classe chega à memória, e os três erros que vêm daí.

## Use Cases

- Entender `NoClassDefFoundError` e `ClassNotFoundException`.
- Descobrir por que uma classe "não é igual a ela mesma".
- Descobrir por que a memória cresce a cada redeploy ou plugin carregado.

## Deep Dive

Rodei tudo com Java 25.

### Quem carrega o quê

Há três loaders. Cada um pergunta ao de cima **antes** de procurar ele mesmo:

```mermaid
flowchart TD
    A["Application: seu código e bibliotecas"] -->|pergunta antes| P["Platform: outros módulos do JDK, como java.sql"]
    P -->|pergunta antes| B["Bootstrap: java.base, como String"]
```

É por isso que ninguém consegue colocar uma `String` falsa no seu programa: a pergunta sempre chega ao topo primeiro. Tentei criar uma classe no pacote `java.lang`, e recebi `Prohibited package name: java.lang`.

### Quando o bloco `static` roda

Só no primeiro uso de verdade, e uma vez:

| Código | O `static { }` rodou? |
|---|---|
| Ler uma constante: `static final int X = 5` | Não: o compilador já copiou o 5 |
| `Lazy.class` | Não |
| Ler um campo estático comum | **Sim** |

### Os dois erros parecidos

| | `ClassNotFoundException` | `NoClassDefFoundError` |
|---|---|---|
| Quem pediu | O seu código, pelo nome: `Class.forName("...")` | O próprio Java, ao chegar em uma linha que usa a classe |
| Causa comum | Nome errado, ou driver faltando | Estava lá ao compilar, e não está ao rodar |

### `NoClassDefFoundError` com a classe presente

Há uma segunda causa, que engana muita gente:

```java
class Settings {
    static final String URL = load();       // runs at the first use

    static String load() {
        throw new IllegalStateException("no config");
    }
}
```

| Uso | Erro |
|---|---|
| 1º | `ExceptionInInitializerError`, causado por `no config` |
| 2º em diante | `NoClassDefFoundError: Could not initialize class Settings` |

A classe está lá. O que falhou foi o `static` dela, e o Java não tenta de novo. **Procure o primeiro erro no log**: ele tem a causa de verdade.

### A mesma classe, duas vezes

Para o Java, uma classe é o nome dela **mais o loader dela**. Carreguei o mesmo arquivo com dois loaders:

```java
var one = new URLClassLoader(urls).loadClass("Plugin");
var two = new URLClassLoader(urls).loadClass("Plugin");

one == two;                                   // false
two.cast(one.getConstructor().newInstance());  // Cannot cast Plugin to Plugin
```

São duas classes diferentes, cada uma com os seus próprios campos `static`. Acontece em servidores de aplicação, sistemas de plugins e ferramentas que recarregam código. A solução é ter o tipo compartilhado carregado uma vez só, por um loader acima dos dois.

### O vazamento: um objeto segura tudo

Cada objeto conhece a sua classe, a classe conhece o seu loader, e o loader conhece todas as classes que carregou. Carreguei um plugin com 5 MB de dados estáticos, 20 vezes, e fechei os loaders:

| Guardei | Loaders na memória | Memória |
|---|---|---|
| Nada | 0 | 14 MB |
| Um objeto pequeno de cada | **20** | **120 MB** |

Os suspeitos de sempre são um `ThreadLocal`, uma thread que nunca acabou, ou um listener que não foi removido.

## Trade-offs

- **Você quase nunca precisa escrever um**: o `URLClassLoader` já carrega jars, e o `ServiceLoader` encontra implementações.
- **Carregar um plugin é rodar código de outra pessoa**: ele pode fazer tudo o que o seu programa pode. Um class loader não é uma barreira de segurança.
- **Trabalho pesado em um `static` é um risco**: se falhar, a classe fica perdida até o programa reiniciar. Prefira fazê-lo em um objeto, onde o erro pode ser tratado.

## Documentation Links

- [The Java Virtual Machine Specification — Chapter 5: Loading, Linking, and Initializing](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-5.html) — doc
- [ClassLoader — Java SE 25 API Documentation](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ClassLoader.html) — doc
