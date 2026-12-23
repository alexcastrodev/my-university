---
version: 1.0
updatedAt: 2026-12-23
title: "Desserialização insegura, eval e injeção de comando"
summary: Marshal.load, eval, send e crases transformam dados em comportamento. Veja o que o Ruby 4.0 já bloqueia, por que public_send não basta e a forma segura de cada caso, com saídas reais.
---
## Objective

O Ruby é generoso em formas de transformar dados em comportamento: `Marshal.load`
reconstrói objetos, `eval` executa texto, `send` chama um método pelo nome, crases
conversam com um shell. Cada uma é útil com dados que você escreveu e perigosa com
dados que você recebeu, porque o atacante deixa de escolher um valor e passa a
escolher o que o seu programa faz. Este conceito mostra onde fica essa linha no
Ruby 4.0, quais padrões já protegem você, quais conselhos antigos estão
desatualizados, e a forma segura para cada caso. As saídas são do Ruby 4.0.10, com
Psych 5.3.1 e JSON 2.18.3.

## Use Cases

- Escolher o formato de um cache, do payload de um job, de um cookie ou de um
  arquivo enviado.
- Chamar uma ferramenta de linha de comando (ImageMagick, `tar`, `git`) com o nome
  de arquivo de um usuário.
- Construir uma função em que o usuário escolhe uma coluna, um formato ou uma
  operação.
- Revisar código que contém `Marshal`, `YAML.unsafe_load`, `eval`, `send`,
  `constantize` ou crases.

## Deep Dive

### Marshal: carregar já é executar

`Marshal.load` reconstrói objetos de qualquer classe carregada e chama os hooks
deles enquanto faz isso:

```ruby
class Audit
  attr_reader :who
  def initialize(who) = @who = who
  def marshal_dump = [@who]
  def marshal_load(data)
    @who = data[0]
    puts "marshal_load ran for #{@who}"
  end
end

Marshal.load(Marshal.dump(Audit.new("mallory")))
# imprime: marshal_load ran for mallory
```

