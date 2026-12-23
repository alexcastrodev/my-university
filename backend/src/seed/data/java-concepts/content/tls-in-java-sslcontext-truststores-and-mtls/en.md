---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

TLS gives a connection three things: nobody reads it, nobody changes it, and you know who is on the other side. The third is the one that goes wrong. In 2012, Georgiev and colleagues tested the certificate validation of non-browser software and called the paper "The Most Dangerous Code in the World". Payment SDKs, cloud clients and Java middleware accepted certificates from an attacker. The main cause was not the cryptography. It was APIs with confusing options, and Java's was among those cited.

Today `HttpClient` is safe by default, and the low-level API still has the same trap. This concept shows what Java checks, how to trust a private certificate authority, how to require a certificate from the client (mTLS), and what each error message means. Everything was run on JDK 25 with certificates created for the test.

## Use Cases

- **Calling an internal service** whose certificate was issued by the company's own authority.
- **Service-to-service authentication** with mTLS.
- **Diagnosing `PKIX path building failed`.**
- **Reviewing code** that has a `TrustManager` with empty methods.

## Deep Dive

### The two checks

When a client connects, two independent questions have to be answered:

1. **Can I trust this certificate?** It must have been signed by an authority in my *truststore*, and be within its validity.
2. **Is it from the server I called?** The name in the URL must be in the certificate's *Subject Alternative Name*.

A valid certificate for `attacker.example` passes the first check and has to fail the second.

### Keystore and truststore

They are the same file format, PKCS12, with opposite roles:

| | Contains | Answers | Class |
|---|---|---|---|
| Keystore | your private key and certificate | who I am | `KeyManager` |
| Truststore | certificates of authorities, no private key | who I believe | `TrustManager` |

`SSLContext` joins the two. Without configuration, Java uses the truststore that comes with the JDK, which had 144 authorities in the build tested.

### Trusting a private authority

Calling a server whose certificate came from an internal authority fails:

```
SSLHandshakeException: PKIX path building failed: ...
unable to find valid certification path to requested target
```

The message means "no authority I know signed this". The fix is to give the client that authority:

```bash
keytool -importcert -noprompt -alias ca -file ca.pem -keystore trust.p12 -storepass "$PASS"
```

```java
static SSLContext trusting(Path file, char[] password) throws Exception {
    KeyStore trust = KeyStore.getInstance(file.toFile(), password);
    var factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
    factory.init(trust);
    var context = SSLContext.getInstance("TLS");
    context.init(null, factory.getTrustManagers(), null);
    return context;
}

HttpClient client = HttpClient.newBuilder()
    .sslContext(trusting(Path.of("trust.p12"), password))
    .build();
```

```
TLSv1.3 TLS_AES_256_GCM_SHA384
```

There is also the system property, with no code: `-Djavax.net.ssl.trustStore=trust.p12`. It **replaces** the default list for the whole JVM. In the test, the internal service started to work and `https://example.com` started to fail with the same `PKIX` error. Prefer one `SSLContext` per client, or a truststore that has both.

### The wrong name

With the authority trusted and a certificate issued to another name:

```
SSLHandshakeException: No subject alternative DNS name matching localhost found.
```

The fix is to issue the certificate with the right name, `-ext san=dns:orders.internal`. The `CN` field is not enough.

### The trap: SSLSocket does not check the name

The same certificate with the wrong name, and the low-level API:

```java
var socket = (SSLSocket) context.getSocketFactory().createSocket(host, port);
socket.startHandshake();     // succeeds, connected to CN=wrong
```

It is the behavior that the 2012 paper described, and it remains in JDK 25: `SSLSocket` and `SSLEngine` only check the name if you ask.

```java
SSLParameters params = socket.getSSLParameters();
params.setEndpointIdentificationAlgorithm("HTTPS");
socket.setSSLParameters(params);
socket.startHandshake();     // No subject alternative DNS name matching localhost found.
```

Look for this in any code that speaks a protocol of its own over TLS. `HttpClient` already does it.

### The TrustManager that accepts everything

This is the answer that forums give to the `PKIX` error:

```java
new X509TrustManager() {
    public void checkServerTrusted(X509Certificate[] chain, String type) {}   // accepts anything
    ...
}
```

The connection stays encrypted, with whoever answered. What the test showed:

| `TrustManager` with empty methods | Unknown authority | Wrong name |
|---|---|---|
| `X509TrustManager` in `HttpClient` | accepted | refused |
| `X509ExtendedTrustManager` in `HttpClient` | accepted | **accepted** |

In the first case, the JDK still adds the name check on its own. In the second, it leaves everything to your class. In neither is it acceptable outside a throwaway experiment, because an attacker on the network just needs to issue a certificate with the right name. If the problem is an internal authority, import the authority.

### mTLS: the client identifies itself too

The server asks for a certificate:

```java
server.setHttpsConfigurator(new HttpsConfigurator(serverContext) {
    @Override public void configure(HttpsParameters p) {
        SSLParameters params = getSSLContext().getDefaultSSLParameters();
        params.setNeedClientAuth(true);
        p.setSSLParameters(params);
    }
});
```

The client needs a `KeyManager`, which is the first argument of `context.init`:

```java
var keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
keys.init(clientKeyStore, password);
context.init(keys.getKeyManagers(), trust.getTrustManagers(), null);
```

On the server, `session.getPeerPrincipal()` returned `CN=client`. That is authentication. Deciding what `CN=client` can do is still up to your code.

**Without the certificate, the client's error is misleading:**

```
IOException: HTTP/1.1 header parser received no bytes  (Connection reset)
```

In TLS 1.3 the client finishes its part of the handshake before the server refuses the certificate, so the failure shows up when reading the response. The real reason only appears in the debug log:

```
$ java -Djavax.net.debug=ssl:handshake ...
(certificate_required) Empty client certificate chain
```

### Versions

JDK 25 enables TLS 1.3 and 1.2 by default. TLS 1.0 and 1.1 are disabled. Leave the choice to the JDK: a fixed list in the code ages, and prevents an update from improving it.

## Trade-offs

- **A private authority gives control and creates work.** You issue, distribute, renew and revoke. In Kubernetes, tools such as cert-manager automate it.
- **Certificates expire, and the failure is total.** Monitor the date, and do not rely on a calendar:
  ```java
  long days = Duration.between(Instant.now(), certificate.getNotAfter().toInstant()).toDays();
  ```
- **An `SSLContext` does not reread the file.** After renewing the certificate, the process keeps using the old one until you create another context. Decide how the reload happens before the first renewal.
- **mTLS or a token.** mTLS identifies the machine and has no secret traveling in the request, but it depends on whoever terminates TLS. If a proxy does it, the application needs to receive the identity from the proxy and trust only it. To identify a user, use a token.
- **The debug log is not for production.** `javax.net.debug` writes a lot and may include sensitive data.

## Documentation Links

- [The Most Dangerous Code in the World: Validating SSL Certificates in Non-Browser Software (Georgiev et al., 2012)](https://doi.org/10.1145/2382196.2382204) - paper
- [Java Secure Socket Extension (JSSE) Reference Guide, Java SE 25](https://docs.oracle.com/en/java/javase/25/security/java-secure-socket-extension-jsse-reference-guide.html) - doc
- [The keytool command, Java SE 25](https://docs.oracle.com/en/java/javase/25/docs/specs/man/keytool.html) - doc
- [SSLParameters (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/javax/net/ssl/SSLParameters.html) - doc
