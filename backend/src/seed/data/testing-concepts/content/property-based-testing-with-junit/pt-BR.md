---
version: 1.0
updatedAt: 2026-12-24
title: "Testes Baseados em Propriedades com JUnit"
summary: "Três exemplos passaram, e uma propriedade com 1.000 casos aleatórios achou dois problemas, até chegar a uma única aspa. Como escrever uma só com o JUnit, como escolher as entradas, e como reduzir uma falha."
---
## Objective

Um teste de exemplo diz: "para esta entrada, esta saída". Ele só acha os erros que você imaginou. Um **teste baseado em propriedades** diz algo que é verdade para **qualquer** entrada, e o computador cria as entradas.

Esta lição testa um escritor de CSV. Três exemplos passaram. Uma propriedade, com 1.000 casos aleatórios, achou dois problemas em menos de 0,1 segundo. E entregou o menor exemplo que falha: uma única aspa.

Tudo aqui usa só o JUnit e 20 linhas de Java, executado com JUnit 6.1.3 e Java 25.

## Use Cases

- Funções que vão e voltam: escrever e ler, cifrar e decifrar, comprimir e descomprimir.
- Contas com regras: as partes somam o total, o resultado está em ordem.
- Trocar uma versão lenta e simples por uma rápida: as duas precisam dar o mesmo resultado.

## Deep Dive

### Três testes verdes

O método junta campos com vírgulas. Se um campo tem uma vírgula, ele vai entre aspas:

```java
static String write(List<String> fields) {
    return fields.stream()
            .map(f -> f.contains(",") ? "\"" + f + "\"" : f)
            .collect(Collectors.joining(","));
}
```

E os testes passam:

```java
@Test
void examples() {
    assertEquals(List.of("ana", "10"), Csv.read(Csv.write(List.of("ana", "10"))));
    assertEquals(List.of("silva, ana", "10"), Csv.read(Csv.write(List.of("silva, ana", "10"))));
    assertEquals(List.of("", ""), Csv.read(Csv.write(List.of("", ""))));
}
```

Você vê o que falta? É difícil, porque quem escreve o código e o teste esquece as mesmas coisas.

### Uma propriedade

Em vez de pensar em casos, pense em uma **regra**: ler o que foi escrito devolve os mesmos campos.

```java
@Test
void readingGivesBackWhatWasWritten() {
    Property.forAll(CsvTest::fields, CsvTest::smaller, f -> Csv.read(Csv.write(f)).equals(f));
}
```

A regra não tem valor esperado. Ela serve para qualquer lista.

### Criando as entradas

```java
static List<String> fields(Random random) {
    return Stream.generate(() -> text(random)).limit(random.nextInt(1, 6)).toList();
}

static String text(Random random) {
    return random.ints(random.nextInt(8), 0, 5)
            .mapToObj(i -> "ab ,\"".substring(i, i + 1))       // few letters, and the dangerous ones
            .collect(Collectors.joining());
}
```

A semente (seed) torna tudo repetível: a semente 0 sempre cria a mesma lista.

### O motor, só com Java

```java
class Property {
    static <T> void forAll(Function<Random, T> generate, Function<T, Stream<T>> smaller, Predicate<T> rule) {
        for (long seed = 0; seed < 1_000; seed++) {
            T first = generate.apply(new Random(seed));
            if (holds(rule, first)) continue;
            T small = first;
            while (true) {                                     // look for a simpler case that also fails
                var next = smaller.apply(small).filter(v -> !holds(rule, v)).findFirst();
                if (next.isEmpty()) break;
                small = next.get();
            }
            fail("seed " + seed + "\n  smallest: " + small + "\n  original: " + first);
        }
    }

    private static <T> boolean holds(Predicate<T> rule, T value) {
        try { return rule.test(value); } catch (RuntimeException e) { return false; }
    }
}
```

Quando algo falha, ele não entrega o primeiro caso. Ele **reduz**: tira um campo ou uma letra, e vê se ainda falha. Repete até não conseguir tirar mais nada. O teste diz como reduzir:

