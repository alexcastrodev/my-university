---
version: 1.0
updatedAt: 2026-12-23
title: "TLS em Java: SSLContext, truststores e mTLS"
summary: "O que o Java confere em uma conexão TLS, como confiar em uma autoridade certificadora interna sem desligar a validação, como exigir certificado do cliente e o que cada erro significa, de PKIX path building failed a header parser received no bytes."
---
## Objective

O TLS dá três coisas a uma conexão: ninguém lê, ninguém altera, e você sabe quem está do outro lado. A terceira é a que dá errado. Em 2012, Georgiev e colegas testaram a validação de certificados em software que não é navegador e chamaram o paper de "The Most Dangerous Code in the World". SDKs de pagamento, clientes de nuvem e middleware Java aceitavam certificados de um atacante. A causa principal não era a criptografia. Eram APIs com opções confusas, e a do Java estava entre as citadas.

Hoje o `HttpClient` é seguro por padrão, e a API de baixo nível continua com a mesma armadilha. Este concept mostra o que o Java confere, como confiar em uma autoridade certificadora privada, como exigir um certificado do cliente (mTLS) e o que cada mensagem de erro significa. Tudo foi executado no JDK 25 com certificados criados para o teste.

## Use Cases

- **Chamar um serviço interno** cujo certificado foi emitido pela autoridade da própria empresa.
- **Autenticação entre serviços** com mTLS.
- **Diagnosticar `PKIX path building failed`.**
- **Revisar código** que tem um `TrustManager` com métodos vazios.

## Deep Dive

### As duas conferências

Quando um cliente se conecta, duas perguntas independentes precisam de resposta:

1. **Posso confiar neste certificado?** Ele precisa ter sido assinado por uma autoridade do meu *truststore*, e estar dentro da validade.
2. **Ele é do servidor que eu chamei?** O nome da URL precisa estar no *Subject Alternative Name* do certificado.

Um certificado válido para `attacker.example` passa na primeira e tem que falhar na segunda.

### Keystore e truststore

São o mesmo formato de arquivo, PKCS12, com papéis opostos:

| | Contém | Responde | Classe |
|---|---|---|---|
| Keystore | a sua chave privada e o seu certificado | quem eu sou | `KeyManager` |
| Truststore | certificados de autoridades, sem chave privada | em quem eu acredito | `TrustManager` |

O `SSLContext` junta os dois. Sem configuração, o Java usa o truststore que vem com o JDK, que tinha 144 autoridades na distribuição testada.

### Confiando em uma autoridade privada

Chamar um servidor cujo certificado veio de uma autoridade interna falha:

```
SSLHandshakeException: PKIX path building failed: ...
unable to find valid certification path to requested target
```

A mensagem quer dizer "nenhuma autoridade que eu conheço assinou isto". A correção é entregar essa autoridade ao cliente:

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

Existe também a propriedade de sistema, sem código: `-Djavax.net.ssl.trustStore=trust.p12`. Ela **substitui** a lista padrão na JVM inteira. No teste, o serviço interno passou a funcionar e `https://example.com` passou a falhar com o mesmo erro `PKIX`. Prefira um `SSLContext` por cliente, ou um truststore que tenha as duas coisas.

### O nome errado

Com a autoridade confiável e um certificado emitido para outro nome:

```
SSLHandshakeException: No subject alternative DNS name matching localhost found.
```

A correção é emitir o certificado com o nome certo, `-ext san=dns:orders.internal`. O campo `CN` não basta.

### A armadilha: SSLSocket não confere o nome

O mesmo certificado com o nome errado, e a API de baixo nível:

```java
var socket = (SSLSocket) context.getSocketFactory().createSocket(host, port);
socket.startHandshake();     // funciona, conectado a CN=wrong
```

É o comportamento que o paper de 2012 descreveu, e ele continua no JDK 25: `SSLSocket` e `SSLEngine` só conferem o nome se você pedir.

```java
SSLParameters params = socket.getSSLParameters();
params.setEndpointIdentificationAlgorithm("HTTPS");
socket.setSSLParameters(params);
socket.startHandshake();     // No subject alternative DNS name matching localhost found.
```

