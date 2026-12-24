---
version: 1.1
updatedAt: 2026-12-24
title: "GCD, Aritmética Modular e Exponenciação Modular Rápida"
description: "Elevar 7 à potência de 1 bilhão, uma multiplicação por vez, levou 3,7 segundos. Elevando ao quadrado, 0,0002 ms. É essa conta que torna possível a criptografia de um site."
---
## Objetivo

Calcule 7 à potência de 1 bilhão, e fique com o resto da divisão por um primo grande. Medido no Java 25:

| Como | Tempo |
|---|---|
| 1 bilhão de multiplicações | 3.733 ms |
| Elevando ao quadrado | **0,0002 ms** |

O segundo faz 43 multiplicações, e dá o mesmo resultado. Sem esse truque, o RSA não existiria: lá, o expoente tem mais de **600 dígitos**.

Esta lição mostra duas ideias muito antigas que são usadas todos os dias: o máximo divisor comum e a exponenciação rápida.

## Casos de Uso

- Criptografia e assinaturas digitais: RSA, Diffie-Hellman.
- Simplificar frações, e proporções como 1920 × 1080 para 16 × 9.
- Descobrir quando dois eventos que se repetem acontecem juntos.

## Aprofundamento

### Máximo divisor comum

Qual é o maior número que divide 1071 e 462? Euclides, há mais de 2.000 anos, percebeu: se um número divide os dois, ele também divide o **resto** de um pelo outro. Então troque o maior pelo resto:

| a | b | Resto |
|---|---|---|
| 1071 | 462 | 147 |
| 462 | 147 | 21 |
| 147 | 21 | 0 |

Quando o resto chega a 0, a resposta é o último divisor: **21**.

Com dois números perto de 1 bilhão, tentar todos os divisores levou 531 ms. Euclides precisou de 16 passos. O pior caso para números que cabem em um `long` foi de 90 passos, com dois vizinhos da sequência de Fibonacci.

### Exponenciação por quadrados

Para calcular 7¹³, não são necessárias 12 multiplicações. Calcule 7², 7⁴ e 7⁸, sempre elevando o anterior ao quadrado. Como 13 = 8 + 4 + 1:

`7¹³ = 7⁸ × 7⁴ × 7¹`

O 13 em binário é `1101`. Cada `1` diz qual potência é usada.

```java
static long gcd(long a, long b) { return b == 0 ? a : gcd(b, a % b); }

static long power(long base, long exponent, long mod) {    // mod up to about 3 billion
    long result = 1 % mod;
    base %= mod;
    while (exponent > 0) {
        if ((exponent & 1) == 1) result = result * base % mod;    // this bit is on
        base = base * base % mod;                                 // square
        exponent >>= 1;
    }
    return result;
}
```

Dobrar o expoente acrescenta só um passo.

### Sempre tire o resto

O número 7 à potência de 1 bilhão tem 845 milhões de dígitos. Mas, se você só quer o resto no fim, pode tirá-lo a **cada** multiplicação. O resultado é o mesmo, e os números continuam pequenos.

Atenção ao limite: `result * base` precisa caber em um `long`. Com um `mod` de até cerca de 3 bilhões, cabe. Com maiores, estoura **sem avisar**. Use `BigInteger.modPow`.

### Onde o RSA usa isso

Com uma chave de 2.048 bits, usando `BigInteger`:

| Operação | Expoente | Tempo |
|---|---|---|
| Cifrar | 65.537 | 0,027 ms |
| Decifrar | 2.045 bits | 1,91 ms |

As duas são o `power` desta lição, com números grandes. Decifrar é cerca de 70 vezes mais lento porque o expoente é enorme. Por isso um servidor sofre mais que o cliente ao abrir uma conexão com RSA.

A segurança vem da direção contrária: para quem não tem a chave, é preciso fatorar um número de 617 dígitos, e ninguém sabe fazer isso rápido em um computador comum.

## Trade-offs

- **Não escreva a sua própria criptografia**: o código acima leva tempos diferentes para chaves diferentes, e só isso já pode revelar a chave. Use `Cipher` e `Signature` do Java.
- **Números negativos**: em Java, `-7 % 3` é `-1`. Use `Math.floorMod`, que dá 2.
- **Mínimo múltiplo comum**: é `a / gcd(a, b) * b`. Divida primeiro, para evitar estouro.
- **Dividir com restos não funciona direto**: é preciso o inverso modular. Em Java, é `BigInteger.modInverse`.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4ª Edição (MIT Press, 2022) — Capítulo 31 "Number-Theoretic Algorithms", Seções 31.2 "Greatest common divisor", 31.3 "Modular arithmetic", e a parte de exponenciação por quadrados sucessivos da 31.6 "Powers of an element", pp. 911-924, 932-936 — book
- [Java Platform SE — `BigInteger.modPow(BigInteger, BigInteger)`](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/math/BigInteger.html#modPow(java.math.BigInteger,java.math.BigInteger)) — doc
