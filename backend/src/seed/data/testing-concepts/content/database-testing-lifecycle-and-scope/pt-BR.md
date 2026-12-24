---
version: 1.1
updatedAt: 2026-12-24
title: "Ciclo de Vida dos Dados de Teste e o que Testar na Camada de Banco de Dados"
summary: Como limpar o banco entre os testes, por que no começo e com truncate, e o que vale a pena testar com um banco real.
---
## Objective

Testes que compartilham um banco podem atrapalhar uns aos outros: um deixa uma linha, e outro falha. Esta lição mostra a forma mais simples de limpar os dados, por que fazer isso **antes** e não depois, e o que vale a pena testar com um banco.

## Use Cases

- Corrigir testes que falham só quando rodam juntos.
- Limpar o banco rapidamente entre os testes.
- Decidir quais consultas merecem um teste.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Limpe no começo

```java
@BeforeEach
void clean() {
  jdbc.execute("truncate customers, address restart identity cascade");
}
```

Por que não no `@AfterEach`? Se você para o teste no debugger, ou se o processo morre, a limpeza não roda, e a **próxima** execução falha. No começo, ela sempre roda. E, quando um teste falha, os dados continuam lá para você olhar.

### `truncate`, não `deleteAll`

Limpei 500 clientes das duas formas:

| Forma | Tempo |
|---|---|
| `customers.deleteAll()` | de 156 a 256 ms |
| `truncate` | cerca de 1 ms |

O `deleteAll` carrega todos os objetos e apaga um por um. O `truncate` também reinicia os ids, e o `cascade` limpa as tabelas que dependem desta.

### Desfazer não devolve os ids

Inseri 3 linhas, desfiz a transação e inseri mais uma. O id dela foi **4**. No PostgreSQL, uma sequence não volta atrás.

Então, nunca escreva um id fixo em um teste:

```java
assertEquals(1L, saved.getId());                  // depende da ordem dos testes
assertEquals(saved, customers.findByEmail(...));  // correto
```

### Cada teste cria o que usa

Um arquivo grande com dados para todos os testes parece prático. Depois de algum tempo, ninguém sabe quem depende de qual linha, e ninguém consegue mudá-lo.

Use funções pequenas com valores padrão: `aCustomer().withCredit("50.00")`. O teste mostra só o que importa para ele (veja `reusing-test-fixtures-and-parameterized-tests`).

### O que testar com um banco

| Caso | Testar? |
|---|---|
| uma consulta com condições, join ou agrupamento | sim |
| uma gravação que envolve várias tabelas | sim, incluindo o erro no meio |
| uma regra de unicidade ou outra regra da tabela | sim, uma vez |
| `findById`, um `save` simples | não: os testes completos já os usam |

A escrita merece mais atenção do que a leitura: uma leitura errada é corrigida na próxima versão, e um dado errado fica.

## Trade-offs

- **Dois testes no mesmo banco ao mesmo tempo se atrapalham.** Rode-os em sequência. Se precisar de mais velocidade, use um banco por processo.
- **Nunca aponte essa limpeza para um banco real.** Com `@ServiceConnection`, o endereço é sempre o do container.
- **Um container novo por classe é mais seguro e muito mais lento.** Um container compartilhado com `truncate` basta.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 10 "Testing the database", Seções 10.3-10.5, pp. 243-254 (book)
- [Testcontainers for Java](https://java.testcontainers.org/) (doc)
- [JUnit 5 User Guide: Parallel Execution](https://junit.org/junit5/docs/current/user-guide/#writing-tests-parallel-execution) (doc)
