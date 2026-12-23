---
version: 1.0
updatedAt: 2026-12-23
title: "Cadeia de suprimentos de gems: cooldown, checksums e Trusted Publishing"
summary: Instalar uma gem executa código de outra pessoa na sua máquina. Veja o Bundler barrar um arquivo trocado, segurar uma versão nova demais e ignorar uma gem impostora, com saídas reais.
---
## Objective

Instalar uma gem executa o código de outra pessoa na sua máquina, com os seus
privilégios, muitas vezes antes de a sua aplicação carregá-la. A pergunta sobre a
cadeia de suprimentos, portanto, não é "esta gem é boa?", e sim "este é o arquivo
que o autor quis publicar, e alguém já teve tempo de olhar para ele?". Este
conceito cobre as quatro defesas que vêm com o RubyGems e o Bundler: checksums no
lockfile, um cooldown para versões novas, uma origem por gem, e Trusted Publishing
para quem publica gems. As saídas são do Bundler 4.0.20 no Ruby 4.0.10, contra um
pequeno servidor de gems local montado para fazer o papel do atacante.

## Use Cases

- Definir a política de dependências de um projeto novo, ou reforçar a de um
  existente.
- Misturar o rubygems.org com um servidor privado sem risco de troca de nomes.
- Instalar uma correção de segurança urgente com um cooldown ativo.
- Tirar a publicação de uma gem de uma chave de API no notebook e levar para um
  workflow de CI.
- Entender um erro de "mismatched checksums" em vez de silenciá-lo.

## Deep Dive

### Como os ataques acontecem

Dois estudos olharam pacotes maliciosos no npm, no PyPI e no RubyGems:

- Ohm e colegas reuniram 174 pacotes maliciosos usados em ataques reais. 61%
  dependiam de typosquatting, um nome quase igual ao de um pacote popular, e 56%
  disparavam o ataque durante a instalação.
- Duan e colegas reportaram 339 novos pacotes maliciosos, e os registros
  confirmaram 278 deles (82%).

O outro caminho é a conta roubada. Em 2019 alguém publicou o `rest-client` 1.6.13
com um backdoor (CVE-2019-15224), e o `strong_password` 0.0.7 também foi uma versão
sequestrada (CVE-2019-13354). Nesses casos o nome estava certo e o arquivo estava
errado.

Uma gem não precisa ser carregada para executar. Uma extensão nativa roda o
`extconf.rb` na hora da instalação:

```ruby
# ext/extconf.rb de qualquer gem
File.write("/tmp/ran-at-install", ENV["USER"].to_s) # roda durante o `gem install`
require "mkmf"
create_makefile("demo")
```

### Checksums: a mesma versão tem que ser o mesmo arquivo

O Bundler registra o SHA-256 de cada gem no `Gemfile.lock`:

```
CHECKSUMS
  tinyfmt (1.2.0) sha256=ab3bc10c7ce1d87fe8fed3784a7860006fbff4b85af99aa595232fe6c5144e48
```

Depois troquei o arquivo no servidor, mantendo a versão 1.2.0, e instalei de novo
numa máquina limpa:

```
Bundler found mismatched checksums. This is a potential security risk.
tinyfmt (1.2.0)
sha256=ab3bc10c7ce1d87fe8fed3784a7860006fbff4b85af99aa595232fe6c5144e48
    from the lockfile CHECKSUMS at Gemfile.lock:14:19
tinyfmt (1.2.0)
sha256=2ca49c38ae289479642b5e3ab56e5514ee6558384ae056b2a7699aacdb5ff48a
    from the API at http://127.0.0.1:9001/
```

O código de saída foi 37 e nada foi instalado. Com o mesmo lockfile, mas sem a
seção `CHECKSUMS`, o Bundler instalou o arquivo trocado sem dizer nada. Lockfiles
novos já têm a seção, os antigos não ganham sozinhos:

```bash
bundle lock --add-checksums
```

Rode isso a partir de um estado em que você confia: o comando registra o que o
servidor estiver entregando agora.

### Cooldown: deixe os outros acharem o problema primeiro

Um checksum prova que o arquivo não mudou. Ele não ajuda se a versão já nasceu
maliciosa. Um cooldown faz o Bundler ignorar versões com menos de N dias quando
resolve as dependências:

```ruby
source "https://rubygems.org", cooldown: 7
```

Com as versões 1.0.0 (400 dias), 1.1.0 (30 dias) e 1.2.0 (1 dia):

```
Installing tinyfmt 1.1.0
The following gem versions were skipped by the cooldown setting:
  * tinyfmt 1.2.0 (available in 6 days), resolved 1.1.0 instead
```

O `bundle outdated` continua mostrando o que está na espera:

