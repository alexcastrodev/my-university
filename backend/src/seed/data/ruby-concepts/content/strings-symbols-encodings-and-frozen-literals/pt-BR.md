---
version: 1.0
updatedAt: 2026-12-23
title: "Strings, símbolos, encodings e literais congelados"
summary: Uma string são bytes mais uma etiqueta que diz como lê-los, e quase todo texto quebrado é uma etiqueta errada. Também: quando usar símbolo, e o que muda com literais congelados.
---
## Objective

Em Ruby, uma string é uma sequência de bytes mais uma etiqueta que diz como lê-los: o
encoding. A maioria dos bugs de texto, do `Ã©` na tela ao `invalid byte sequence`, é uma
etiqueta errada. Este concept explica essa etiqueta, a diferença entre strings e símbolos, e
o que muda com literais congelados. Testado em Ruby 4.0.10.

## Use Cases

- Importar um CSV que mostra `JosÃ©` ou dá erro no meio.
- Comparar nomes que parecem iguais e não são.
- Decidir entre string e símbolo como chave de hash.
- Entender o aviso "literal string will be frozen in the future".

## Deep Dive

### Bytes, caracteres e o que a pessoa vê

```ruby
"é".size     # => 1
"é".bytesize # => 2
"é".bytes    # => [195, 169]
```

Um emoji de família é pior: um símbolo na tela, 5 caracteres e 18 bytes.

```ruby
family = "👨‍👩‍👧"
family.size                    # => 5
family.grapheme_clusters.size  # => 1
```

Então escolha a régua pelo limite: `bytesize` para uma coluna ou um protocolo, `size` para a
maioria das validações, `grapheme_clusters` para um contador que o usuário vê. Cortar por
bytes pode partir um caractere ao meio:

```ruby
"ação".byteslice(0, 2)                 # => "a\xC3"
"ação".byteslice(0, 2).valid_encoding? # => false
```

### Trocar a etiqueta ou converter

Estes dois métodos se parecem e fazem coisas opostas:

- `force_encoding` troca a etiqueta. Os bytes ficam.
- `encode` troca os bytes, para que o mesmo texto exista em outro encoding.

Um arquivo antigo em ISO-8859-1 tem o byte `E9` para `é`. Lido como UTF-8, é inválido:

```ruby
text = "caf\xE9"
text.valid_encoding? # => false
text =~ /c/          # ArgumentError: invalid byte sequence in UTF-8
```

Corrija dando a etiqueta certa e só então convertendo:

```ruby
text.dup.force_encoding("ISO-8859-1").encode("UTF-8") # => "café"
```

O famoso `Ã©` é o erro contrário: bytes UTF-8 que alguém leu como ISO-8859-1.

```ruby
"é".dup.force_encoding("ISO-8859-1").encode("UTF-8") # => "Ã©"
```

`text.encode("UTF-8")` não ajuda aqui. A string já diz que é UTF-8, então nada é convertido e
o byte inválido continua lá. Quando a origem é desconhecida e perder um caractere é
aceitável, use `scrub`:

```ruby
text.scrub("?") # => "caf?"
```

### Resolva na fronteira

Declare o encoding na leitura, e o resto do programa só vê UTF-8:

```ruby
File.read("old.csv", encoding: "ISO-8859-1:UTF-8") # converts while reading
File.read("excel.csv", encoding: "bom|utf-8")      # removes the BOM, if there is one
File.binread("photo.jpg")                          # no text, only bytes
```

O BOM é um caractere invisível que alguns programas gravam no começo do arquivo. Sem o
`bom|utf-8`, a primeira coluna não se chama `id`, e `row["id"]` devolve `nil`.

Juntar textos incompatíveis dá erro, o que é melhor do que misturá-los:

```ruby
"é" + "\xE9".b
# Encoding::CompatibilityError: incompatible character encodings: UTF-8 and BINARY (ASCII-8BIT)
```

### Iguais na tela, diferentes nos bytes

O `é` pode ser um caractere ou um `e` seguido de um acento:

```ruby
one = "é"
two = "e\u0301"
one == two                         # => false
one == two.unicode_normalize(:nfc) # => true
```

Acontece com nomes de arquivo do macOS e com texto colado de PDFs. Normalize antes de salvar
qualquer coisa que será comparada, como um login. Para ignorar maiúsculas e minúsculas, use
`casecmp?`, que conhece acentos: `"é".casecmp?("É")` é `true`.

### Símbolos são nomes

Um símbolo é um nome do seu programa: um método, uma opção, um estado. O mesmo símbolo é
sempre o mesmo objeto, e comparar dois é comparar identidade. Uma string é dado.

```ruby
:paid.equal?(:paid)   # => true
"paid".equal?("paid") # => false
{ "a" => 1 }[:a]      # => nil
```

A última linha é a armadilha mais comum: um JSON dá as chaves como strings, e o código procura
símbolos. Escolha um lado na fronteira, com `JSON.parse(body, symbolize_names: true)` quando
você conhece as chaves.

Símbolos criados a partir de texto são recolhidos pelo GC. Depois de criar 100.000 com
`to_sym` e rodar `GC.start`, não sobrou nenhum. O conselho antigo sobre vazamento de memória
se refere a versões anteriores ao Ruby 2.2.

### Literais congelados

Sem o comentário, cada execução de um literal cria uma string nova. Este método rodou 1.000
vezes:

```ruby
def a = "abc"
```

| Arquivo | Objetos criados |
| --- | --- |
| sem o comentário | 1.003 |
| com `# frozen_string_literal: true` | 3 |

Com o comentário, mudar o literal é um erro:

```ruby
# frozen_string_literal: true
x = "abc"
x << "d" # FrozenError: can't modify frozen String: "abc"
```

Quando você precisa mesmo de uma string que muda, escreva `+""` ou `String.new`. Texto com
interpolação, como `"a#{1}b"`, é sempre novo e não congelado.

Sem o comentário, o Ruby 4.0 ainda deixa mudar um literal. Ele só avisa quando os avisos de
descontinuação estão ligados:

```
$ ruby -W:deprecated file.rb
file.rb:3: warning: literal string will be frozen in the future
```

O plano é congelar por padrão um dia, sem versão definida. Rodar os testes com
`-W:deprecated` agora mostra o que quebraria.

### Juntar muito texto

O `+=` cria uma string nova a cada passo e copia tudo de novo. O `<<` aumenta a mesma. Juntar
20.000 pedaços de 10 caracteres levou 75,2 ms com `+=` e 1,0 ms com `<<`.

## Trade-offs

- **`scrub` e `undef: :replace` perdem dados.** São bons para um log ou uma busca. Para o nome
  de uma pessoa, recuse o arquivo e diga qual linha tem o problema.
- **`String.new` não é `""`.** Sem argumentos, ele nasce como BINARY, e um literal vazio nasce
  como UTF-8. Para acumular texto, use `+""`.
- **O comentário é ruído no topo de cada arquivo.** Em troca, encontra mudanças em strings
  compartilhadas e reduz alocações. O RuboCop pode exigi-lo, e o custo é quase zero.
- **Símbolos como chave são mais rápidos de escrever, nem sempre corretos.** Dados de fora, com
  nomes que você não controla, ficam melhor como strings.

## Documentation Links

- [String, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/String.html) (doc)
- [Encodings, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/language/encodings_rdoc.html) (doc)
- [Symbol, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Symbol.html) (doc)
- [Feature #20205: frozen string literals by default, Ruby bug tracker](https://bugs.ruby-lang.org/issues/20205) (doc)
