---
version: 1.0
updatedAt: 2026-12-23
title: "Exportar muitos dados sem encher a memória"
summary: "Com 2 milhões de linhas e 256 MB de heap, quatro formas comuns de exportar estouraram a memória. A quinta usou 44 MB. E o limite de tempo que entrega o arquivo cortado com status 200."
---
## Objective

O botão "exportar para CSV" funciona no teste, com 200 linhas. Em produção, um cliente tem 2 milhões, e a aplicação cai para todo mundo.

A ideia da solução é simples: ler um pedaço do banco, escrever esse pedaço na resposta, esquecer, repetir. A memória usada não depende do tamanho do arquivo. Na prática, há quatro jeitos de quase acertar, e os quatro carregam tudo.

Este conceito mede cada um com 256 MB de heap, e mostra um problema pior que a falta de memória: o arquivo que chega **incompleto, sem erro nenhum**.

## Use Cases

- **Exportar relatórios** em CSV ou JSON.
- **Integrações** em que outro sistema baixa tudo de madrugada.
- **Qualquer resposta** cujo tamanho cresce com os dados do cliente.

## Deep Dive

### Cinco tentativas

2 milhões de linhas, 70 MB de CSV, PostgreSQL 18, `-Xmx256m`:

| Tentativa | Resultado |
|---|---|
| devolver uma `List` | `OutOfMemoryError` |
| `StreamingResponseBody` | `OutOfMemoryError` |
| o mesmo, com `fetchSize` de 1000 | `OutOfMemoryError` |
| o mesmo, com `@Transactional` no método | `OutOfMemoryError` |
| `fetchSize` **e** uma transação dentro do corpo | **70 MB em 0,6 s, com pico de 44 MB de heap** |

Cada falha tem um motivo diferente:

- **`StreamingResponseBody` só resolve a saída.** A leitura continua como antes, e o driver do PostgreSQL, por padrão, traz o resultado **inteiro** para a memória antes de entregar a primeira linha.
- **`fetchSize` é ignorado fora de uma transação.** Para ler em pedaços, o driver abre um cursor, e um cursor só vive dentro de uma transação. Com autocommit ligado, ele volta a trazer tudo, sem avisar.
- **`@Transactional` fecha cedo demais.** O método só **devolve** a função que vai escrever. A transação acaba ali, e o corpo roda depois, em outra thread. Conferi dentro dele: transação ativa, `false`.

### A que funciona

```java
@GetMapping("/events.csv")
ResponseEntity<StreamingResponseBody> export() {
    return ResponseEntity.ok()
            .contentType(new MediaType("text", "csv"))
            .header("Content-Disposition", "attachment; filename=\"events.csv\"")
            .body(out -> readOnlyTx.executeWithoutResult(status -> write(out)));
}

void write(OutputStream out) {   // jdbc.setFetchSize(1000)
    var w = new BufferedWriter(new OutputStreamWriter(out, StandardCharsets.UTF_8));
    try {
        jdbc.query("select id, name, amount from event order by id", (ResultSet rs) -> {
            try {
                w.write(rs.getLong(1) + "," + rs.getString(2) + "," + rs.getInt(3) + "\n");
            } catch (IOException e) { throw new UncheckedIOException(e); }
        });
        w.flush();
    } catch (IOException e) { throw new UncheckedIOException(e); }
}
```

`readOnlyTx` é um `TransactionTemplate` com `setReadOnly(true)`, e `jdbc` é um `JdbcTemplate` só para isso, com o `fetchSize`. O primeiro byte chegou em 10 ms, e não no fim: a pessoa vê o download começar.

Com JPA há mais uma armadilha: cada entidade lida fica no contexto de persistência. Para exportar, leia colunas, e não entidades.

### Deixar o banco escrever o CSV

O PostgreSQL gera CSV sozinho, com as aspas e os escapes certos:

```java
@GetMapping("/events.csv")
StreamingResponseBody export() {
    return out -> {
        try (var c = dataSource.getConnection()) {
            c.unwrap(PGConnection.class).getCopyAPI().copyOut(
                "copy (select id, name, amount from event order by id) to stdout with (format csv, header)", out);
        } catch (SQLException e) { throw new IOException(e); }
    };
}
```

Deu os mesmos 70 MB, nos mesmos 0,6 s e com pico de 43 MB. Não há `fetchSize` nem transação para esquecer. É a melhor opção quando o CSV é a cópia direta de uma consulta. Na versão com Java, use uma biblioteca de CSV: um nome com vírgula quebra o meu exemplo.

### O arquivo que chega cortado

O que acontece se algo der errado no meio? O status `200` já foi enviado, e não há volta.

| Problema no meio | O que o cliente vê |
|---|---|
| exceção ao escrever | conexão fechada: o `curl` termina com erro 18 |
| **limite de tempo da requisição assíncrona** | **status 200, o `curl` termina com 0, e o arquivo cortado no meio de uma linha** |

O segundo é o perigoso. O Tomcat dá 30 segundos a uma requisição assíncrona, por padrão. Quando o tempo acaba, a resposta é **encerrada normalmente**, e todos acreditam que o arquivo está completo. Baixei o limite para reproduzir: chegaram 57 dos 70 MB, e ninguém reclamou.

Duas defesas, e use as duas:

```properties
spring.mvc.async.request-timeout=30m
```

E diga no próprio arquivo que ele acabou: uma última linha com o total de linhas, ou a contagem em outra requisição. Quem importa confere.

### A conexão fica ocupada

Durante o download inteiro, uma conexão do pool está em uso. Um cliente com rede lenta leva 20 minutos, e 10 deles param a aplicação. Limite quantas exportações rodam ao mesmo tempo, e use um pool pequeno separado. Veja `connection-pool-sizing-with-hikaricp`.

Para arquivos grandes, há um desenho melhor: gerar o arquivo em segundo plano, guardar em object storage, e dar um link. O download não depende mais do banco, e pode ser retomado. Veja `long-running-operations-with-202-and-status`.

## Trade-offs

- **Para poucos milhares de linhas, devolva a lista.** É mais simples, e um erro vira um status 500 de verdade. Ponha um limite na consulta, e mantenha assim.
- **Uma transação longa segura a limpeza do banco.** Enquanto ela está aberta, o `VACUUM` não remove versões antigas das linhas. Minutos, tudo bem. Horas, não.
- **Cada banco tem o seu jeito.** O que está aqui é do PostgreSQL. No MySQL, o driver pede outra configuração. Teste sempre com um heap pequeno.
- **Um CSV aberto no Excel pode executar fórmulas.** Um nome que começa com `=`, `+`, `-` ou `@` vira fórmula. Se os dados vêm de usuários, ponha um apóstrofo na frente.
- **Teste com o volume.** Nenhum dos quatro erros aparece com 200 linhas. Um teste com uma tabela grande e `-Xmx256m` acha todos.

## Documentation Links

- [Spring Framework: Asynchronous Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-async.html) - doc
- [PostgreSQL JDBC: Getting results based on a cursor](https://jdbc.postgresql.org/documentation/query/) - doc
