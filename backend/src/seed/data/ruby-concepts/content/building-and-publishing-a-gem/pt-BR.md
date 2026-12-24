---
version: 1.0
updatedAt: 2026-12-23
title: "Criar e publicar uma gem"
summary: Fazer uma gem leva minutos; o trabalho vem depois, quando outros dependem dela. O arquivo esquecido que só falha depois de instalar, como escolher a próxima versão e como publicar com segurança.
---
## Objective

Uma gem é um arquivo compactado com código e uma descrição. Fazer uma leva minutos; o trabalho está no que vem depois, quando
outras pessoas dependem dela: versões, compatibilidade e publicação com segurança. Este concept monta uma gem pequena, olha dentro
do pacote, e mostra os erros que só aparecem na máquina de outra pessoa. Testado em Ruby 4.0.10 com Bundler 4.0.20.

## Use Cases

- Compartilhar código entre duas aplicações da empresa.
- Publicar uma biblioteca no RubyGems.
- Descobrir por que a gem funciona no projeto e falha depois de instalada.
- Decidir o número da próxima versão.

## Deep Dive

### O esqueleto

```bash
bundle gem brl --test=minitest --ci=github --linter=rubocop
```

O que importa no que é criado:

```
brl.gemspec            the description: name, version, files, dependencies
lib/brl.rb             the entry, loaded by `require "brl"`
lib/brl/version.rb     only the version number
sig/brl.rbs            types, optional
test/                  tests
Rakefile               the tasks: test, build, release
```

O código:

```ruby
# lib/brl.rb
require_relative "brl/version"

module Brl
  class Error < StandardError; end

  def self.format(cents)
    raise Error, "cents must be an Integer" unless cents.is_a?(Integer)

    "R$ #{cents / 100},#{(cents % 100).to_s.rjust(2, "0")}"
  end
end
```

Duas convenções estão ali. Tudo vive dentro de um módulo com o nome da gem, para não colidir com o código dos outros. E os erros têm
uma classe base, `Brl::Error`, então quem usa consegue tratar só o que vem daqui.

### O gemspec

```ruby
Gem::Specification.new do |spec|
  spec.name = "brl"
  spec.version = Brl::VERSION
  spec.authors = ["Ana"]
  spec.summary = "Formats Brazilian money"
  spec.homepage = "https://example.com/brl"
  spec.license = "MIT"
  spec.required_ruby_version = ">= 3.2.0"
  spec.metadata["rubygems_mfa_required"] = "true"

  spec.files = IO.popen(%w[git ls-files -z], chdir: __dir__, &:read).split("\x0").grep(%r{\A(lib|sig|README)})

  # spec.add_dependency "bigdecimal", ">= 4.0"
end
```

- **Dependências de quem usa** ficam aqui. As de quem desenvolve ficam no `Gemfile`.
- **Não feche a versão sem motivo.** O guia do RubyGems recomenda `>=`, porque você não sabe hoje o que a próxima versão maior
  vai quebrar. Uma versão exata em uma gem impede a aplicação de atualizar, e causa conflitos entre duas gems.
- **O `required_ruby_version`** deve ser o que o seu CI testa de verdade.

### Olhe dentro do pacote

```bash
gem build brl.gemspec
tar -xOf brl-0.1.0.gem data.tar.gz | tar -tz
```

```
README.md
lib/brl.rb
lib/brl/version.rb
sig/brl.rbs
```

A lista vem do `git ls-files`, ou seja, só do que o Git conhece. No teste, havia mais dois arquivos na pasta:

- `.env`, com um segredo, ficou de fora. Bom. Com `Dir["**/*"]`, comum em gems antigas, os arquivos visíveis iriam todos, inclusive os
  que você não pretendia publicar.
- `lib/brl/extra.rb`, novo e ainda não adicionado ao Git, **também ficou de fora, sem aviso**. No projeto os testes passam, e quem instala
  a gem recebe um `LoadError`.

Então o teste que vale é com a gem instalada, fora da pasta:

```bash
gem install --local ./brl-0.1.0.gem
cd / && ruby -e 'require "brl"; puts Brl.format(1005)' # => R$ 10,05
```

### Que número vem agora

Com versionamento semântico, `MAJOR.MINOR.PATCH` é uma promessa:

| Mudança | Exemplo | Próxima depois de 1.4.2 |
| --- | --- | --- |
| Correção, mesma interface | arredondamento errado | 1.4.3 |
| Algo novo, nada quebra | argumento opcional novo | 1.5.0 |
| Algo deixa de funcionar | método removido ou renomeado | 2.0.0 |

Os outros dependem disso no `~>`:

```ruby
Gem::Requirement.new("~> 1.2").satisfied_by?(Gem::Version.new("1.9"))   # => true
Gem::Requirement.new("~> 1.2.0").satisfied_by?(Gem::Version.new("1.3")) # => false
```

Aumentar a versão mínima do Ruby, mudar um valor padrão ou a classe de um erro também quebram alguém. Na dúvida, imagine a pessoa que roda
`bundle update` em uma sexta-feira.

Antes de remover, avise durante uma versão, com `warn "...", category: :deprecated`. Para testar uma mudança grande com voluntários, publique
`2.0.0.pre1`: as letras a tornam uma pré-versão, que só é instalada por quem pede.

### Publicar

O `bundle exec rake release` monta o pacote, cria a tag da versão no Git e envia os dois. A primeira versão pode sair da sua máquina. Para as
seguintes, prefira o CI com Trusted Publishing: o RubyGems confia em um workflow específico do seu repositório, e não existe chave permanente para
ser roubada.

Uma versão publicada nunca é substituída. Se saiu com defeito, publique a próxima. O `gem yank` remove uma versão, quebra o build de quem já a usa, e
não apaga as cópias já baixadas. Guarde para uma falha séria, e se um segredo vazou, troque o segredo.

Para código da empresa, existem servidores privados. Defina o `allowed_push_host` nos metadados: ele impede que um `gem push` distraído publique o
código para o mundo.

## Trade-offs

- **Uma gem custa mais do que uma pasta.** Cada mudança vira uma versão, uma publicação e uma atualização em cada aplicação. Enquanto só uma aplicação usa
  o código, deixe em `lib/`. Entre dois projetos do mesmo repositório, `path:` no Gemfile basta.
- **Cada dependência é herdada por todos.** Uma gem que traz o ActiveSupport para usar `blank?` cobra caro por uma pequena conveniência.
- **O que é público é difícil de retirar.** Todo método que alguém consegue chamar será chamado. Marque o que é interno com `private_constant` e
  `# :nodoc:`.
- **Publicar é um compromisso.** Virão perguntas, falhas de segurança e versões novas do Ruby. Diga no README o que as pessoas podem esperar.

## Documentation Links

- [Make your own gem, RubyGems Guides](https://guides.rubygems.org/make-your-own-gem/) (doc)
- [Specification Reference, RubyGems Guides](https://guides.rubygems.org/specification-reference/) (doc)
- [Versioning and compatibility, RubyGems Guides](https://guides.rubygems.org/versioning/) (doc)
- [Publishing your gem, RubyGems Guides](https://guides.rubygems.org/publishing/) (doc)
- [Trusted Publishing, RubyGems Guides](https://guides.rubygems.org/trusted-publishing/) (doc)
