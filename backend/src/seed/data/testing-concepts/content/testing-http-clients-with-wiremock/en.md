---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Your code calls the API of a partner. In the test, someone replaced the client with a mock that returns the right object. The test passes, and says nothing about what usually goes wrong: the wrong address, a missing header, the partner that takes 30 seconds, the connection that drops in the middle.

**WireMock** starts a real HTTP server inside the test. Your code makes a real call, over the network, and you choose what comes back: a success, a 503, a delay, garbage.

This concept tests a small client with a time limit and retries, and shows what each fault looks like in Java.

## Use Cases

- **Clients of partners' APIs**: payment, freight, exchange rates.
- **Checking time limits and retries**, which nobody sees working until the day they are needed.
- **Reproducing an incident**: "what do we do if they return an empty body?".
- **Developing before the partner is ready.**

## Deep Dive

### Mock the server, and not the client

If you replace the `HttpClient` with a mock, the test has to repeat how you use it: which method, in which order, with which object. Changing the library breaks the tests, and a wrong address passes. See `observable-behavior-and-mock-fragility`.

The boundary that does not change is the HTTP itself. This is the client that we are going to test:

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

### The first test

With `org.wiremock:wiremock-standalone`, version 3:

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

The server goes up on a free port, and is cleaned between the tests. For this to work, the client has to **receive the address**. If it is fixed in the code, that is the first thing to fix.

`verify` checks what was **sent**. Use it for what matters to the partner: the path, the authentication header, the body. Not for everything.

### Retries

A scenario makes the server change its answer from one call to another:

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

The second test is as important as the first. Retrying a 404 does not solve anything, and repeating a payment may charge twice.

### Delays and faults

```java
stubFor(get("/rates/EUR").willReturn(okJson("{\"rate\": 6.2}").withFixedDelay(2000)));
stubFor(get("/rates/EUR").willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)));
```

What happened with a limit of 300 ms and 3 attempts:

| The server | What the client saw | Attempts |
|---|---|---|
| takes 2 s | `HttpTimeoutException`, after **902 ms** | 3 |
| resets the connection | `IOException: Connection reset` | 3 |
| closes without answering | `IOException: EOF reached while reading` | 3 |
| sends garbage | `ProtocolException` | 3 |
| changes the format of the JSON | **`NumberFormatException`** | 1 |

Two discoveries here:

- **The total time is not the time limit.** It is the limit multiplied by the attempts: 900 ms, and not 300. If whoever calls you waits only 500 ms, the retries do not help anybody.
- **The change of format escaped.** The client promises `IOException`, and let a parsing error leak out. Without this test, it would appear for the first time in production.

And I took out the time limit of the client, with a server that takes 8 s: it waited for the 8 seconds. **The `HttpClient` of the JDK has no time limit by default.** If the partner never answers, your thread waits forever.

### Without a library

For one or two tests, the JDK has a server: `com.sun.net.httpserver.HttpServer`, with a handler in one line. See `jdk-builtin-http-server`. WireMock is worth it when you need delays, faults and `verify`.

### And the real API?

WireMock answers what **you** believe that the partner answers. If they change, your tests keep passing. Complete it with:

- **A real response, recorded**, instead of one written from memory. WireMock records as a proxy.
- **A few tests against their test environment**, once a day, outside the main build.
- **Contract tests**, if the other side is also yours: `consumer-driven-contract-testing-with-pact`.

## Trade-offs

- **It is slower than a mock.** My 8 tests took 11 s, and almost all of it was the delays that I asked for. Use short limits in the test: that is why the limit is a parameter.
- **Do not use it everywhere.** Test the client with WireMock. The code that uses the client receives a simple double of your interface.
- **Large JSON files in the tests get old.** Keep only the fields that you read.
- **Fixed delays make unstable tests.** Compare with slack: "less than 2 s", and not "exactly 300 ms".
- **WireMock 4 was in beta when I wrote this.** I used 3.13.3, the most recent stable one.

## Documentation Links

- [WireMock: JUnit 5 and later](https://wiremock.org/docs/junit-jupiter/) - doc
- [WireMock: Simulating Faults](https://wiremock.org/docs/simulating-faults/) - doc
