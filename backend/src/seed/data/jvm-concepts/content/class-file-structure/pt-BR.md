---
version: 1.3
updatedAt: 2026-12-24
title: O Formato de Arquivo .class: Header, Constant Pool, Fields e Methods
summary: "Todo arquivo .class começa com os bytes CA FE BA BE. Os da versão, logo depois, explicam o UnsupportedClassVersionError. O que há dentro de um arquivo de classe, e como olhar com o javap."
---
## Objective

O `javac` transforma o seu código em um arquivo `.class`, e é esse arquivo que a JVM lê. Compilei esta classe com Java 25 e olhei os primeiros bytes:

```java
public class Hello {
    static final int LIMIT = 100;
    private String name = "Ana";
    int add(int a, int b) { return a + b; }
    void greet() { System.out.println("Hi, " + name); }
}
```

```text
ca fe ba be 00 00 00 45
```

| Bytes | Quer dizer |
|---|---|
| `ca fe ba be` | "Sou um arquivo de classe". É sempre isso |
| `00 00` | Versão menor |
| `00 45` | Versão maior: 45 em hexadecimal é 69, que é o **Java 25** |

Esta lição mostra o que vem depois disso, e para que serve no dia a dia.

## Use Cases

- Resolver um `UnsupportedClassVersionError`.
- Descobrir para qual versão do Java uma biblioteca foi compilada.
- Ver o que o compilador fez com o seu código.

## Deep Dive

Rodei tudo com Java 25.

### A versão, e o erro mais comum

| Java | Versão no arquivo |
|---|---|
| 8 | 52 |
| 17 | 61 |
| 21 | 65 |
| 25 | 69 |

A regra: número do Java + 44. Quando um arquivo é mais novo do que a JVM que o lê:

```text
UnsupportedClassVersionError: By has been compiled by a more recent version of the Java Runtime
(class file version 70.0), this version of the Java Runtime only recognizes class file versions up to 69.0
```

Subtraia 44 de cada número: o arquivo é do Java 26, e a máquina tem o Java 25. Ou você atualiza o Java da máquina, ou compila com `--release 25`. O contrário funciona: o Java 25 roda arquivos do Java 8.

Se o arquivo está danificado, o erro é outro: `ClassFormatError: Truncated class file`.

### Olhando por dentro

```bash
javap -p -c Hello      # métodos e instruções
javap -v Hello         # tudo, com a versão e as constantes
```

Isto foi o que o `add` virou:

```text
int add(int, int);
     0: iload_1      // põe a na pilha
     1: iload_2      // põe b na pilha
     2: iadd         // soma os dois
     3: ireturn      // devolve o resultado
```

### A tabela de constantes

As instruções não têm nomes nem textos. Elas têm números, que apontam para uma tabela:

```text
#7 = String    #8       // Ana
#8 = Utf8      Ana
#9 = Fieldref  #10.#11  // Hello.name:Ljava/lang/String;
```

Esta classe pequena tem 56 entradas. Cada nome aparece uma vez só, mesmo que seja usado 100 vezes.

### O que mais existe

| Parte | Exemplo |
|---|---|
| Acesso | `public`, `final`, `abstract` |
| Classe de cima e interfaces | `java/lang/Object` |
| Campos | `name`, com o tipo `Ljava/lang/String;` |
| Métodos | `add`, com o tipo `(II)I` |

Os tipos são abreviados: `I` é `int`, `J` é `long`, `Z` é `boolean`, `V` é `void`, `[I` é `int[]`, e `L...;` é um objeto. Então `(II)I` é "recebe dois `int` e devolve um `int`". Você vê isso em mensagens de erro como a do `NoSuchMethodError`.

## Trade-offs

- **`--release` ou `-source` e `-target`**: use `--release`. Ele também impede o uso de métodos que não existiam naquela versão.
- **A versão da biblioteca também conta**: um jar compilado para o Java 25 obriga todos que o usam a ter o Java 25.
- **O arquivo não é segredo**: com o `javap` ou um descompilador, qualquer um lê o seu código e os seus textos. Nunca coloque senhas nele.

