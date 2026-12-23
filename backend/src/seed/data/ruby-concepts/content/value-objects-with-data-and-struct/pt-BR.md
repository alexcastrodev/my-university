---
version: 1.0
updatedAt: 2026-12-23
title: "Objetos de valor com Data e Struct"
summary: Um objeto definido pelo que contém, e não por quem é. O que o Data garante, os três bugs que o Struct permite, e quanto custa criar cada um comparado com uma classe e um hash.
---
## Objective

Um objeto de valor é um objeto pequeno definido pelo que contém, e não por quem é: uma
quantia em dinheiro, um período, uma coordenada. Dois deles com o mesmo conteúdo são o
mesmo valor. O Ruby tem o `Data`, feito para isso, e o `Struct`, que parece igual e faz
promessas diferentes. Este concept compara os dois com uma classe comum e com um hash.
Testado em Ruby 4.0.10.

## Use Cases

- Trocar um par de argumentos soltos, como `cents` e `currency`, que sempre andam juntos.
- Devolver dois ou três valores de um método sem um hash anônimo.
- Usar uma chave composta em um hash.
- Decidir se um `Struct` antigo deve virar um `Data`.

## Deep Dive

### Data em uma linha

```ruby
Point = Data.define(:x, :y)

a = Point.new(1, 2)
b = Point.new(x: 1, y: 2)
a == b       # => true
a.frozen?    # => true
{ a => :here }[b] # => :here
```

Você ganha construtor, leitores, igualdade por conteúdo, `to_h` e um `inspect` legível.
Não há setters, e um campo faltando ou desconhecido é um erro:

```ruby
Point.new(1)          # ArgumentError: missing keyword: :y
Point.new(x: 1, z: 2) # ArgumentError
a.x = 5               # NoMethodError: undefined method 'x='
```

Compare com um hash, em que `{ x: 1 }[:z]` devolve `nil` e o erro aparece longe da causa.

### Regras no construtor

Argumentos posicionais e nomeados chegam ao `initialize` como nomeados. Um método só basta
para converter, validar e dar valores padrão:

```ruby
Money = Data.define(:cents, :currency) do
  def initialize(cents:, currency: "BRL")
    super(cents: Integer(cents), currency: currency.to_s.upcase.freeze)
  end

  def +(other)
    raise ArgumentError, "currency mismatch" unless currency == other.currency

    with(cents: cents + other.cents)
  end
end

Money.new(1000)                         # => #<data Money cents=1000, currency="BRL">
Money.new(cents: "1000", currency: :usd) # => #<data Money cents=1000, currency="USD">
Money.new(1) + Money.new(2, "USD")      # ArgumentError: currency mismatch
```

Daqui em diante, quem recebe um `Money` não precisa conferir de novo. Esse é o maior ganho:
a regra mora onde o valor nasce.

### Mudar é fazer outro

O `with` devolve uma cópia com alguns campos trocados, e passa pelas mesmas regras:

```ruby
Money.new(1).with(cents: 5)     # => #<data Money cents=5, currency="BRL">
Money.new(1).with(cents: "abc") # ArgumentError: invalid value for Integer(): "abc"
```

### O congelamento é raso

O `Data` congela a si mesmo, não o que está dentro:

```ruby
Post = Data.define(:tags)
post = Post.new(tags: ["a"])
post.tags << "b"
post # => #<data Post tags=["a", "b"]>
```

Se um campo é um array, um hash ou uma string, congele no `initialize`, como o `Money` faz
com a moeda.

### Onde o Struct é diferente

O `Struct` é mais antigo e mutável. Três diferenças causam bugs reais. Um campo que falta
vira `nil`:

```ruby
Pair = Struct.new(:cents, :currency)
Pair.new(1) # => #<struct Pair cents=1, currency=nil>
```

Uma chave que muda se perde, porque o valor de hash é calculado a partir do conteúdo:

```ruby
prices = {}
pair = Pair.new(1, "BRL")
prices[pair] = :v
pair.cents = 2
prices[pair] # => nil
prices.size  # => 1, the entry is there and cannot be found
```

E um `Struct` se comporta como coleção. Ele inclui `Enumerable` e tem `to_a`, então
`Array(pair)` o desmonta em `[1, "BRL"]`, enquanto `Array(money)` devolve uma lista com um
`Money`.

Use `Struct` quando quiser um registro mutável, em geral dentro de um método ou de um
teste.

### No pattern matching

Os dois funcionam com `case/in`, por nome ou por posição:

```ruby
case Money.new(500)
in { cents: 0 }                    then "free"
in { cents: Integer => c, currency: "BRL" } then "R$ #{c / 100}"
end
```

### Quanto custa

Tempo médio para criar um objeto, com um milhão de repetições:

| Forma | Tempo |
| --- | --- |
| Hash `{ cents: 1, currency: 2 }` | 38 ns |
| Classe comum | 57 ns |
| `Struct` | 67 ns |
| `Data` | 207 ns |
| `Money`, com as regras acima | 370 ns |

Criar um `Data` é cerca de três vezes mais lento do que criar um `Struct`. Para uma
requisição web que cria algumas centenas, isso é menos de um décimo de milissegundo. Em um
laço sobre milhões de linhas, meça.

Na memória a ordem muda: `Struct`, `Data` e a classe usaram 40 bytes com dois campos, e o
hash usou 160.

## Trade-offs

- **Ele não vira JSON sozinho.** Com o `json` padrão, o `to_json` de um `Data` dá uma string
  com o `inspect`. Chame `to_h` antes.
- **A igualdade é por conteúdo, com um detalhe.** Para um `Data` de um campo, `1` e `1.0` são
  iguais com `==` e diferentes com `eql?`, que é o que os hashes usam.
- **Nem todo grupo de campos é um valor.** Um usuário com o mesmo nome e idade de outro não é
  o mesmo usuário. Se ele tem uma identidade que sobrevive à mudança, é uma entidade, e uma
  classe normal ou um model o representa melhor.
- **Mais nomes no código.** O `Money` compensa porque tem regras e aparece em muitos lugares.
  Para um valor usado uma vez, duas variáveis locais bastam.

## Documentation Links

- [Data, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Data.html) (doc)
- [Struct, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Struct.html) (doc)
- [Value Object, Martin Fowler](https://martinfowler.com/bliki/ValueObject.html) (doc)