Procure isso em qualquer código que fale um protocolo próprio sobre TLS. O `HttpClient` já faz.

### O TrustManager que aceita tudo

Esta é a resposta que os fóruns dão para o erro `PKIX`:

```java
new X509TrustManager() {
    public void checkServerTrusted(X509Certificate[] chain, String type) {}   // aceita qualquer coisa
    ...
}
```

A conexão continua cifrada, com quem quer que tenha atendido. O que o teste mostrou:

| `TrustManager` com métodos vazios | Autoridade desconhecida | Nome errado |
|---|---|---|
| `X509TrustManager` no `HttpClient` | aceita | recusa |
| `X509ExtendedTrustManager` no `HttpClient` | aceita | **aceita** |

No primeiro caso, o JDK ainda acrescenta a conferência de nome por conta própria. No segundo, deixa tudo com a sua classe. Nenhum dos dois é aceitável fora de um experimento descartável, porque um atacante na rede só precisa emitir um certificado com o nome certo. Se o problema é uma autoridade interna, importe a autoridade.

### mTLS: o cliente também se identifica

O servidor pede um certificado:

```java
server.setHttpsConfigurator(new HttpsConfigurator(serverContext) {
    @Override public void configure(HttpsParameters p) {
        SSLParameters params = getSSLContext().getDefaultSSLParameters();
        params.setNeedClientAuth(true);
        p.setSSLParameters(params);
    }
});
```

O cliente precisa de um `KeyManager`, que é o primeiro argumento de `context.init`:

```java
var keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
keys.init(clientKeyStore, password);
context.init(keys.getKeyManagers(), trust.getTrustManagers(), null);
```

No servidor, `session.getPeerPrincipal()` devolveu `CN=client`. Isso é autenticação. Decidir o que `CN=client` pode fazer continua sendo tarefa do seu código.

**Sem o certificado, o erro do cliente engana:**

```
IOException: HTTP/1.1 header parser received no bytes  (Connection reset)
```

No TLS 1.3 o cliente termina a parte dele do handshake antes de o servidor recusar o certificado, então a falha aparece na leitura da resposta. O motivo real só aparece no log de debug:

```
$ java -Djavax.net.debug=ssl:handshake ...
(certificate_required) Empty client certificate chain
```

### Versões

O JDK 25 ativa TLS 1.3 e 1.2 por padrão. TLS 1.0 e 1.1 estão desativados. Deixe a escolha com o JDK: uma lista fixa no código envelhece, e impede que uma atualização a melhore.

## Trade-offs

- **Uma autoridade privada dá controle e dá trabalho.** Você emite, distribui, renova e revoga. No Kubernetes, ferramentas como o cert-manager automatizam isso.
- **Certificados vencem, e a falha é total.** Monitore a data, e não dependa de um calendário:
  ```java
  long days = Duration.between(Instant.now(), certificate.getNotAfter().toInstant()).toDays();
  ```
- **Um `SSLContext` não relê o arquivo.** Depois de renovar o certificado, o processo continua usando o antigo até você criar outro contexto. Decida como será a recarga antes da primeira renovação.
- **mTLS ou token.** O mTLS identifica a máquina e não tem segredo viajando na requisição, mas depende de quem termina o TLS. Se for um proxy, a aplicação precisa receber a identidade do proxy e confiar só nele. Para identificar um usuário, use um token.
- **O log de debug não é para produção.** `javax.net.debug` escreve muito e pode incluir dados sensíveis.

## Documentation Links

- [The Most Dangerous Code in the World: Validating SSL Certificates in Non-Browser Software (Georgiev et al., 2012)](https://doi.org/10.1145/2382196.2382204) - paper
- [Java Secure Socket Extension (JSSE) Reference Guide, Java SE 25](https://docs.oracle.com/en/java/javase/25/security/java-secure-socket-extension-jsse-reference-guide.html) - doc
- [The keytool command, Java SE 25](https://docs.oracle.com/en/java/javase/25/docs/specs/man/keytool.html) - doc
- [SSLParameters (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/javax/net/ssl/SSLParameters.html) - doc
