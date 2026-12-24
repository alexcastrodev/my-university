---
version: 1.0
updatedAt: 2026-12-23
title: "Refinements e monkey patching seguro"
summary: Reabrir uma classe muda o programa inteiro, e em silêncio. Três formas mais seguras: prepend com verificação de versão, refinements que valem só em um arquivo, e não mexer na classe.
---
## Objective

Em Ruby você pode reabrir qualquer classe, inclusive `String`, e o programa inteiro enxerga a mudança. É poderoso, e é a origem de bugs difíceis de
localizar. Este concept mostra o que dá errado, e três formas mais seguras de fazer o mesmo: `prepend`, refinements, e não mudar a classe. Testado em
Ruby 4.0.10.

## Use Cases

- Corrigir um bug de uma gem antes de a versão nova sair.
- Acrescentar `100.reais` sem afetar o resto do programa.
- Descobrir quem mudou um método.
- Revisar a pasta `lib/core_ext` de um projeto antigo.

## Deep Dive

### O que pode dar errado

Dois arquivos definem o mesmo método. O último a ser carregado vence, em silêncio:

```ruby
class String; def to_slug = "A"; end
class String; def to_slug = "B"; end # in another gem

"x".to_slug # => "B"
```

O `ruby -w` avisa (`method redefined; discarding old aa`), e quase ninguém roda com ele. A ordem depende do carregamento das gems, então o comportamento
pode mudar depois de um `bundle update`.

Para achar o culpado, pergunte ao método:

```ruby
"x".method(:to_slug).source_location # => ["r8.rb", 27]
"x".method(:upcase).source_location  # => nil, it comes from Ruby itself, in C
String.ancestors.first(3)            # => [String, SlugExt, Comparable]
```

### O jeito antigo de estender: alias

```ruby
class Client
  alias_method :old_get, :get
  def get(path) = "[log] #{old_get(path)}"
end
```

Funciona uma vez. Se o mesmo código roda de novo, por um `load` duplicado ou uma segunda gem com o mesmo nome de alias, o método chama a si mesmo:
`SystemStackError: stack level too deep`.

### prepend: na frente, com super

```ruby
module ClientLogging
  def get(path) = "[log] #{super}"
end

Client.prepend(ClientLogging)

Client.new.get("/a")        # => "[log] GET /a"
Client.ancestors.first(2)   # => [ClientLogging, Client]
```

O original fica intacto, o `super` chega nele, e o módulo aparece em `ancestors` com nome. Com `include` não funcionaria: o módulo iria para trás da classe,
e o método original venceria.

### Um patch com prazo de validade

Ao corrigir uma gem, o perigo é o patch que continua ali depois que a gem mudou. Faça com que ele se recuse a carregar em uma versão que você não conferiu:

```ruby
# lib/patches/acme_client_timeout.rb
# Fixes the missing timeout. Remove when acme >= 2.4 (link to the pull request).
unless Gem.loaded_specs["acme"].version == Gem::Version.new("2.3.1")
  raise "acme changed version: review #{__FILE__}"
end

module AcmeClientTimeout
  def get(path, timeout: 5) = super
end

Acme::Client.prepend(AcmeClientTimeout)
```

O próximo `bundle update` falha na hora, no CI, com uma mensagem clara, e não em produção com um comportamento estranho. Guarde todos os patches em uma pasta,
um por arquivo.

### Refinements: só neste arquivo

```ruby
module MoneyFormat
  refine Integer do
    def reais = format("R$ %.2f", self / 100.0)
  end
end

using MoneyFormat
1050.reais                 # => "R$ 10.50"
[100, 200].map(&:reais)    # => ["R$ 1.00", "R$ 2.00"]
```

O `using` vale daquela linha até o fim do arquivo (ou do módulo em que foi escrito). Em outro arquivo, o método não existe:

```ruby
100.reais # NoMethodError: undefined method 'reais' for an instance of Integer
```

É o escopo do **código escrito**, não da execução. Isso surpreende: um método definido em outro arquivo não enxerga o refinement, mesmo quando chamado daqui.

```ruby
# helper.rb, without using
def helper(value) = value.reais

# main.rb, with using MoneyFormat
helper(100) # NoMethodError
```

### Quem enxerga um refinement

Resultados em Ruby 4.0.10, em um arquivo com `using`:

| Forma | Enxerga? |
| --- | --- |
| `100.reais` e `map(&:reais)` | sim |
| `send`, `public_send`, `method` | sim |
| `respond_to?` | sim |
| Interpolação `"#{100}"`, com um `to_s` refinado | sim |
| `[5].join`, com um `to_s` refinado | não, a chamada acontece dentro do Ruby |
| `Integer.instance_methods` e `100.methods` | não |

Algumas dessas respostas mudaram ao longo das versões do Ruby. Se você dá suporte às antigas, teste nelas.

O `using` só funciona no topo de um arquivo ou no corpo de um módulo. Dentro de um método ele lança `RuntimeError:
Module#using is not permitted in methods`. E refinar um método existente permite `super`, que chama o original.

A velocidade é a mesma: 23,1 ns por chamada de um método comum e 23,0 ns de um refinado.

### Muitas vezes, nenhum deles é necessário

```ruby
module Money
  def self.format(cents) = Kernel.format("R$ %.2f", cents / 100.0)
end

Money.format(1050)
```

Uma função em um módulo não tem escopo, ordem de carregamento nem surpresa. Qualquer editor acha a definição. A única perda é a aparência da chamada.

### Como escolher

1. Uma função ou um objeto seu, se for possível.
2. **Refinement**, se a sintaxe vale a pena e o uso está em poucos arquivos.
3. **`prepend`** com verificação de versão, para corrigir código que não é seu.
4. **Reabrir a classe**, só para um método que não existe, em uma aplicação, nunca em uma gem.

## Trade-offs

- **Refinements são pouco conhecidos.** Quem lê `100.reais` e não vê o `using` no topo vai perder tempo. Em uma gem, porém, eles são o jeito educado de estender uma
  classe do Ruby.
- **O Rails reabre classes o tempo todo**, com `2.days` e `blank?`. Funciona porque é documentado, testado e todo mundo conhece. O seu projeto não tem essas três
  vantagens.
- **O `prepend` depende da assinatura.** Se a gem muda os argumentos, o seu módulo quebra. Se ela renomeia o método, a sua versão chama um `super` que não existe, ou pior,
  nunca mais é chamada. É por isso que a verificação de versão existe.
- **Um patch é uma dívida com juros.** Envie a correção para o projeto, e anote o link no arquivo. O melhor patch é o que você apaga.

## Documentation Links

- [Refinements, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/syntax/refinements_rdoc.html) (doc)
- [Refinement, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Refinement.html) (doc)
- [Module: prepend and using, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Module.html) (doc)
