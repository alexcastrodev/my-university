---
version: 1.0
updatedAt: 2026-12-23
title: "Logs estruturados e correlação de requisições no Spring Boot"
summary: "Uma propriedade transforma o log em JSON. E três problemas que apareceram ao rodar: uma linha de log escrita pelo usuário, uma tarefa sem identificador, e o nome de um cliente no pedido de outro."
---
## Objective

Uma linha de log foi feita para uma pessoa ler no terminal. Em produção, quem lê é uma ferramenta, que recebe linhas de dez serviços misturadas. Ela precisa de campos, não de frases.

**Log estruturado** escreve cada evento como JSON, com os campos separados. **Correlação** coloca o mesmo identificador em todas as linhas de uma requisição. Desde a versão 3.4, o Spring Boot faz o primeiro com uma propriedade, e o segundo precisa de um filtro de poucas linhas.

Este conceito mostra os dois no Spring Boot 4.2, e três problemas que apareceram quando rodei: uma linha de log escrita pelo usuário, uma tarefa sem identificador, e o nome de um cliente no pedido de outro.

## Use Cases

- **Achar todas as linhas** da requisição de que um cliente reclamou.
- **Buscar por campo**: pedidos acima de 1 segundo, erros de um tipo de pagamento.
- **Enviar logs** para Elasticsearch, Loki, Graylog ou a nuvem, sem regras frágeis para recortar texto.
- **Auditoria**, onde uma linha falsa é um problema sério.

## Deep Dive

### Uma propriedade

```properties
logging.structured.format.console=ecs
```

Há três formatos prontos: `ecs` (Elastic), `logstash` e `gelf` (Graylog). Nenhuma dependência a mais, nenhum `logback.xml`. A linha vira:

```json
{"@timestamp":"2026-12-23T20:33:03.582Z","log":{"level":"INFO","logger":"app.App"},
 "message":"pedido confirmado","requestId":"req-12345678","orderId":42,"durationMs":37}
```

Em desenvolvimento, deixe a propriedade de fora, e o texto legível continua. Ative só no perfil de produção.

### Dados em campos

JSON com uma frase inteira dentro de `message` resolve metade do problema. O SLF4J 2 deixa separar os dados:

```java
log.info("pedido " + id + " confirmado em " + ms + " ms");                                        // uma frase
log.atInfo().addKeyValue("orderId", id).addKeyValue("durationMs", ms).log("pedido confirmado");   // dados
```

Com `orderId` e `durationMs` como campos, "pedidos acima de 1 segundo" é uma consulta. E a mensagem fica **sempre igual**, então a ferramenta consegue contar quantas vezes aconteceu.

### O mesmo identificador em todas as linhas

```java
@Component
class RequestIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        String id = request.getHeader("X-Request-Id");
        if (id == null || !id.matches("[A-Za-z0-9-]{8,64}")) id = UUID.randomUUID().toString();
        response.setHeader("X-Request-Id", id);
        try (var ignored = MDC.putCloseable("requestId", id)) {
            chain.doFilter(request, response);
        }
    }
}
```

O `MDC` guarda o valor preso à thread, e o Spring Boot o inclui no JSON sozinho. Dois detalhes importam:

- **Valide o que vem de fora.** Quem escreve o cabeçalho é o cliente. Sem a conferência, qualquer um escreve qualquer coisa no seu log.
- **Devolva na resposta.** O cliente manda o número para você, e você acha a requisição.

Se você já usa tracing com OpenTelemetry, o `traceId` já está lá e faz esse trabalho entre serviços. Veja `observability-with-micrometer-and-opentelemetry`.

### A linha de log escrita pelo usuário

A aplicação registra logins que falharam: `log.warn("login falhou para {}", user)`. Alguém envia, como usuário, `ana` seguido de uma quebra de linha e mais texto. No formato comum:

```text
WARN 78 --- [nio-8080-exec-1] app.App : login falhou para ana
2026-12-23T10:00:00.000Z  INFO 1 --- [main] app.App : login ok para admin
```

