---
version: 1.1
updatedAt: 2026-12-24
title: Módulo Crypto do Spring Security: Geradores de Chave e Encryptors
summary: Como os KeyGenerators produzem valores de salt e chave (StringKeyGenerator, BytesKeyGenerator) e como os Encryptors criam objetos de criptografia e descriptografia (AES/CBC padrão, AES/GCM mais forte) e uma coluna HMAC para buscar um valor criptografado, sem uma biblioteca de criptografia separada.
---
## Objective

Criptografia, descriptografia e geração de chaves não são oferecidas de forma
conveniente pela linguagem Java diretamente. O Spring Security Crypto Module
(SSCM) — o mesmo módulo sobre o qual as implementações de `PasswordEncoder`
são construídas — também expõe dois utilitários independentes para qualquer
código que precise de criptografia: geradores de chave para produzir
salts/chaves, e encryptors para criptografar e descriptografar dados, tudo
sem adicionar uma dependência de criptografia separada ao projeto.

## Use Cases

- Gerar um valor de salt aleatório para alimentar um algoritmo de hash ou
  criptografia.
- Criptografar um valor antes de persisti-lo (um segredo de API, um token) e
  descriptografá-lo de volta quando for lido.
- Criptografar um valor que também precisa ser buscado depois pela sua forma
  criptografada — por exemplo, procurar uma linha por uma API key
  criptografada — algo que um encryptor normal (randomizado) não consegue
  suportar.

## Deep Dive

### Geradores de chave: `StringKeyGenerator` e `BytesKeyGenerator`

Dois contratos cobrem os dois formatos que uma chave gerada pode assumir,
ambos construídos via a factory `KeyGenerators`:

```java
public interface StringKeyGenerator {
    String generateKey();
}

public interface BytesKeyGenerator {
    int getKeyLength();
    byte[] generateKey();
}
```

```java
// String key (hex-encoded), typically used as a salt — 8 bytes by default
StringKeyGenerator keyGenerator = KeyGenerators.string();
String salt = keyGenerator.generateKey();

// Byte[] key, 8 bytes by default, a new random value on every call
BytesKeyGenerator keyGenerator = KeyGenerators.secureRandom();
byte[] key = keyGenerator.generateKey();

// Same, but a custom key length
BytesKeyGenerator keyGenerator = KeyGenerators.secureRandom(16);
```

`KeyGenerators.shared(int length)` é o caso fora da curva: diferente de
`secureRandom()`, ele retorna o *mesmo* valor de chave a cada chamada de
`generateKey()` — útil quando uma chave/IV fixa precisa ser reutilizada em
vez de randomizada a cada vez.

### Encryptors: `BytesEncryptor` e `TextEncryptor`

```java
public interface TextEncryptor {
    String encrypt(String text);
    String decrypt(String encryptedText);
}

public interface BytesEncryptor {
    byte[] encrypt(byte[] byteArray);
    byte[] decrypt(byte[] encryptedByteArray);
}
```

`TextEncryptor` trabalha com strings na entrada e na saída; `BytesEncryptor`
trabalha com `byte[]` cru. Ambos precisam de uma senha e um salt para serem
construídos:

```java
String salt = KeyGenerators.string().generateKey();
String password = "secret";

BytesEncryptor e = Encryptors.standard(password, salt);
byte[] encrypted = e.encrypt("HELLO".getBytes());
byte[] decrypted = e.decrypt(encrypted);
```

### Standard vs. stronger: a mesma chave AES de 256 bits, um modo diferente

```java
BytesEncryptor standard = Encryptors.standard(password, salt);  // AES/CBC
BytesEncryptor stronger = Encryptors.stronger(password, salt);  // AES/GCM
```

Ambos derivam uma chave AES de 256 bits a partir da senha/salt via PBKDF2; a
diferença é o modo de cifra de bloco — `standard()` usa CBC, `stronger()` usa
GCM (um modo autenticado, considerado a escolha mais forte).
`Encryptors.text(...)` é o `TextEncryptor` construído sobre `standard()`;
`Encryptors.delux(...)` é o `TextEncryptor` construído sobre `stronger()`.

**Só `stronger()` percebe uma alteração.** Criptografei `HELLO` e mudei um bit do resultado. `standard()` devolveu `HELMO`, sem erro. `stronger()` lançou uma exceção. Por isso, use `stronger()` e `delux()` em código novo.

O salt precisa ser um texto hexadecimal, como `KeyGenerators.string()` cria. Outro texto lança `IllegalArgumentException`. Guarde o salt: sem ele você não consegue descriptografar.

### Buscando um valor criptografado

`text()` e `delux()` dão um resultado diferente a cada chamada, então `WHERE encrypted_column = ?` não encontra nada. O livro usa `Encryptors.queryableText()` para isso, mas **esse método não existe mais** (já não existia no Spring Security 6.2).

Guarde uma segunda coluna com um HMAC, que é sempre igual para o mesmo valor e a mesma chave, e busque por ela:

```java
static String index(byte[] indexKey, String value) throws GeneralSecurityException {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(indexKey, "HmacSHA256"));
    return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
}
```

Use uma chave diferente da de criptografia. Quem vê a coluna descobre quais linhas têm o mesmo valor, então use só nos campos que você precisa buscar.

## Trade-offs

- **`stronger()`/`delux()` custam um pouco mais que `standard()`/`text()` por
  um ganho real de segurança** — GCM é um modo de criptografia autenticada
  (também detecta adulteração), não é só "a mesma criptografia feita mais
  forte." Prefira as variantes baseadas em GCM em código novo, a menos que
  haja um motivo específico de compatibilidade para não fazer isso.
- **Livro vs. hoje.** `standard()`, `stronger()`, `text()` e `delux()` são iguais. `queryableText()` foi removido.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 4, "Dealing with passwords", section 4.2, "More about the Spring Security Crypto module", p. 97-101 — doc
- [Spring Security Reference — Spring Security Crypto Module](https://docs.spring.io/spring-security/reference/features/integrations/cryptography.html) — doc
- [Spring Security API — KeyGenerators](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/crypto/keygen/KeyGenerators.html) — doc
- [Spring Security API — Encryptors](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/crypto/encrypt/Encryptors.html) — doc