## Lab

Neste lab você recebe uma classe minúscula (`Counter`) e duas ferramentas com os corpos ainda **por implementar**. Seu trabalho é fazer os testes passarem lendo, byte a byte, o `.class` que o `javac` gerou e perguntando por reflexão quais flags de acesso o compilador gravou. A ideia central é sentir que um arquivo `.class` não é mágica: é um layout binário rígido (magic number, versão, constant pool, flags, campos, métodos) em que até a diferença entre campo de instância e campo estático é só um bit (`ACC_STATIC`).

**O cenário**

`Counter` tem um campo de instância (`value`, um por objeto) e um estático (`valueInstance`, um por classe). Você vai confirmar nos bytes e nas flags o que isso significa.

- `Counter.java`: a classe com `value`, `valueInstance` e um construtor que atribui os dois. O comentário diz que `value` carrega `ACC_PUBLIC`, mas a declaração ainda não pede isso.
- `ClassFileReader.java`: lê os bytes crus de `Counter.class` (os mesmos que o `javap` interpreta). Tem `readMagicNumber`, `readMajorVersion` e, opcional, `readConstantPoolCount`.
- `FieldFlags.java`: `isPublic` e `isStatic`, que decodificam as flags de um campo por reflexão.
- Os testes (`ClassFileReaderTest`, `FieldFlagsTest`, `CounterTest`) abrem `Counter.class` com `getResourceAsStream` e conferem o resultado.

**O que você vai fazer, passo a passo**

1. **Corrigir a declaração (TODO-00).** Em `Counter.java`, adicione o modificador que dá a `value` a flag `ACC_PUBLIC` prometida no comentário. É o que o `FieldFlagsTest` espera.
2. **Ler o magic number (TODO-01).** Em `ClassFileReader.readMagicNumber`, embrulhe o `InputStream` num `DataInputStream` e leia os 4 primeiros bytes como um `int` (`readInt()`). Todo `.class` começa com `0xCAFEBABE`.
3. **Ler a versão major (TODO-02).** Em `readMajorVersion`, pule o magic number (4 bytes) e a minor version (2 bytes) e leia a major version. Os dois campos de versão são sem sinal, então use `readUnsignedShort()`. O teste espera 65, o número da versão 21 do Java.
4. **Decodificar as flags (TODO-03 e TODO-04).** Em `FieldFlags`, busque o `Field` pelo nome e use `getModifiers()` junto com `Modifier` para responder `isPublic` e `isStatic`. São os mesmos bits do `access_flags` gravado no arquivo.

**Como saber que terminou**

`mvn test` passa. Compile o lab e rode `javap -v -p` em `target/classes/Counter.class` (o comando exato está no README): você deve achar o magic number e a versão no topo, as `flags:` de `value` e `valueInstance` na seção `Fields:` batendo com o que o `FieldFlagsTest` afirma, e a constant pool começando em `#1`, não em `#0`.

**Desafios opcionais**

- **TODO-05:** implemente `readConstantPoolCount()`: pule 8 bytes (magic, minor e major) e leia o `constant_pool_count`. Compare com a indexação a partir de `#1` que você viu no `javap`.

**Pré-requisitos:** sintaxe básica de Java, `InputStream` e `DataInputStream`, noções de reflexão (`Class`, `Field`, `Modifier`).

**Como rodar:** clone o repositório, entre em `jvm-concepts/class-file-structure` e rode `mvn test` (ou, da raiz, `mvn -pl jvm-concepts/class-file-structure test`). Os métodos começam lançando `UnsupportedOperationException("Not implemented yet.")` e os testes vermelhos mostram o que falta.

## Documentation Links

- [The class File Format — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-4.html) — doc
- [4.3. Descriptors and Signatures — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-4.html#jvms-4.3) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [ClassFormatError — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ClassFormatError.html) — doc
- [UnsupportedClassVersionError — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/UnsupportedClassVersionError.html) — doc