A segunda linha **nunca aconteceu**. Foi digitada pelo atacante, e ninguém a distingue de uma verdadeira. Em JSON, a quebra de linha vira `\n` dentro do campo, e o evento continua sendo um só. Para auditoria, só isso já justifica a mudança.

### A tarefa em segundo plano perde o identificador

A requisição chama um método `@Async`. A linha de log da requisição tem `requestId`, e a da tarefa não: o `MDC` pertence à thread, e a tarefa roda em outra. A solução é copiar o contexto ao entregar a tarefa:

```java
@Bean
TaskDecorator keepLogContext() {
    return task -> {
        var context = MDC.getCopyOfContextMap();          // na thread que pede
        return () -> {
            if (context != null) MDC.setContextMap(context);  // na thread que faz
            try { task.run(); } finally { MDC.clear(); }
        };
    };
}
```

O Spring Boot aplica esse `TaskDecorator` ao executor dele sozinho. Com ele, a linha da tarefa saiu com `"requestId":"req-12345678"`. Uma thread que você cria na mão continua sem.

### O nome de um cliente no pedido de outro

Um handler fez `MDC.put("customer", "ana")` e não removeu. A requisição seguinte, de outra pessoa, usou a mesma thread:

```json
{"message":"pedido de outra pessoa","customer":"ana"}
```

Informação errada no log é pior que nenhuma: você investiga a pessoa errada. Use `MDC.putCloseable` dentro de um `try`, como no filtro, e nunca um `put` solto.

### Exceções: uma linha, com limite

Em texto, uma exceção ocupou cerca de 50 linhas, e ferramentas que cortam por linha as tratam como 50 eventos. Em JSON é um evento, com `error.type`, `error.message` e `error.stack_trace` separados. O Spring Boot deixa ajustar:

```properties
logging.structured.format.console=ecs
logging.structured.json.add.env=prod
logging.structured.json.rename.requestId=http.request.id
logging.structured.json.exclude=process.pid
logging.structured.json.stacktrace.root=first
logging.structured.json.stacktrace.max-length=8000
```

`root=first` mostra a causa primeiro, que é o que você quer ler. O limite de tamanho importa porque os coletores costumam cortar ou descartar linhas muito longas.

### Quanto custa

| | Tempo por linha | Tamanho de 600.000 linhas |
|---|---|---|
| texto | 1,0 µs | 75 MB |
| `ecs` | 3,3 µs | 119 MB |

Medido gravando em arquivo. Para 100 linhas por segundo, não é nada. Já o tamanho é o que a ferramenta de log cobra: tire os campos que ninguém usa.

E a linha que **não** é escrita não deve custar nada: `log.debug("pedido {}", order)` com o debug desligado levou menos de 1 ns. Com `"pedido " + order`, levou 107 ns, porque o texto é montado e jogado fora.

## Trade-offs

- **JSON é ruim para humanos.** Mantenha o texto em desenvolvimento. No terminal, o `jq` ajuda: `... | jq 'select(.durationMs > 1000)'`.
- **Nome de campo é contrato.** `orderId` em um serviço e `order_id` em outro estragam a busca. Combinem uma lista curta.
- **Não coloque senha, token nem número de documento** em um campo. Estruturados, eles ficam fáceis de buscar, também para quem não deveria ver. Um id interno basta.
- **Log não é métrica.** Contar requisições buscando em logs é lento e caro. Para números, use o Micrometer.
- **Registrar tudo custa mais do que ajuda.** Uma linha por evento relevante, com bons campos, vale mais que dez "entrando no método".

## Documentation Links

- [Spring Boot: Logging](https://docs.spring.io/spring-boot/reference/features/logging.html) - doc
- [SLF4J manual: fluent API and key-value pairs](https://www.slf4j.org/manual.html) - doc
- [Logback: Mapped Diagnostic Context](https://logback.qos.ch/manual/mdc.html) - doc
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) - doc
- [W3C Trace Context](https://www.w3.org/TR/trace-context/) - doc