```java
static Stream<List<String>> smaller(List<String> fields) {      // without one field, or without one letter
    var out = new ArrayList<List<String>>();
    for (int i = 0; i < fields.size(); i++) {
        var fewer = new ArrayList<>(fields);
        String field = fewer.remove(i);
        if (!fewer.isEmpty()) out.add(fewer);
        for (int c = 0; c < field.length(); c++) {
            var shorter = new ArrayList<>(fields);
            shorter.set(i, field.substring(0, c) + field.substring(c + 1));
            out.add(shorter);
        }
    }
    return out.stream();
}
```

### O que ele achou

**Primeiro: a lista vazia.** Na primeira versão, o gerador também criava listas sem nenhum campo:

```
seed 0
  smallest: []
  original: []
```

Uma lista vazia e uma lista com um texto vazio dão a mesma linha. Então é impossível saber qual era. Isso não é um erro no código: é uma **pergunta que ninguém tinha feito**. Aqui, a decisão foi que uma linha sempre tem pelo menos um campo, e o gerador passou a criar de 1 a 5.

**Segundo: a aspa.**

```
seed 0
  smallest: ["]
  original: [" a,bb]
```

O método só procurava vírgulas. Uma aspa dentro de um campo precisa ser dobrada:

```java
.map(f -> f.contains(",") || f.contains("\"") ? "\"" + f.replace("\"", "\"\"") + "\"" : f)
```

Com isso, os 1.000 casos passam, em cerca de 1 ms.

A redução vale ouro. Peguei 2.000 falhas diferentes, com 16 caracteres em média. **Todas** foram reduzidas ao mesmo `["]`.

### O gerador decide tudo

Testei a versão com o erro usando 1 milhão de casos de cada gerador:

| Letras usadas | Casos que falham | Primeira falha |
|---|---|---|
| 5 escolhidas: `a`, `b`, espaço, vírgula, aspa | 67% | semente 0 |
| Caracteres ASCII | 3% | semente 11 |
| Quase qualquer caractere Unicode | 0,004% | semente **30.966** |
| Só de `a` a `z` | **0%** | nunca |

"Mais aleatório" não é melhor. Com qualquer caractere, 1.000 casos passariam, e você confiaria no código. Escolha poucos valores, e ponha os perigosos entre eles: vazio, zero, negativo, repetido, o próprio separador.

### Como achar propriedades

| Tipo | Exemplo |
|---|---|
| Ir e voltar | `read(write(x)) = x` |
| Algo que não muda | ordenar mantém os mesmos elementos |
| Fazer duas vezes é igual a uma | tirar repetidos, normalizar |
| Dois caminhos, mesmo resultado | a versão rápida e a simples |
| Fácil de conferir, difícil de calcular | a rota achada realmente liga as duas cidades |

"Não lança exceção" é a mais fraca, mas já é um começo.

### Usando uma biblioteca

- O **jqwik** é o mais conhecido em Java. Tem geradores prontos, e reduz sozinho. Três coisas para saber em dezembro de 2026: o projeto diz que está em **modo de manutenção**, a versão atual usa a plataforma do JUnit 5, e os autores pedem que agentes de IA para código não o usem.
- Se as entradas são bytes ou textos vindos de fora, veja o [fuzzing com Jazzer](fuzzing-java-with-jazzer): ele observa a que partes do código cada entrada chega.

Para poucas propriedades, as 20 linhas acima bastam.

## Trade-offs

- **Não substitui os exemplos**: eles mostram como usar o código, e são mais fáceis de ler. Fique com os dois.
- **Guarde a falha**: quando ele achar um erro, escreva um teste de exemplo com o menor caso.
- **Sementes fixas ou novas**: as fixas nunca falham de surpresa na CI, mas testam sempre a mesma coisa. Uma opção é usar fixas na CI, e novas toda noite, sempre mostrando a semente.
- **Não copie o código no teste**: se a regra repete a conta, ela tem os mesmos erros.
- **Quando não há uma regra clara**, compare duas execuções: é o [teste metamórfico](metamorphic-testing).

## Documentation Links

- [Claessen e Hughes, "QuickCheck: a lightweight tool for random testing of Haskell programs", ICFP 2000](https://doi.org/10.1145/351240.351266)
- [John Hughes, "How to Specify It!", 2020](https://doi.org/10.1007/978-3-030-47147-7_4)
- [Guia do jqwik](https://jqwik.net/docs/current/user-guide.html)
