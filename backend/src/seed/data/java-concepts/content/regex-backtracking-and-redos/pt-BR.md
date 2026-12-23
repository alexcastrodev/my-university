---
version: 1.0
updatedAt: 2026-12-23
title: "Regex que trava o servidor: backtracking e ReDoS"
summary: "Um texto de 30 letras ocupou uma CPU por mais de 10 segundos, e 80 mil espaços levaram 15. O que o Java 9 já resolveu, o que continua aberto, e quatro defesas medidas."
---
## Objective

Em 20 de julho de 2016, o Stack Overflow ficou fora do ar por 34 minutos. A causa foi uma expressão regular que tirava espaços do começo e do fim de uma linha, e um post com cerca de 20.000 espaços seguidos. Nenhum ataque, nenhum bug no sentido comum: a expressão estava certa, e era lenta.

O motor do Java tenta um caminho, e quando falha volta e tenta outro. Isso se chama **backtracking**. Com algumas expressões, o número de caminhos cresce tanto que um texto curto ocupa uma CPU por minutos. Quando o texto vem de fora, isso é um ataque com nome: **ReDoS**.

Este conceito mostra, com tempos medidos no Java 25, quais expressões explodem, o que o JDK já resolve sozinho, e quatro defesas.

## Use Cases

- **Validar um campo** que qualquer pessoa preenche: e-mail, nome, telefone.
- **Revisar uma expressão** copiada da internet.
- **Processar logs** ou arquivos de texto com linhas de qualquer tamanho.
- **Deixar o usuário escrever a expressão**, em uma busca ou em uma regra de filtro.

## Deep Dive

### O que o Java já resolveu, e o que não

O exemplo clássico de ReDoS é `(a+)+`, contra muitas letras `a` e um `!` no fim. Existem inúmeras formas de dividir as letras entre as repetições, e o motor tentava todas:

| Expressão, com 30 letras | Java 8 | Java 25 |
|---|---|---|
| `(a+)+` | mais de 8 s | 0,4 ms |
| `([a-zA-Z0-9]+[._-]?)+@example\.com` | mais de 8 s | 0,3 ms |

Desde o Java 9, o motor lembra em quais posições uma repetição já falhou, e não tenta de novo. A maioria dos exemplos em artigos sobre ReDoS não funciona mais no Java atual. Isso dá uma falsa sensação de segurança, porque a proteção tem buracos:

| Expressão no Java 25 | Texto | Tempo |
|---|---|---|
| `([a-z]+)+\1!` | 25 letras | 503 ms |
| a mesma | 30 letras | **mais de 10 s** |
| `(.*a){12}` | 30 letras | 2,1 s |
| a mesma | 35 letras | **mais de 10 s** |

A primeira tem uma **retrorreferência** (`\1`), e nesse caso o JDK desliga a otimização: com ela, o resultado poderia sair errado. A segunda repete um `.*` 12 vezes.

### A lenta que ninguém vê: a quadrática

O caso do Stack Overflow não era exponencial. Para tirar espaços do fim, `\s+$` começa no primeiro espaço, vai até o último, não encontra o fim da linha, e recomeça do segundo espaço:

| Espaços seguidos de um `x` | `\s+$` com `find()` | `stripTrailing()` |
|---|---|---|
| 10.000 | 231 ms | 0,01 ms |
| 20.000 | 903 ms | menos de 0,01 ms |
| 40.000 | 3,9 s | menos de 0,01 ms |
| 80.000 | **15,3 s** | 0,01 ms |

O dobro do texto, quatro vezes o tempo. Passa em todos os testes, porque ninguém testa com 80.000 espaços. Dez requisições dessas ocupam dez CPUs.

### Também pode falhar antes de ficar lenta

`(a|b)*` parece inofensiva. Com um texto de 5.000 letras, ela lança `StackOverflowError`: cada volta de um grupo com alternativas usa mais pilha. `[ab]*` faz a mesma coisa, e aceitou 100.000 letras em 2 ms. Um `catch (Exception e)` não pega esse erro.

### Defesa 1: limite o tamanho

É a mais barata, e resolve o caso quadrático: com 1.000 caracteres, `\s+$` leva 2,5 ms. Um e-mail tem no máximo 254 caracteres, então confira **antes** da expressão:

```java
if (email.length() > 254 || !EMAIL.matcher(email).matches()) throw new InvalidEmail();
```

Com Bean Validation, `@Size` ao lado de `@Pattern` não garante isso: por padrão, as restrições rodam sem ordem definida. Use uma sequência de grupos, ou limite o tamanho do corpo.

O limite não resolve tudo: `([a-z]+)+\1!` trava com 30 letras.

### Defesa 2: escreva sem ambiguidade

A pergunta a fazer: **existe mais de uma forma de casar o mesmo texto?** Se há uma repetição dentro de outra, ou dois vizinhos que aceitam o mesmo caractere, a resposta costuma ser sim.

