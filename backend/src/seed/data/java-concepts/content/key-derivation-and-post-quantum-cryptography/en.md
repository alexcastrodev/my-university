---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Two recent additions to Java's cryptography solve different problems.

The first is **key derivation**: obtaining several keys from one secret, one for each use. The method is HKDF, proposed by Hugo Krawczyk in 2010, and Java 25 brought a standard API for it (JEP 510).

The second is **post-quantum cryptography**. A sufficiently large quantum computer would break RSA and elliptic curves. It does not exist today, but traffic recorded today can be decrypted when it does. For data that must remain secret for many years, the problem has already begun. Java 24 brought ML-KEM and ML-DSA, and TLS uses the first one in a hybrid way.

The outputs come from Java 25.0.5 and 27.

## Use Cases

- **One master key and several uses**: encryption, authentication, one key per customer.
- **Protocols that agree on a secret** and need keys of the right size from it.
- **Data with long secrecy**: health, contracts, industrial secrets.
- **Knowing whether your TLS connections already use the hybrid exchange.**

## Deep Dive

### Deriving keys with HKDF

Using the same key for encryption and for authentication is a classic mistake: a flaw in one use reaches the other. HKDF gives independent keys from the same secret:

```java
KDF kdf = KDF.getInstance("HKDF-SHA256");

SecretKey encryption = kdf.deriveKey("AES",
        HKDFParameterSpec.ofExtract().addIKM(master).thenExpand("encryption".getBytes(UTF_8), 32));
SecretKey mac = kdf.deriveKey("HmacSHA256",
        HKDFParameterSpec.ofExtract().addIKM(master).thenExpand("mac".getBytes(UTF_8), 32));
```

The text (`info`) identifies the use. Different texts give different keys, and the same text always gives the same one:

```
"encryption"  d5f40558e0d70418...
"mac"         60aeb8aee3f3d861...
"encryption"  d5f40558e0d70418...
```

So there is no need to store the derived keys: only the master secret and the name of each use. The result was checked with the first test vector of RFC 5869, and it matches.

There are two steps. **Extract** concentrates the randomness of the input secret into a uniform key, and **expand** produces as many bytes as you need. If the secret is already a random key, `HKDFParameterSpec.expandOnly` is enough.

### HKDF is not for passwords

HKDF is fast, and that is the problem: someone who steals the data tests billions of passwords. For a password, use a function that is slow on purpose, such as Argon2, bcrypt or PBKDF2. HKDF starts from a secret that is **already** strong: a random key, or the result of a key agreement.

### A KEM instead of key agreement

ML-KEM (FIPS 203) is a **key encapsulation mechanism**. Whoever has the public key generates a secret and its encapsulated form. Only the owner of the private key recovers it:

```java
KeyPair pair = KeyPairGenerator.getInstance("ML-KEM-768").generateKeyPair();

KEM kem = KEM.getInstance("ML-KEM");
KEM.Encapsulated sent = kem.newEncapsulator(pair.getPublic()).encapsulate();
SecretKey sender = sent.key();                 // stays here
byte[] onTheWire = sent.encapsulation();       // goes to the other side

SecretKey receiver = kem.newDecapsulator(pair.getPrivate()).decapsulate(onTheWire);
```

Both sides had the same 32 bytes. ML-DSA (FIPS 204) does the same for signatures, with the `Signature` API you already know.

### The price is the size

| Algorithm | Public key | Encapsulated or signature |
|---|---|---|
| X25519 | 44 bytes | 32 bytes |
| ML-KEM-768 | 1,206 bytes | 1,088 bytes |
| Ed25519 | 44 bytes | 64 bytes |
| ML-DSA-65 | 1,974 bytes | 3,309 bytes |

(Public keys in the format returned by `getEncoded()`, which includes a small header.)

It matters where space is short: a signed token in an HTTP header, a column in the database, a small device.

### TLS already does it, by default

You do not need to call ML-KEM to protect a connection. In the order of preference of the TLS groups:

```java
SSLContext.getDefault().getDefaultSSLParameters().getNamedGroups();
// [X25519MLKEM768, x25519, secp256r1, ...]
```

In a real TLS 1.3 connection between two sides in Java, the group chosen was `X25519MLKEM768`. It is **hybrid**: the secret depends on both X25519 and ML-KEM. To break it, someone would have to break both. If a flaw were found in the new algorithm, the old one would still protect.

The change was delivered in Java 27 (JEP 527), and the 25.0.5 update already had it on in our test. The initial releases of 25 may not. Check in yours with the line above. If the other side does not support it, the two agree on `x25519`, and the connection works as before.

To see which group was used:

```bash
java -Djavax.net.debug=ssl,handshake -jar app.jar 2>&1 | grep "named group"
```

Certificates continue with RSA or elliptic curves. It is less urgent: an old signature cannot be forged retroactively to read recorded traffic.

## Trade-offs

- **Migrate the exchange first, signatures later.** The risk of "record now, decrypt later" only exists for confidentiality.
- **Do not build a protocol with these pieces.** TLS, or a reviewed library, already combines them correctly. The direct API is for those who implement a protocol or need to follow a specification.
- **Hybrid instead of pure post-quantum.** It costs a few more bytes and gives protection against surprises in an algorithm with fewer years of analysis.
- **Keep the algorithm out of the code.** Store an identifier of the algorithm and of the key next to the encrypted data. Without it, changing in a few years will require guessing what each record used.
- **Larger first message.** The TLS client sends more than 1 KB extra. Old network equipment may have trouble with it. If a connection fails only with the hybrid group, compare by limiting the groups with `SSLParameters.setNamedGroups`.

## Documentation Links

- [Cryptographic Extraction and Key Derivation: The HKDF Scheme (Hugo Krawczyk, CRYPTO 2010)](https://eprint.iacr.org/2010/264) - paper
- [RFC 5869: HMAC-based Extract-and-Expand Key Derivation Function (HKDF)](https://www.rfc-editor.org/rfc/rfc5869) - doc
- [JEP 510: Key Derivation Function API](https://openjdk.org/jeps/510) - doc
- [JEP 496: Quantum-Resistant Module-Lattice-Based Key Encapsulation Mechanism](https://openjdk.org/jeps/496) - doc
- [JEP 527: Post-Quantum Hybrid Key Exchange for TLS 1.3](https://openjdk.org/jeps/527) - doc
- [NIST FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard](https://csrc.nist.gov/pubs/fips/203/final) - doc
