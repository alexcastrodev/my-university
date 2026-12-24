---
version: 1.1
updatedAt: 2026-12-24
title: "Dependências Gerenciadas vs. Não Gerenciadas em Testes de Integração"
summary: Como decidir quais dependências são reais em um teste e um erro que passou com um repositório com mock e apareceu com um banco real.
---
## Objective

A sua aplicação fala com um banco, com um servidor de e-mail, com outras empresas. Em um teste, quais deles devem ser reais? A resposta está em uma pergunta: **alguém fora da sua aplicação vê essa comunicação?** Esta lição mostra como responder, com um erro que só o banco real revelou.

## Use Cases

- Decidir se um teste usa o PostgreSQL ou um repositório com mock.
- Testar o envio de uma mensagem para uma fila.
- Lidar com um banco que outro time também lê.

## Deep Dive

### Dois grupos

| | Só seu | Visto por outros |
|---|---|---|
| Nome no livro do Khorikov | managed (gerenciada) | unmanaged (não gerenciada) |
| Exemplos | o banco da aplicação, o cache dela | e-mail, pagamento, fila lida por outro time |
| O que importa | os dados no fim | a mensagem que saiu |
| No teste | **real**, em um container | **substituto**, e confira o que foi enviado |

Você pode mudar as tabelas e as consultas do seu banco, e ninguém percebe. Um teste não deve quebrar por causa disso: verifique o que ficou salvo.

Uma mensagem para outra empresa é uma promessa. Mudar um campo quebra o sistema dela. É isso que o teste precisa proteger.

### O que um repositório com mock não vê

```java
class SignUp {
  private final Users users;

  SignUp(Users users) {
    this.users = users;
  }

  void run(String email) {
    if (users.exists(email)) {
      throw new IllegalStateException("already registered");
    }
    users.save(email.toLowerCase());
  }
}
```

Há um erro: ele procura com o texto original e salva em minúsculas. Cadastrei `Ana@x.com` e depois `ANA@x.com`:

| Teste | Resultado |
|---|---|
| com `mock(Users.class)` | **passa** |
| com um banco real | falha: `DuplicateKeyException` |

O mock responde `false` ao `exists`, seja qual for o texto. A chave única, a transação, o tipo da coluna e o SQL só existem no banco real.

### Para um banco real, use o Testcontainers

```java
@Container
@ServiceConnection
static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17");
```

Use a mesma versão da produção. O H2 é outro banco, com outras regras.

### Para sistemas externos

- **HTTP:** um servidor falso, como o WireMock (veja `testing-http-clients-with-wiremock`). Ele verifica o JSON real.
- **Fila:** o Kafka ou o RabbitMQ em um container serve para testar a conexão. O conteúdo da mensagem é o que você compara, campo por campo.
- **E-mail:** uma interface sua com um mock, ou um servidor SMTP falso.

### Quando um banco é os dois

Se outro sistema lê a tabela `orders`, essa tabela é um contrato público, como uma API. Teste as colunas e os formatos dela como você testaria uma mensagem. As outras tabelas continuam sendo só suas.

Uma solução melhor, quando possível, é dar uma view ou uma API ao outro time e ficar livre para mudar as tabelas.

## Trade-offs

- **Testes com um container demoram mais para começar.** Compartilhe um container entre as classes e deixe as regras para testes sem banco.
- **Se você não pode usar o banco real, não finja com mocks.** Eles só repetiriam o que o código faz. Teste as regras, e as consultas à mão.
- **Um substituto pode ficar velho.** De vez em quando, rode alguns testes contra o ambiente de testes da outra empresa.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020), Capítulo 8 "Why Integration Testing?", "Which Out-of-Process Dependencies to Test Directly", pp. 190-193 (book)
