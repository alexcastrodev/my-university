---
version: 1.0
updatedAt: 2026-12-23
title: "Derivação de chaves e criptografia pós-quântica"
summary: "HKDF com a API padrão do Java 25: várias chaves a partir de um segredo, e por que ele não serve para senhas. E a criptografia pós-quântica: ML-KEM e ML-DSA, quanto custam em bytes, e a troca híbrida que o TLS do Java já faz por padrão, conferida em uma conexão real."
---
## Objective

Duas adições recentes à criptografia do Java resolvem problemas diferentes.

A primeira é a **derivação de chaves**: obter várias chaves de um segredo, uma para cada uso. O método é o HKDF, proposto por Hugo Krawczyk em 2010, e o Java 25 trouxe uma API padrão para ele (JEP 510).

A segunda é a **criptografia pós-quântica**. Um computador quântico grande o bastante quebraria RSA e curvas elípticas. Ele não existe hoje, mas o tráfego gravado hoje pode ser decifrado quando existir. Para dados que precisam continuar secretos por muitos anos, o problema já começou. O Java 24 trouxe ML-KEM e ML-DSA, e o TLS usa o primeiro de forma híbrida.

As saídas vêm do Java 25.0.5 e do 27.

## Use Cases

- **Uma chave mestra e vários usos**: cifra, autenticação, uma chave por cliente.
- **Protocolos que combinam um segredo** e precisam tirar dele chaves do tamanho certo.
- **Dados com sigilo longo**: saúde, contratos, segredos industriais.
- **Saber se as suas conexões TLS já usam a troca híbrida.**

## Deep Dive

### Derivar chaves com HKDF

Usar a mesma chave para cifrar e para autenticar é um erro clássico: uma falha em um uso alcança o outro. O HKDF dá chaves independentes a partir do mesmo segredo:

```java
KDF kdf = KDF.getInstance("HKDF-SHA256");

SecretKey encryption = kdf.deriveKey("AES",
        HKDFParameterSpec.ofExtract().addIKM(master).thenExpand("encryption".getBytes(UTF_8), 32));
SecretKey mac = kdf.deriveKey("HmacSHA256",
        HKDFParameterSpec.ofExtract().addIKM(master).thenExpand("mac".getBytes(UTF_8), 32));
```

O texto (`info`) identifica o uso. Textos diferentes dão chaves diferentes, e o mesmo texto dá sempre a mesma:

```
"encryption"  d5f40558e0d70418...
"mac"         60aeb8aee3f3d861...
"encryption"  d5f40558e0d70418...
```

Assim não é preciso guardar as chaves derivadas: só o segredo mestre e o nome de cada uso. O resultado foi conferido com o primeiro vetor de teste da RFC 5869, e bate.

São duas etapas. **Extract** concentra a aleatoriedade do segredo de entrada em uma chave uniforme, e **expand** produz quantos bytes você precisar. Se o segredo já é uma chave aleatória, `HKDFParameterSpec.expandOnly` basta.

### HKDF não serve para senhas

O HKDF é rápido, e esse é o problema: quem rouba os dados testa bilhões de senhas. Para uma senha, use uma função lenta de propósito, como Argon2, bcrypt ou PBKDF2. O HKDF parte de um segredo que **já** é forte: uma chave aleatória, ou o resultado de um acordo de chaves.

### Um KEM no lugar do acordo de chaves

O ML-KEM (FIPS 203) é um **mecanismo de encapsulamento de chave**. Quem tem a chave pública gera um segredo e a sua forma encapsulada. Só o dono da chave privada o recupera:

```java
KeyPair pair = KeyPairGenerator.getInstance("ML-KEM-768").generateKeyPair();

KEM kem = KEM.getInstance("ML-KEM");
KEM.Encapsulated sent = kem.newEncapsulator(pair.getPublic()).encapsulate();
SecretKey sender = sent.key();                 // fica aqui
byte[] onTheWire = sent.encapsulation();       // vai para o outro lado

SecretKey receiver = kem.newDecapsulator(pair.getPrivate()).decapsulate(onTheWire);
```

