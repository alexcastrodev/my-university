---
version: 1.2
updatedAt: 2026-12-24
title: "Optional: Uso Correto e os Próprios Avisos da API"
summary: "O usuário existia, e mesmo assim o código criou um convidado: o orElse sempre executa o que está dentro dele. Como usar Optional para dizer que pode não haver resposta, e onde não colocá-lo."
---
## Objective

Um `Optional` é uma caixa que tem um valor, ou nenhum. Ele serve para dizer, no tipo do método, "**pode não haver resposta**". Quem chama é obrigado a pensar nisso.

Ele tem uma armadilha em que todo mundo cai:

```java
user.orElse(createGuest());            // creates the guest ALWAYS
user.orElseGet(() -> createGuest());   // creates it only if there is no user
```

Contei as chamadas, com um usuário que **existia**:

| | Vezes que criou o convidado |
|---|---|
| `orElse(createGuest())` | **1** |
| `orElseGet(() -> createGuest())` | 0 |

Se o `createGuest` grava no banco, haverá um convidado novo a cada acesso. Esta lição mostra como usar bem o `Optional`.

## Use Cases

- Uma busca por id ou e-mail que pode não achar nada.
- Pegar algo dentro de algo dentro de algo, e qualquer um pode não existir.
- O maior de uma lista que pode estar vazia.

## Deep Dive

Rodei tudo com Java 25.

### Por que o `orElse` sempre executa

Não é defeito do `Optional`: o Java calcula os argumentos **antes** de chamar um método. O `orElseGet` recebe uma função, e só a chama se for preciso.

A regra: `orElse` para algo pronto (`"unknown"`, `0`), `orElseGet` para algo que precisa ser criado ou buscado.

### Seguindo um caminho sem `if`

```java
Optional<Customer> found = findByEmail("ana@example.com");

String city = found
        .map(Customer::address)
        .map(Address::city)
        .orElse("unknown");
```

Se algum passo faltar, o resto é pulado, e a resposta é `"unknown"`. Um `map` que devolve `null` também vira vazio.

Se o passo já devolve um `Optional`, use `flatMap`. Senão, você recebe uma caixa dentro de uma caixa.

### Decidindo o que fazer no fim

```java
Customer c = found.orElseThrow(() -> new CustomerNotFound(email));

found.ifPresentOrElse(
        this::sendDiscount,
        () -> log("no customer with this email"));
```

### `isPresent` com `get` não ganha nada

```java
if (found.isPresent()) {          // the same as "if (x != null)"
    use(found.get());
}

found.ifPresent(this::use);       // better
```

E o `get` sozinho é perigoso: em um vazio, ele lança `NoSuchElementException: No value present`. Se você quer a exceção, o `orElseThrow` diz isso no nome.

### Criando

| | Com um valor | Com `null` |
|---|---|---|
| `Optional.of(x)` | Cheio | `NullPointerException` |
| `Optional.ofNullable(x)` | Cheio | Vazio |
| `Optional.empty()` | | Vazio |

### Uma lista de buscas

```java
List<Customer> customers = emails.stream()
        .map(this::findByEmail)
        .flatMap(Optional::stream)
        .toList();
```

Os que não foram encontrados somem da lista.

## Trade-offs

- **Use no retorno de métodos**. Não em campos: ele não é `Serializable`, e recebi `NotSerializableException` ao gravar um.
- **Não em parâmetros**: quem chama precisa embrulhar o valor, e ainda pode passar `null`. Prefira dois métodos.
- **Nunca devolva `null` em um método que devolve `Optional`**: quem chama confia nele, e recebe um `NullPointerException`.
- **Para listas, devolva uma lista vazia**: `Optional<List<X>>` tem dois jeitos de dizer "nada".
- **`OptionalInt` não tem `map`**: ele existe para evitar criar objetos. `IntStream.empty().max()` devolve um vazio, e `sum()` devolve 0.

## Lab

Neste lab você recebe `PreferenceResolver`, uma classe com cinco resoluções de preferências que podem ou não ter valor. Seu trabalho é implementar cada uma com os combinadores de `Optional`, sem as checagens manuais `isPresent()`/`get()`. A ideia central é sentir o que cada combinador expressa e quando um valor padrão é calculado, o que importa muito quando esse padrão é caro.

**O cenário**

Apelido, tema da interface, CEP de um endereço e uma lista de apelidos opcionais: todos podem estar ausentes, e o código precisa lidar com isso sem `null` solto.

- `PreferenceResolver`: os métodos `normalize`, `displayName`, `resolveTheme`, `zipOf`, `presentNicknames` e o opcional `requireNickname`.
- `Address`: um record aninhado com o `zip`.
- `PreferenceResolverTest`: confere os casos presente e ausente de cada método, incluindo se o `Supplier` do tema é chamado ou não.

**O que você vai fazer, passo a passo**

1. **Embrulhar o possivelmente nulo (TODO-00).** Em `normalize`, transforme um apelido que pode ser `null` num `Optional`, tratando `null` como ausente (`Optional.ofNullable`).
2. **Padrões simples e preguiçosos (TODO-01 e TODO-02).** Em `displayName`, devolva o apelido ou o literal `"Guest"`. Em `resolveTheme`, devolva o tema guardado ou o que o `Supplier` produzir, sem nunca chamar o `Supplier` quando já existe um tema. Isso é o que separa um combinador que recebe um `Supplier` de outro que recebe o valor já calculado.
3. **Navegar sem `if` (TODO-03).** Em `zipOf`, extraia o CEP do endereço, ou `"UNKNOWN"` se o endereço estiver ausente, encadeando o mapeamento em vez de testar `isPresent()`.
4. **Coletar só os presentes (TODO-04).** Em `presentNicknames`, filtre os `Optional` vazios de uma `List<Optional<String>>` e junte os valores numa lista, mantendo a ordem original.

**Como saber que terminou**

`mvn test` fica todo verde. Você deve conseguir explicar por que `orElse(valor)` e `orElseGet(supplier)` se comportam diferente quando o valor padrão é caro, e por que `Optional` serve como tipo de retorno mas não como campo ou parâmetro.

**Desafios opcionais**

- **TODO-05:** implemente `requireNickname`, que devolve o apelido quando presente ou lança `NoSuchElementException("nickname required")` quando ausente.

**Pré-requisitos:** sintaxe básica de Java, lambdas e a ideia de ausência de valor com `null`.

**Como rodar:** clone o repositório, entre em `java-concepts/optional-correct-usage` e rode `mvn test` (ou, da raiz, `mvn -pl java-concepts/optional-correct-usage test`). Os métodos lançam `UnsupportedOperationException` até você implementá-los, então os testes vermelhos mostram o que falta.

## Documentation Links

- [Optional — Java SE 25 API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Optional.html) — doc