O seu código não chamou `marshal_load`, os dados chamaram. Numa aplicação real há
centenas de classes carregadas, e um atacante encadeia os hooks delas (uma "gadget
chain") até um deles chegar a um comando. A documentação do Ruby é direta: nunca
desserialize com Marshal uma entrada enviada pelo usuário.

Conferir o tipo depois de carregar é tarde demais. O argumento de filtro também não
ajuda, porque a proc recebe cada objeto depois que ele já foi reconstruído. Para
dados que saem do seu processo, use um formato que só tenha tipos simples, e
assine-o se o cliente puder guardá-lo:

```ruby
require "openssl"
require "json"

payload   = JSON.generate(user_id: 7)
signature = OpenSSL::HMAC.hexdigest("SHA256", key, payload)

# na volta
expected = OpenSSL::HMAC.hexdigest("SHA256", key, payload)
raise "tampered" unless OpenSSL.secure_compare(expected, signature)
data = JSON.parse(payload)
```

### YAML e JSON: saiba qual método você chamou

Boa parte do conselho antigo sobre YAML está desatualizada. Desde o Psych 4,
`YAML.load` é restritivo:

```ruby
yaml = "--- !ruby/object:Audit\nwho: mallory\n"

YAML.load(yaml)
# Psych::DisallowedClass: Tried to load unspecified class: Audit

YAML.unsafe_load(yaml).who
# => "mallory"
```

`YAML.load` ainda aceita símbolos, e `YAML.safe_load` não. Quando precisar de mais
um tipo, diga o nome dele, em vez de passar para `unsafe_load`:

```ruby
YAML.safe_load("d: 2026-01-01", permitted_classes: [Date])
```

No JSON a armadilha é o par `parse` e `load`. Com uma classe que define
`json_create`:

```ruby
input = '{"json_class":"Point","x":1}'

JSON.parse(input)  # => {"json_class" => "Point", "x" => 1}
JSON.load(input)   # => chama Point.json_create, com um aviso de depreciação
```

No JSON 2.18.3 o `JSON.load` ainda cria objetos, e avisa que isso será removido na
3.0. Para entrada que vem de fora, sempre `JSON.parse`.

### Comandos de shell: uma string ou vários argumentos

```ruby
name = "ok.txt; echo INJECTED"

`cat #{name}`
# => "hello\nINJECTED\n"

Open3.capture2e("cat", name).first
# => "cat: 'ok.txt; echo INJECTED': No such file or directory\n"
```

Com uma string só, o Ruby entrega a linha a um shell, e `;` separa comandos. Com
vários argumentos não existe shell: o segundo é um nome de arquivo, por mais
estranho que seja. O mesmo vale para `system`, `spawn`, `exec` e
`IO.popen(["cat", name])`. `Shellwords.escape` também funciona, mas depende de
ninguém esquecer dele.

### Sem shell, e ainda assim uma injeção

O programa que recebe o argumento tem uma linguagem própria: as opções.

```ruby
Open3.capture2e("sort", "--output=pwned.txt", "ok.txt")
File.exist?("pwned.txt") # => true
```

Se o usuário controla esse argumento, ele grava arquivos sem shell nenhum. Use `--`
para marcar o fim das opções, quando o programa aceita:

```ruby
Open3.capture2e("sort", "--", "--output=p2.txt")
# => sort: cannot read: '--output=p2.txt': No such file or directory
```

Melhor ainda, não deixe o texto do usuário chegar ao comando: gere você mesmo o
nome do arquivo e guarde o original como dado.

### Uma armadilha antiga que o Ruby 4.0 fechou

Por anos, `open("| comando")` executava o comando, então bastava abrir um "arquivo"
com nome escolhido pelo usuário. No Ruby 4.0 o pipe é só parte do nome:

```ruby
open("| echo hi")
# Errno::ENOENT: No such file or directory @ rb_sysopen - | echo hi
```

`IO.read` se comporta igual. Em versões mais antigas o comportamento existe, então
prefira `File.open` e `File.read` em código que precisa rodar nas duas.

### `eval`, `send` e nomes escolhidos pelo usuário

`eval` com dados de fora não tem forma segura. `send` é mais sutil, porque alcança
métodos privados, e todo objeto tem `system` como método privado:

```ruby
order.send("system", "echo via-send")  # executa o comando
order.public_send("secret")            # NoMethodError: private method 'secret' called
```

`public_send` parece a correção, e não basta:

```ruby
order.public_send("destroy!")
order.public_send("instance_eval", "`echo via-instance-eval`")
# => "via-instance-eval\n"
```

`instance_eval` é público. Isso não é teórico. Em 2022, a gem `image_processing`,
usada pelo Active Storage, permitia executar um comando quando recebia operações do
usuário (CVE-2022-24720). A correção trocou a chamada por `public_send`. Em
novembro de 2026 um novo aviso mostrou como contornar essa correção e também a
lista de bloqueio adicionada depois. A versão atual usa uma lista de permitidos,
que é o padrão a copiar:

```ruby
class ReportJob
  EXPORTS = { "csv" => :to_csv, "json" => :to_json_report }.freeze

  def export(format) = public_send(EXPORTS.fetch(format))
end

ReportJob.new.export("instance_eval")
# KeyError: key not found: "instance_eval"
```

O usuário escolhe uma chave de um hash que você escreveu. O nome do método nunca vem
de fora. O mesmo mapa substitui `Object.const_get(params[:type])`.

### Templates são código

```ruby
ERB.new("Hi <%= `echo from-erb` %>").result
# => "Hi from-erb\n"
```

Se os usuários podem editar o template de um e-mail ou documento, não dê ERB a eles.
Use um formato com substituição simples ou uma linguagem feita para isso, como o
Liquid.

### Valide a string inteira

```ruby
"ok.txt\nrm -rf".match?(/^[a-z.]+$/)   # => true
"ok.txt\nrm -rf".match?(/\A[a-z.]+\z/) # => false
```

Em Ruby, `^` e `$` casam em cada linha. Para validar entrada, use `\A` e `\z`.

## Trade-offs

- **Marshal é rápido e fiel, dentro da fronteira do seu próprio processo.** Ele
  preserva classes, símbolos e referências que o JSON perde. É razoável para um
  cache que só a sua aplicação escreve, desde que você aceite que quem conseguir
  escrever nesse cache consegue executar código na aplicação.
- **Uma lista de permitidos custa manutenção.** Cada exportação nova precisa de uma
  linha no hash. Essa linha é o momento em que alguém decide que a opção pode
  existir, e o motivo de um método público novo não virar porta de entrada por
  acidente.
- **Usar vários argumentos é abrir mão do shell.** Pipes, redirecionamento e `$HOME`
  param de funcionar, e essa é a ideia:
  ```ruby
  Open3.capture2e(["echo", "echo"], "$HOME").first # => "$HOME\n"
  ```
  Para encadear programas, use `Open3.pipeline` em vez de voltar para uma string.
- **Padrões seguros dependem da versão.** `YAML.load` e `open` mudaram com o tempo.
  Escreva a forma explícita (`YAML.safe_load`, `File.open`), para o código não
  depender de qual versão está instalada.

## Documentation Links

- [Marshal: security considerations, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Marshal.html) (doc)
- [Command Injection, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/security/command_injection_rdoc.html) (doc)
- [Psych, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Psych.html) (doc)
- [Open3, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Open3.html) (doc)
- [OS Command Injection Defense Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html) (doc)
- [Code execution through image_processing operation dispatch, GitHub advisory](https://github.com/janko/image_processing/security/advisories/GHSA-jm85-wxjw-3vv5) (doc)
