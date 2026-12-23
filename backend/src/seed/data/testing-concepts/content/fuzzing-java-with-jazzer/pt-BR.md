---
version: 1.0
updatedAt: 2026-12-23
title: "Fuzzing em Java com Jazzer"
summary: "Em 10 segundos, 3 milhões de entradas aleatórias não passaram do cabeçalho. O Jazzer achou o defeito em menos de 2 segundos, porque observa o que cada entrada executa. E a falha vira um teste."
---
## Objective

Achar entradas que quebram o seu código e em que ninguém pensaria. Um **fuzzer** gera milhões de entradas e observa a que partes do código cada uma chega, para ir cada vez mais fundo. Em Java, a ferramenta é o **Jazzer**, e ele roda dentro do JUnit.

## Use Cases

- Código que lê dados vindos de fora: arquivos, mensagens, protocolos, tokens.
- Um parser escrito à mão.
- Bibliotecas que recebem entradas de usuários que você não controla.

## Deep Dive

### De onde veio

Em 1990, Barton Miller e os seus alunos enviaram caracteres aleatórios aos utilitários de vários sistemas UNIX, e muitos deles caíram. A ideia continua a mesma. O que mudou é que hoje o fuzzer olha dentro do programa.

### O código a testar

Um pequeno formato binário: as letras `MSG1`, um tipo, a quantidade de campos e, para cada campo, o tamanho em dois bytes e o texto.

```java
public static Message decode(byte[] data) {
    if (data.length < 6 || data[0] != 'M' || data[1] != 'S' || data[2] != 'G' || data[3] != '1')
        throw new IllegalArgumentException("not a message");
    var in = ByteBuffer.wrap(data, 4, data.length - 4);
    int type = in.get();
    int count = in.get();
    var fields = new ArrayList<String>();
    for (int i = 0; i < count; i++) {
        if (in.remaining() < 2) throw new IllegalArgumentException("truncated");
        int size = in.getShort();
        if (size > in.remaining()) throw new IllegalArgumentException("truncated");
        var text = new byte[size];
        in.get(text);
        fields.add(new String(text, UTF_8));
    }
    return new Message(type, fields);
}
```

Ele confere o cabeçalho, o fim dos dados e o tamanho. Parece cuidadoso. Há um defeito.

### O aleatório puro não chega lá

Enviando bytes aleatórios por 10 segundos: **3 milhões de entradas, nenhuma passou do cabeçalho**. A chance de acertar quatro letras é de 1 em 4 bilhões.

### Com o Jazzer

```java
class MessageFuzzTest {
    @FuzzTest(maxDuration = "40s")
    void decode(byte @NotNull [] data) {
        try {
            Message.decode(data);
        } catch (IllegalArgumentException expected) { }   // recusar é o comportamento correto
    }
}
```

```bash
JAZZER_FUZZ=1 mvn test -Dtest=MessageFuzzTest
```

Em menos de 2 segundos, e com cerca de 73 mil execuções:

```
java.lang.NegativeArraySizeException: -6563
    at x.Message.decode(Message.java:14)
Base64: TVNHMQok5l0K
```

Os nove bytes são `M S G 1`, tipo 10, 36 campos e o tamanho `e6 5d`. Como `getShort` tem sinal, isso é **-6563**. Um número negativo passa por `size > in.remaining()`, e criar o array falha.

### Como ele adivinhou o cabeçalho

O Jazzer muda o bytecode para registrar quais caminhos cada entrada executa. Uma entrada que chega um passo além é guardada e vira a base das próximas. Ele também observa as comparações: quando o código compara com `'M'`, ele tenta `M`.

A verificação é quase sempre a mesma: **nenhuma exceção inesperada**. Dá para pedir mais: `decode(encode(m))` é igual a `m`, ou duas implementações dão a mesma resposta.

### A falha vira um teste

Guarde os bytes na pasta que o teste procura:

```
src/test/resources/x/MessageFuzzTestInputs/decode/negative-size
```

Sem a variável `JAZZER_FUZZ`, o mesmo `@FuzzTest` executa só os arquivos dessa pasta, como um teste normal e rápido. Com o defeito, ele falha. Com a correção, passa:

```java
int size = Short.toUnsignedInt(in.getShort());
```

Depois da correção, o fuzzer rodou mais 40 segundos: 10 milhões de execuções, nenhuma falha.

### Um detalhe da instalação

Com o JUnit 6 declarado diretamente e o Jazzer 0.30, o Maven misturou versões do JUnit e nenhum teste foi descoberto ("failed to discover tests"). Importar o `junit-bom` em `dependencyManagement` alinhou as versões.

### Onde rodar

- **Em cada build**: só os arquivos guardados. Leva um segundo.
- **Toda noite**: de 10 a 30 minutos com `JAZZER_FUZZ=1`, guardando as entradas geradas de uma noite para a outra.
- **Código aberto**: o OSS-Fuzz, do Google, roda de graça para projetos aceitos.

### Além das exceções

O Jazzer também reconhece alguns comportamentos perigosos, como desserializar dados controlados pela entrada ou executar um comando com eles. E uma entrada que demora demais ou usa memória demais também é um achado: é uma negação de serviço com poucos bytes.

## Trade-offs

- **Só acha o que consegue perceber.** Um valor errado sem exceção passa despercebido. Escreva uma verificação sempre que puder.
- **Não tem fim.** Dez milhões de execuções sem falha são um bom sinal, não uma prova.
- **Precisa de código rápido e isolado.** Banco, rede ou estado global deixam cada execução lenta e as falhas impossíveis de repetir. Teste o parser, não o endpoint.
- **Para regras de negócio rende pouco.** Ali, exemplos, propriedades e relações metamórficas são melhores (veja `metamorphic-testing`).
- **O melhor é não ter um parser próprio.** Uma biblioteca madura já passou por isso durante anos.

## Documentation Links

- [Jazzer](https://github.com/CodeIntelligenceTesting/jazzer) - doc
- [Barton Miller, Lars Fredriksen e Bryan So, "An empirical study of the reliability of UNIX utilities", Communications of the ACM, 1990](https://doi.org/10.1145/96267.96279) - paper
- [The Fuzzing Book](https://www.fuzzingbook.org/) - doc
- [OSS-Fuzz](https://google.github.io/oss-fuzz/) - doc
