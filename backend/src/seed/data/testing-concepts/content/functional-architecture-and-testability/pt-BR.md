---
version: 1.1
updatedAt: 2026-12-24
title: "Arquitetura Funcional: Separando Decisões de Efeitos Colaterais para Testabilidade"
summary: Como separar o código que decide do código que age, para que uma regra de negócio seja testada com muitos casos e sem mocks.
---
## Objective

Um serviço que decide **e** age é difícil de testar: para conferir uma regra de datas, você precisa simular o banco e o e-mail. A solução é separar as duas coisas: uma função decide e devolve o que deve ser feito, e o serviço só faz. Essa ideia é conhecida como "functional core, imperative shell" (núcleo funcional, casca imperativa).

## Use Cases

- Testar uma regra com muitos casos, sem mocks.
- Reduzir um serviço com dezenas de testes difíceis de ler.
- Reutilizar a mesma regra em um job e em um endpoint.

## Deep Dive

Rodei o exemplo com JUnit 6.1.

### A parte que decide

Uma fatura recebe um lembrete a cada sete dias de atraso:

```java
record Reminder(String email, String text) {}

class ReminderRules {
  static Optional<Reminder> decide(Invoice invoice, LocalDate today) {
    long days = ChronoUnit.DAYS.between(invoice.dueDate(), today);
    if (days <= 0 || days % 7 != 0) {
      return Optional.empty();
    }
    return Optional.of(new Reminder(invoice.email(),
        "Invoice %s is %d days late".formatted(invoice.id(), days)));
  }
}
```

Ela não lê o banco, não envia nada e não pergunta a hora. Recebe tudo e devolve a decisão. A mesma entrada dá sempre a mesma saída.

### A parte que age

```java
@Service
class ReminderService {
  private final InvoiceRepository invoices;
  private final Mailer mailer;

  ReminderService(InvoiceRepository invoices, Mailer mailer) {
    this.invoices = invoices;
    this.mailer = mailer;
  }

  void sendAll(LocalDate today) {
    invoices.findUnpaid().stream()
        .flatMap(invoice -> ReminderRules.decide(invoice, today).stream())
        .forEach(reminder -> mailer.send(reminder.email(), reminder.text()));
  }
}
```

Não há regra aqui. Ele busca, pede a decisão e envia.

### Os testes

```java
@ParameterizedTest
@CsvSource({"0, false", "6, false", "7, true", "8, false", "14, true", "-7, false"})
void remindsEverySevenDays(int daysLate, boolean reminds) {
  var dueDate = LocalDate.of(2026, 12, 1);
  var invoice = new Invoice("A1", "ana@example.com", dueDate);

  var reminder = ReminderRules.decide(invoice, dueDate.plusDays(daysLate));

  assertEquals(reminds, reminder.isPresent());
}
```

Seis casos em poucas linhas, sem mock. Com a regra dentro do serviço, cada caso precisaria de um repositório preparado e um `verify`.

O serviço precisa só de um ou dois testes, de preferência com um banco real, para provar que as partes estão ligadas.

### Como separar um serviço que já existe

1. Encontre o `if` que importa e anote o que ele usa.
2. Crie uma função que recebe **esses valores**, e não o repositório.
3. Faça-a devolver o que deve ser feito: um record, um `Optional`, uma lista.
4. O serviço executa o que voltou.

No Java 21 ou mais novo, uma `sealed interface` descreve bem várias decisões possíveis, como `Approve`, `Refuse` e `AskForDocument`, e o `switch` do serviço obriga você a tratar todas.

### Quando a decisão precisa buscar algo no meio

Por exemplo, você só consulta a empresa de crédito se o valor for alto, porque cada consulta é paga. Duas soluções:

- **Divida em duas decisões.** A primeira diz se é preciso consultar. O serviço consulta. A segunda decide com a resposta.
- **Busque tudo antes,** se for barato. A função fica mais simples.

Não passe o repositório para a função. Seria voltar ao início.

## Trade-offs

- **Não serve para tudo.** Um serviço que só salva um formulário não tem regra para separar. Deixe-o como está.
- **Carregar tudo na memória tem um custo.** Para atualizar um milhão de linhas, um `UPDATE` no banco é melhor do que uma função pura.
- **O valor pode mudar entre a decisão e a ação.** Se dois processos agem ao mesmo tempo, proteja a gravação com uma trava ou uma versão (`@Version`).

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 6 "Styles of Unit Testing", Seções 6.3-6.5 "Understanding functional architecture" / "Transitioning to functional architecture and output-based testing" / "Understanding the drawbacks of functional architecture", pp. 128-149 (book)
- [Javadoc: java.util.Optional](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Optional.html) (doc)