```java
"([a-zA-Z0-9]+[._-]?)+@"               // o separador é opcional: "aaa" pode ser dividido de muitas formas
"[a-zA-Z0-9]+([._-][a-zA-Z0-9]+)*@"    // o separador é obrigatório: só existe uma forma
```

Quando não dá para reescrever, o quantificador **possessivo** (`++`, `*+`) proíbe voltar: o que ele pegou, não devolve. `(?:[a-zA-Z0-9]++[._-]?)++@example\.com` recusou 5.000 letras em 0,8 ms. Teste os casos válidos de novo, porque um possessivo pode recusar algo que antes era aceito.

E muitas vezes a melhor expressão é nenhuma: `strip()`, `startsWith()`, `indexOf()`, `split()` por um caractere.

### Defesa 3: um motor que não volta

O RE2/J, do Google, segue todos os caminhos ao mesmo tempo, e o tempo dele é linear no tamanho do texto:

| | Java 25 | RE2/J 1.8 |
|---|---|---|
| `(.*a){12}`, 35 letras | mais de 10 s | 7 ms |
| `(.*a){12}`, 80.000 letras | | 39 ms |
| `\s+$`, 80.000 espaços | 15,3 s | 2,2 ms |
| uma expressão simples em uma linha de log | **47 ns** | 281 ns |

O preço: foi 6 vezes mais lento no caso simples, e não aceita retrorreferência (`invalid escape sequence: \1`). É a escolha certa quando **o usuário escreve a expressão**, porque aí não há revisão que proteja você.

### Defesa 4: um limite de tempo

A API do Java não tem limite de tempo, e interromper a thread não adianta: depois do `interrupt()`, ela continuava rodando. Um `Future.get` com limite de tempo devolve a resposta ao usuário, mas a CPU continua ocupada por trás.

O que funciona é entregar um texto que desiste sozinho, já que o motor lê cada caractere por `charAt`:

```java
record LimitedText(CharSequence text, long deadline) implements CharSequence {
    public char charAt(int i) {
        if (System.nanoTime() > deadline) throw new IllegalStateException("a regex demorou demais");
        return text.charAt(i);
    }
    public int length() { return text.length(); }
    public CharSequence subSequence(int a, int b) { return new LimitedText(text.subSequence(a, b), deadline); }
    public String toString() { return text.toString(); }
}

pattern.matcher(new LimitedText(input, System.nanoTime() + 100_000_000)).matches();
```

No teste, com 60 letras, parou em 100 ms. Ler o relógio a cada caractere tem um custo: na versão testada, fiz isso uma vez a cada 1.024 leituras.

### Como achar no código

Procure `Pattern.compile`, `matches(`, `replaceAll(`, `split(` e `@Pattern`, e olhe só as que recebem **texto de fora**. Para cada uma, escreva um teste com o pior texto que você consegue imaginar: muitos caracteres repetidos, e um no fim que faz falhar.

```java
@Test void rejects_a_hostile_text_quickly() {
    assertTimeoutPreemptively(Duration.ofMillis(200), () -> validator.isValid("a".repeat(5_000) + "!"));
}
```

Staicu e Pradel fizeram essa busca em JavaScript: com 25 falhas achadas em bibliotecas populares, 339 de 2.846 sites populares estavam vulneráveis a pelo menos uma.

## Trade-offs

- **O limite de tamanho é a primeira defesa, sempre.** Custa uma linha. As outras entram quando ele não basta.
- **Validar e-mail com uma expressão perfeita não vale a pena.** Confira que há algo, um `@` e mais alguma coisa, limite o tamanho, e mande uma mensagem de confirmação.
- **O RE2/J é mais uma dependência** e é mais lento nos casos simples. Use onde a expressão vem de fora, não em tudo.
- **Não confie só na versão do Java.** A otimização do Java 9 é um detalhe de implementação, e se desliga sem aviso quando alguém acrescenta um `\1`.
- **Compilar uma vez só** também importa: 378 ns compilando a cada vez, contra 56 ns com um `static final Pattern`.

## Documentation Links

- [OWASP: Regular expression Denial of Service](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS) - doc
- [Russ Cox: Regular Expression Matching Can Be Simple And Fast](https://swtch.com/~rsc/regexp/regexp1.html) - doc
- [Staicu and Pradel: Freezing the Web, a Study of ReDoS Vulnerabilities (USENIX Security 2018)](https://www.usenix.org/system/files/conference/usenixsecurity18/sec18-staicu.pdf) - doc
- [Stack Overflow: Outage Postmortem, July 20, 2016](https://stackstatus.tumblr.com/post/147710624694/outage-postmortem-july-20-2016) - doc
- [Java 25: java.util.regex.Pattern](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/regex/Pattern.html) - doc
- [RE2/J: linear time regular expression matching in Java](https://github.com/google/re2j) - doc
