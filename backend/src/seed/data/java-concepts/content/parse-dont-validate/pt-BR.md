---
version: 1.0
updatedAt: 2026-12-23
title: "Interprete, não valide: tipos que só existem se forem válidos"
summary: "Conferir o dado uma vez, na entrada, e transformá-lo em um tipo que não pode ser inválido. Com records e tipos selados, o compilador recusa quem esqueceu de conferir."
---
## Objective

Conferir o dado uma vez, na entrada, e transformá-lo em um tipo que **só pode existir se for válido**. Dali em diante ninguém precisa conferir de novo, e o compilador recusa quem esqueceu. Alexis King resumiu a ideia em 2019: *parse, don't validate* (interprete, não valide).

## Use Cases

- O mesmo `if (email == null || !email.contains("@"))` aparece em cinco lugares.
- Dois parâmetros do tipo `String` foram trocados em uma chamada, e o compilador aceitou.
- Um objeto com cinco campos opcionais permite combinações que não fazem sentido.

## Deep Dive

### Validar esquece, interpretar lembra

```java
void register(String email) {
    if (!isValid(email)) throw new IllegalArgumentException();   // valida
    save(email);                                                 // e continua sendo String
}
```

`save` recebe uma `String`. Ele não sabe que ela foi conferida, então ou confere de novo, ou confia. A informação foi descoberta e jogada fora.

```java
public record Email(String value) {
    public Email {
        value = value.strip().toLowerCase(Locale.ROOT);
        if (!value.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
            throw new IllegalArgumentException("invalid e-mail: " + value);
    }
}

void save(Email email) { ... }       // impossível chamar com um inválido
```

O construtor compacto do `record` é a única porta. Como ele também normaliza, duas formas de escrever viram o mesmo valor:

```java
new Email("  Ana@Example.COM ").equals(new Email("ana@example.com"))   // true
```

### A troca de parâmetros some

```java
void transfer(String from, String to, long amount)              // transfer(to, from, 10) compila
void transfer(AccountId from, AccountId to, Money amount)       // Money no lugar errado, não
```

`from` e `to` ainda têm o mesmo tipo. Para esses, use nomes: um `record Transfer(AccountId from, AccountId to, Money amount)`.

### Fazendo o impossível não ser representável

Um contato precisa de um e-mail, um telefone, ou os dois. Com campos opcionais:

```java
record Contact(Email email, String phone) { }     // e os dois nulos?
```

São quatro combinações, e uma é inválida. Com um tipo selado, só existem as três:

```java
sealed interface Contact {
    record ByEmail(Email email) implements Contact { }
    record ByPhone(String number) implements Contact { }
    record Both(Email email, String number) implements Contact { }
}

static String send(Contact c) {
    return switch (c) {
        case Contact.ByEmail(var email) -> "mail " + email.value();
        case Contact.ByPhone(var number) -> "sms " + number;
        case Contact.Both(var email, var number) -> "mail " + email.value() + " and sms " + number;
    };
}
```

Não há `default` nem conferência de nulo. Se alguém cria uma quarta forma, este `switch` para de compilar, que é o que queremos (veja `records-and-sealed-types`).

O mesmo vale para estados. Um pedido com `status`, `paidAt` e `cancelReason` permite um pago sem data. `Open`, `Paid(Instant at)` e `Cancelled(String reason)` não permitem.

### A lista que nunca está vazia

```java
public record NonEmpty<T>(T first, List<T> rest) {
    public static <T> Optional<NonEmpty<T>> of(List<T> list) {
        return list.isEmpty() ? Optional.empty()
            : Optional.of(new NonEmpty<>(list.getFirst(), list.subList(1, list.size())));
    }
}
```

O caso da lista vazia é decidido uma vez, onde dá para responder algo útil ao usuário. A função que calcula o maior item não precisa devolver `Optional` nem lançar exceção.

### Onde fazer isso

Nas bordas: o controller, o consumidor de mensagens, a leitura de um arquivo, a configuração. Do lado de fora, `String` e JSON. Do lado de dentro, só tipos que dizem algo.

```java
record RegisterRequest(@NotBlank String email, @NotBlank String name) { }   // fora

registration.register(new Email(request.email()), new Name(request.name()));   // dentro
```

O Bean Validation continua útil para devolver **todos** os erros de um formulário de uma vez. O construtor para no primeiro, e é a garantia.

### O que isso não cobre

"O e-mail existe" e "o e-mail não está em uso" não são propriedades do texto. Dependem do mundo e mudam depois. `Email` garante o formato, e nada mais. A unicidade é assunto do banco.

## Trade-offs

- **Mais tipos.** Faça para o que tem regra ou circula muito: identificadores, dinheiro, e-mail. Uma `Description` que aceita qualquer texto não ganha nada.
- **Conversões com frameworks.** O JPA precisa de um `AttributeConverter`, e o Jackson, de `@JsonValue`. Faz-se uma vez por tipo.
- **Dados antigos podem quebrar a leitura.** Se uma regra ficou mais rígida, o banco tem valores que não passam mais. Trate isso na leitura, ou corrija os dados antes.
- **Cuidado com regra rígida demais.** Uma expressão que recusa nomes com apóstrofo ou domínios novos perde clientes. Na dúvida, confira pouco.
- **Cada objeto custa memória.** Importa em arrays com milhões, e raramente em uma aplicação web.

## Documentation Links

- [Alexis King, "Parse, don't validate"](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/) - doc
- [Java SE 25: Record Classes](https://docs.oracle.com/en/java/javase/25/language/records.html) - doc
- [Java SE 25: Sealed Classes and Interfaces](https://docs.oracle.com/en/java/javase/25/language/sealed-classes-and-interfaces.html) - doc