Os dois lados ficaram com os mesmos 32 bytes. O ML-DSA (FIPS 204) faz o mesmo para assinaturas, com a API `Signature` que você já conhece.

### O preço é o tamanho

| Algoritmo | Chave pública | Encapsulado ou assinatura |
|---|---|---|
| X25519 | 44 bytes | 32 bytes |
| ML-KEM-768 | 1.206 bytes | 1.088 bytes |
| Ed25519 | 44 bytes | 64 bytes |
| ML-DSA-65 | 1.974 bytes | 3.309 bytes |

(Chaves públicas no formato devolvido por `getEncoded()`, que inclui um pequeno cabeçalho.)

Importa onde o espaço é curto: um token assinado em um cabeçalho HTTP, uma coluna no banco, um dispositivo pequeno.

### O TLS já faz, por padrão

Você não precisa chamar o ML-KEM para proteger uma conexão. Na ordem de preferência dos grupos do TLS:

```java
SSLContext.getDefault().getDefaultSSLParameters().getNamedGroups();
// [X25519MLKEM768, x25519, secp256r1, ...]
```

Em uma conexão TLS 1.3 real entre dois lados em Java, o grupo escolhido foi o `X25519MLKEM768`. Ele é **híbrido**: o segredo depende do X25519 e do ML-KEM. Para quebrá-lo, alguém teria de quebrar os dois. Se uma falha fosse encontrada no algoritmo novo, o antigo ainda protegeria.

A mudança foi entregue no Java 27 (JEP 527), e a atualização 25.0.5 já a tinha ligada no nosso teste. As primeiras versões do 25 podem não ter. Confira na sua com a linha acima. Se o outro lado não suporta, os dois combinam `x25519`, e a conexão funciona como antes.

Para ver qual grupo foi usado:

```bash
java -Djavax.net.debug=ssl,handshake -jar app.jar 2>&1 | grep "named group"
```

Os certificados continuam com RSA ou curvas elípticas. É menos urgente: uma assinatura antiga não pode ser forjada em retrospecto para ler tráfego gravado.

## Trade-offs

- **Migre a troca de chaves primeiro, as assinaturas depois.** O risco de "gravar agora, decifrar depois" só existe para o sigilo.
- **Não monte um protocolo com essas peças.** O TLS, ou uma biblioteca revisada, já as combina do jeito certo. A API direta é para quem implementa um protocolo ou precisa seguir uma especificação.
- **Híbrido em vez de pós-quântico puro.** Custa alguns bytes a mais e protege contra surpresas em um algoritmo com menos anos de análise.
- **Deixe o algoritmo fora do código.** Guarde um identificador do algoritmo e da chave junto do dado cifrado. Sem ele, trocar daqui a alguns anos vai exigir adivinhar o que cada registro usou.
- **Primeira mensagem maior.** O cliente TLS envia mais de 1 KB extra. Equipamentos de rede antigos podem ter problema com isso. Se uma conexão falha só com o grupo híbrido, compare limitando os grupos com `SSLParameters.setNamedGroups`.

## Documentation Links

- [Cryptographic Extraction and Key Derivation: The HKDF Scheme (Hugo Krawczyk, CRYPTO 2010)](https://eprint.iacr.org/2010/264) - paper
- [RFC 5869: HMAC-based Extract-and-Expand Key Derivation Function (HKDF)](https://www.rfc-editor.org/rfc/rfc5869) - doc
- [JEP 510: Key Derivation Function API](https://openjdk.org/jeps/510) - doc
- [JEP 496: Quantum-Resistant Module-Lattice-Based Key Encapsulation Mechanism](https://openjdk.org/jeps/496) - doc
- [JEP 527: Post-Quantum Hybrid Key Exchange for TLS 1.3](https://openjdk.org/jeps/527) - doc
- [NIST FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard](https://csrc.nist.gov/pubs/fips/203/final) - doc
