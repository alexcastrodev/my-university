---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

"Paste the URL of your photo", "register the address of your webhook", "generate a preview of this link". In all of them, the **server** makes a request to an address chosen by the user. And the server is inside the network: it reaches databases, admin panels and the cloud provider's metadata service, which the user does not. Making the server call what it should not is **SSRF** (Server-Side Request Forgery).

The usual defense, checking the URL before calling, fails in several ways, because the text of the URL is not the address of the connection. This concept shows each failure in an application on Spring Boot 4.2.1, and the `InetAddressFilter`, which checks the address at the right moment: when connecting.

Test only on systems that are yours or that you are authorized to test.

## Use Cases

- **Webhooks**, in which the client registers the destination.
- **Importing by URL**: images, documents, feeds.
- **Link previews and PDF generation** from HTML.
- **Any `RestClient`** whose address comes, even partly, from user data.

## Deep Dive

### The problem

```java
@GetMapping("/preview")
String preview(@RequestParam String url) {
    return restClient.get().uri(URI.create(url)).retrieve().body(String.class);
}
```

With `url=http://127.0.0.1:8080/internal/secret`, the response was the content of an internal endpoint. In the cloud, the classic target is `http://169.254.169.254/`, which can hand over the machine's credentials.

### Defense 1: a list of forbidden names

Refusing `localhost` and `127.0.0.1` blocked only what was written exactly like that:

| URL | List | Result |
|---|---|---|
| `http://127.0.0.1:8080/...` | refused | |
| `http://2130706433:8080/...` | passed | **secret returned** |
| `http://[::1]:8080/...` | passed | **secret returned** |
| `http://[::ffff:127.0.0.1]:8080/...` | passed | **secret returned** |
| `http://evil.example:8080/...` | passed | **secret returned** |

The number `2130706433` is `127.0.0.1` written as an integer. And the last one is an ordinary domain, whose DNS record points to `127.0.0.1`. Anyone who owns a domain can do that. There is no list of names that solves it.

### Defense 2: resolve the name and check the IP

```java
InetAddress address = InetAddress.getByName(uri.getHost());
if (address.isLoopbackAddress()) throw new IllegalArgumentException("blocked");
return restClient.get().uri(uri).retrieve().body(String.class);
```

Better, and still with two holes.

**Redirection.** The user's URL points to a legitimate server, which responds `302` to `http://127.0.0.1:8080/internal/secret`. The check saw the first address, and the client followed to the second. Secret returned.

**DNS rebinding.** The name is resolved twice: once in the check and once in the connection. A DNS server controlled by the attacker gives a public IP the first time and `127.0.0.1` the second. In the test, with Java's DNS cache turned off, secret returned. With the default cache (30 seconds) both queries gave the same IP, which makes the attack harder, but a cache is not a security control. The technique is known from browsers: Jackson and colleagues showed in 2007 that fixing the IP was not enough there.

Both have the same cause: **what was checked is not what was used**.

### Defense 3: check at the connection

Since Boot 4.1, `InetAddressFilter` is applied by the HTTP client itself, to the IP to which it is about to connect:

```java
@Configuration
class OutboundHttpConfig {

    @Bean
    InetAddressFilter httpClientInetAddressFilter() {
        return InetAddressFilter.externalAddresses();
    }
}
```

All the URLs in the table, the redirection, the rebinding, `169.254.169.254` and `10.0.0.5`:

```
FilteredHostException: Filtered host 'evil.example'
```

There is only one resolution, and each redirect goes through the filter again.

### Who is not covered

With the bean above, in the same application:

```
injected RestClient.Builder:   FilteredHostException
RestClient.create():           secret returned
```

The bean only applies to the clients that Spring Boot configures: the injected `RestClient.Builder` and the `@ImportHttpServices` interfaces. A client created by hand, a cloud SDK, a PDF library or a browser that renders HTML are outside. Look for all the places from which the application makes requests.

### Internal and external in the same application

The global filter also blocks your calls to internal services: the declarative client pointing to `localhost` stopped working. Apply the filter only to the client that receives third-party URLs:

```java
@Component
class UntrustedUrlClient {

    private final RestClient client;

    UntrustedUrlClient() {
        HttpClientSettings settings = HttpClientSettings.defaults()
                .withInetAddressFilter(InetAddressFilter.externalAddresses())
                .withRedirects(HttpRedirects.DONT_FOLLOW)
                .withTimeouts(Duration.ofSeconds(1), Duration.ofSeconds(3));
        this.client = RestClient.builder()
                .requestFactory(ClientHttpRequestFactoryBuilder.jdk().build(settings))
                .build();
    }
}
```

Without redirects, unless you need them, and with short timeouts: an address that never answers is also an attack.

### When you know the destinations

If the possible destinations are known, do not accept a URL. Accept an identifier, and get the address from your configuration:

```java
URI target = partners.get(partnerId);   // the user chooses who, and not where
```

It is the best of the defenses, because there is nothing to get around.

## Trade-offs

- **Application and network.** The filter covers the clients of this application. An egress rule in the network (a Kubernetes `NetworkPolicy`, a security group, an egress proxy) covers everything, including the library you forgot. Use both.
- **With an outbound proxy, the filter sees the proxy.** The documentation warns: it is the proxy that connects to the destination, so the rule has to be on it.
- **Do not give back the response or the error in full.** Even without showing the content, the difference between "connection refused" and "timeout" lets someone map the internal network. Answer with a generic message, and record the detail in the log.
- **Protect the targets too.** Internal services should require authentication, and the cloud metadata service has a version that requires a token (IMDSv2 on AWS). SSRF is serious when the internal network trusts whoever is inside.

## Documentation Links

- [Uses and Abuses of Server-Side Requests (Pellegrino, Catakoglu, Balzarotti and Rossow, RAID 2016)](https://doi.org/10.1007/978-3-319-45719-2_18) - paper
- [Protecting Browsers from DNS Rebinding Attacks (Jackson et al., ACM CCS 2007)](https://crypto.stanford.edu/dns/dns-rebinding.pdf) - paper
- [Spring Boot Reference: InetAddress Filtering and SSRF Protection](https://docs.spring.io/spring-boot/reference/io/rest-client.html) - doc
- [OWASP: SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) - doc