```
Gem      Current  Latest               Requested  Groups   Release Date
tinyfmt  1.1.0    1.2.0 (cooldown 6d)  >= 0       default
```

Quando a versão nova é justamente uma correção de segurança, pule a espera só para
aquela gem:

```bash
bundle update tinyfmt --cooldown 0 --conservative
```

O valor também pode vir de `bundle config set cooldown 7` ou de `BUNDLE_COOLDOWN`.
A linha de comando vence a configuração, que vence o `Gemfile`.

### Uma origem por gem

Imagine que a `acme_billing` 1.0.0 mora no seu servidor privado, e um atacante
publica a `acme_billing` 99.0.0 no público. Se o Bundler pudesse procurar nos dois
lugares, o número maior venceria. Duas origens globais hoje são um erro:

```
This Gemfile contains multiple global sources. Each source after the first must
include a block to indicate which gems should come from that source
```

Amarre a gem ao servidor dela com um bloco:

```ruby
source "https://rubygems.org"

source "https://gems.acme.example" do
  gem "acme_billing"
end
```

No teste, o Bundler instalou a 1.0.0 interna e ignorou a 99.0.0. O lock marca a gem
amarrada com um ponto de exclamação (`acme_billing!`).

### Congele o lockfile no CI

No CI e em produção o lockfile é uma entrada, nunca uma saída:

```bash
BUNDLE_FROZEN=true bundle install
```

Se o `Gemfile` pedir algo que o lock não tem, o comando para com código de saída
16, em vez de resolver versões novas no meio de um deploy.

### Trusted Publishing: nenhuma chave para roubar

Se você publica gems, a sua conta faz parte da cadeia de suprimentos dos seus
usuários. Uma chave de API de longa duração num segredo de CI funciona para quem a
copiar. Com Trusted Publishing, você registra no RubyGems.org qual repositório e
qual workflow podem publicar a gem, e o workflow troca a identidade dele (um token
OIDC) por uma chave de curta duração que só publica aquela gem:

```yaml
name: Push gem
on:
  push:
    tags: [ "v*" ]
jobs:
  push:
    runs-on: ubuntu-latest
    environment: release
    permissions:
      contents: write
      id-token: write
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
      - uses: ruby/setup-ruby@v1
        with:
          bundler-cache: true
          ruby-version: ruby
      - uses: rubygems/release-gem@v1
```

O environment `release` permite exigir uma aprovação antes de o job rodar. Mantenha
a autenticação de múltiplos fatores nas contas donas da gem: o workflow elimina a
chave, não o login.

## Trade-offs

- **Sete dias são um filtro, não uma garantia.** O guia do RubyGems diz que a
  maioria das versões maliciosas é descoberta em dias. No conjunto mais antigo de
  Ohm e colegas, um pacote malicioso ficou disponível por 209 dias em média, com
  mediana de 67. Um cooldown segura os ataques barulhentos em gems populares, e
  ajuda pouco contra um ataque discreto numa gem que ninguém observa.
- **O cooldown só filtra a resolução, e pode fazer você andar para trás.** Ligá-lo
  não mexeu numa 1.2.0 que já estava no lock, mas o `bundle update` seguinte mexeu:
  ```
  Note: tinyfmt version regressed from 1.2.0 to 1.1.0
  ```
  Uma versão exata dentro da janela simplesmente falha, com a dica de usar
  `--cooldown 0`.
- **Depende do servidor.** Versões sem data de publicação (`created_at`) contam como
  antigas o bastante. Confira se o seu servidor privado envia essa data.
- **A mensagem de erro oferece a saída errada.** O texto da divergência ensina a
  remover o checksum ou desligar a validação. Descubra antes por que o arquivo
  mudou: a resposta confortável também é a que um atacante gostaria de ver.
- **Nada disso diz que o código é bom.** O lock garante que você recebeu o mesmo
  arquivo, o cooldown dá tempo aos outros, a auditoria conhece os avisos
  publicados. Ter menos dependências ainda é a defesa mais barata.

## Documentation Links

- [Security, RubyGems Guides](https://guides.rubygems.org/security/) (doc)
- [How to delay new gem versions with cooldown, RubyGems Guides](https://guides.rubygems.org/cooldown/) (doc)
- [Trusted Publishing, RubyGems Guides](https://guides.rubygems.org/trusted-publishing/) (doc)
- [bundle config, Bundler reference](https://guides.rubygems.org/command-reference/bundle-config/) (doc)
- [Backstabber's Knife Collection, Ohm et al., DIMVA 2020](https://arxiv.org/abs/2005.09535) (doc)
- [Towards Measuring Supply Chain Attacks on Package Managers for Interpreted Languages, Duan et al., NDSS 2021](https://arxiv.org/abs/2002.01139) (doc)
