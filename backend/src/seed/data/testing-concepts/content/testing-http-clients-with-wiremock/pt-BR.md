---
version: 1.0
updatedAt: 2026-12-23
title: "Testar clientes HTTP com WireMock"
summary: "Um servidor HTTP de verdade dentro do teste, que demora, cai no meio e devolve lixo. O limite era de 300 ms e a chamada levou 902. E o HttpClient do JDK, sem configurar, esperou até o fim."
---
## Objective

O seu código chama a API de um parceiro. No teste, alguém trocou o cliente por um mock que devolve o objeto certo. O teste passa, e não diz nada sobre o que costuma dar errado: o endereço errado, um cabeçalho que falta, o parceiro que leva 30 segundos, a conexão que cai no meio.

O **WireMock** sobe um servidor HTTP de verdade dentro do teste. O seu código faz uma chamada real, pela rede, e você escolhe o que volta: um sucesso, um 503, uma demora, lixo.

Este conceito testa um cliente pequeno com limite de tempo e novas tentativas, e mostra como cada falha aparece em Java.

## Use Cases

- **Clientes de APIs de parceiros**: pagamento, frete, câmbio.
- **Conferir limites de tempo e novas tentativas**, que ninguém vê funcionando até o dia em que são precisos.
- **Reproduzir um incidente**: "o que fazemos se eles devolverem um corpo vazio?".
- **Desenvolver antes de o parceiro estar pronto.**

## Deep Dive

### Simule o servidor, e não o cliente

Se você troca o `HttpClient` por um mock, o teste tem que repetir como você o usa: qual método, em que ordem, com qual objeto. Trocar de biblioteca quebra os testes, e um endereço errado passa. Veja `observable-behavior-and-mock-fragility`.

A fronteira que não muda é o próprio HTTP. Este é o cliente que vamos testar:

```java
public double rate(String currency) throws IOException, InterruptedException {
    var request = HttpRequest.newBuilder(base.resolve("/rates/" + currency))
            .header("Accept", "application/json").timeout(timeout).build();
    IOException last = null;
    for (int i = 0; i < 3; i++) {
        try {
            var response = http.send(request, BodyHandlers.ofString());
            if (response.statusCode() == 200) return parse(response.body());
            if (response.statusCode() < 500) throw new IllegalArgumentException("status " + response.statusCode());
            last = new IOException("status " + response.statusCode());
        } catch (IOException e) { last = e; }
    }
    throw last;
}
```

### O primeiro teste

Com `org.wiremock:wiremock-standalone`, versão 3:

```java
@WireMockTest
class RatesClientTest {
    RatesClient client;

    @BeforeEach
    void setUp(WireMockRuntimeInfo wm) {
        client = new RatesClient(URI.create(wm.getHttpBaseUrl()), Duration.ofMillis(300));
    }

    @Test
    void reads_the_rate() throws Exception {
        stubFor(get("/rates/EUR").willReturn(okJson("{\"rate\": 6.2}")));

        assertEquals(6.2, client.rate("EUR"));
        verify(getRequestedFor(urlEqualTo("/rates/EUR")).withHeader("Accept", equalTo("application/json")));
    }
}
```

O servidor sobe em uma porta livre, e é limpo entre os testes. Para isso funcionar, o cliente tem que **receber o endereço**. Se ele está fixo no código, essa é a primeira coisa a corrigir.

O `verify` confere o que foi **enviado**. Use para o que importa ao parceiro: o caminho, o cabeçalho de autenticação, o corpo. Não para tudo.

### Novas tentativas

Um cenário faz o servidor mudar a resposta de uma chamada para outra:

```java
@Test
void retries_after_a_503() throws Exception {
    stubFor(get("/rates/EUR").inScenario("s").whenScenarioStateIs(STARTED)
            .willReturn(serviceUnavailable()).willSetStateTo("up"));
    stubFor(get("/rates/EUR").inScenario("s").whenScenarioStateIs("up")
            .willReturn(okJson("{\"rate\": 6.2}")));

    assertEquals(6.2, client.rate("EUR"));
    verify(2, getRequestedFor(urlEqualTo("/rates/EUR")));
}

@Test
void does_not_retry_a_404() {
    stubFor(get("/rates/XXX").willReturn(notFound()));

    assertThrows(IllegalArgumentException.class, () -> client.rate("XXX"));
    verify(1, getRequestedFor(urlEqualTo("/rates/XXX")));
}
```

O segundo teste é tão importante quanto o primeiro. Repetir um 404 não resolve nada, e repetir um pagamento pode cobrar duas vezes.

### Demoras e falhas

```java
stubFor(get("/rates/EUR").willReturn(okJson("{\"rate\": 6.2}").withFixedDelay(2000)));
stubFor(get("/rates/EUR").willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)));
```

O que aconteceu com um limite de 300 ms e 3 tentativas:

| O servidor | O que o cliente viu | Tentativas |
|---|---|---|
| leva 2 s | `HttpTimeoutException`, depois de **902 ms** | 3 |
| derruba a conexão | `IOException: Connection reset` | 3 |
| fecha sem responder | `IOException: EOF reached while reading` | 3 |
| manda lixo | `ProtocolException` | 3 |
| muda o formato do JSON | **`NumberFormatException`** | 1 |

Duas descobertas aqui:

- **O tempo total não é o limite de tempo.** É o limite multiplicado pelas tentativas: 900 ms, e não 300. Se quem chama você espera só 500 ms, as novas tentativas não ajudam ninguém.
- **A mudança de formato escapou.** O cliente promete `IOException`, e deixou vazar um erro de leitura. Sem este teste, ele apareceria pela primeira vez em produção.

E tirei o limite de tempo do cliente, com um servidor que leva 8 s: ele esperou os 8 segundos. **O `HttpClient` do JDK não tem limite de tempo por padrão.** Se o parceiro nunca responde, a sua thread espera para sempre.

### Sem biblioteca

Para um ou dois testes, o JDK tem um servidor: `com.sun.net.httpserver.HttpServer`, com um tratador em uma linha. Veja `jdk-builtin-http-server`. O WireMock vale a pena quando você precisa de demoras, falhas e `verify`.

### E a API de verdade?

O WireMock responde o que **você** acredita que o parceiro responde. Se ele mudar, os seus testes continuam passando. Complete com:

- **Uma resposta real, gravada**, em vez de uma escrita de memória. O WireMock grava como proxy.
- **Poucos testes contra o ambiente de teste dele**, uma vez por dia, fora do build principal.
- **Testes de contrato**, se o outro lado também é seu: `consumer-driven-contract-testing-with-pact`.

## Trade-offs

- **É mais lento que um mock.** Os meus 8 testes levaram 11 s, e quase tudo foram as demoras que eu pedi. Use limites curtos no teste: é por isso que o limite é um parâmetro.
- **Não use em todo lugar.** Teste o cliente com WireMock. O código que usa o cliente recebe um dublê simples da sua interface.
- **Arquivos JSON grandes nos testes envelhecem.** Mantenha só os campos que você lê.
- **Demoras fixas geram testes instáveis.** Compare com folga: "menos de 2 s", e não "exatamente 300 ms".
- **O WireMock 4 estava em beta quando escrevi.** Usei a 3.13.3, a estável mais recente.

## Documentation Links

- [WireMock: JUnit 5 and later](https://wiremock.org/docs/junit-jupiter/) - doc
- [WireMock: Simulating Faults](https://wiremock.org/docs/simulating-faults/) - doc
