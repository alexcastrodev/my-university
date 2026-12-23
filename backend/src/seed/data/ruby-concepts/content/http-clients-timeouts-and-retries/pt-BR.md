---
version: 1.0
updatedAt: 2026-12-23
title: "Clientes HTTP: timeouts e novas tentativas"
summary: O padrão do Net::HTTP espera um minuto e repete o GET sem avisar. Os limites que faltam, o que pode ser repetido, e um cliente pequeno que tenta de novo sem cobrar duas vezes.
---
## Objective

Chamar outro serviço é a parte do programa que você não controla: ele pode ficar lento, falhar,
ou fazer o trabalho e perder a resposta. Este concept mostra o que o `Net::HTTP` faz por padrão,
quais limites definir, e como repetir uma chamada sem cobrar o cliente duas vezes. Tudo foi
medido em Ruby 4.0.10, com net-http 0.9.1, contra pequenos servidores locais que falham de
propósito.

## Use Cases

- Integrar com uma API de pagamento, frete ou e-mail.
- Descobrir por que todas as threads da aplicação estão presas.
- Decidir o que pode ser repetido, e quantas vezes.
- Revisar a configuração de uma gem de cliente HTTP.

## Deep Dive

### O padrão espera um minuto

```ruby
http = Net::HTTP.new("api.example.com")
http.open_timeout  # => 60
http.read_timeout  # => 60
http.write_timeout # => 60
http.max_retries   # => 1
```

Com o Puma rodando 3 threads, três chamadas a um serviço que parou de responder travam o
processo por um minuto, inclusive as páginas que não usam aquele serviço. Defina os limites:

```ruby
Net::HTTP.start(uri.host, uri.port, use_ssl: true,
                open_timeout: 2, read_timeout: 3, write_timeout: 3) do |http|
  http.get("/orders/1")
end
```

### Ele repete sem avisar

O `max_retries` é 1: para métodos que o HTTP define como idempotentes, como `GET`, `PUT` e
`DELETE`, o `Net::HTTP` tenta de novo sozinho. Contra um servidor que nunca responde, com
`read_timeout: 1`:

| Chamada | Tempo até o erro | Requisições recebidas |
| --- | --- | --- |
| `GET` | 2,02 s | 2 |
| `POST` | 1,0 s | 1 |
| `GET` com `max_retries: 0` | 1,0 s | 1 |

Então a espera real é o dobro do número que você escreveu. Se o seu código também repete, as
duas camadas se multiplicam. Escolha uma: use `max_retries: 0` e controle você mesmo.

### read_timeout não é o tempo total

Ele limita a espera por **cada bloco**, não pela resposta inteira. Um servidor que manda um byte
a cada meio segundo passou tranquilo:

```ruby
# read_timeout: 1, answer of 8 bytes, one every 0.5 s
http.get("/").body # => "xxxxxxxx", after 4.03 s
```

Um limite total precisa de outro mecanismo, como um prazo entre as tentativas, no cliente logo
abaixo. O `Timeout.timeout(1.5)` interrompeu mesmo a chamada em 1,5 s, mas ele lança uma exceção
em qualquer ponto do código, inclusive no meio de um `ensure`. Evite em volta de qualquer coisa
que altere dados.

### Um status de erro não é uma exceção

```ruby
Net::HTTP.get(URI("http://localhost:9000/")) # server answers 503
# => "oops"
```

O `Net::HTTP.get` devolve o corpo, seja qual for o status. Use a resposta:

```ruby
response = Net::HTTP.get_response(uri)
case response
when Net::HTTPSuccess     then JSON.parse(response.body)
when Net::HTTPNotFound    then nil
else response.value # raises an exception with the status
end
```

Ele também não segue redirecionamentos, o que é bom para a segurança: um `302` para um endereço
interno continua sendo um `302`.

### O que pode ser repetido

Depois de um timeout você não sabe se o servidor fez o trabalho. Por isso o método importa. A
RFC 9110 chama de idempotente a requisição que tem o mesmo efeito uma ou muitas vezes, e diz que
um cliente não deve repetir as outras automaticamente sem saber que é seguro.

| Situação | Repetir? |
| --- | --- |
| Conexão recusada | sim, nem chegou lá |
| `GET` com timeout | sim |
| `503` ou `429` | sim, depois de esperar |
| `400`, `401`, `422` | não, a resposta será a mesma |
| `POST` com timeout | só com chave de idempotência |

A chave é um identificador criado por quem chama. O servidor a guarda, e para uma segunda
requisição com a mesma chave devolve a primeira resposta. A API precisa oferecer isso, e a chave
precisa ser criada **antes** da primeira tentativa, a partir de algo estável como o id do pedido.

### Um cliente pequeno e completo

```ruby
class ApiClient
  RETRYABLE = [Net::OpenTimeout, Net::ReadTimeout, Errno::ECONNREFUSED, Errno::ECONNRESET, EOFError].freeze
  class ServerError < StandardError; end

  def initialize(uri, attempts: 3, deadline: 10, base: 0.2)
    @uri, @attempts, @deadline, @base = uri, attempts, deadline, base
  end

  def post(path, payload, key:)
    limit = now + @deadline
    attempt = 0
    begin
      attempt += 1
      request = Net::HTTP::Post.new(path, "Content-Type" => "application/json", "Idempotency-Key" => key)
      request.body = JSON.generate(payload)
      response = perform(request)
      raise ServerError, response.code if response.code.to_i.between?(500, 599) || response.code == "429"
      response
    rescue *RETRYABLE, ServerError
      pause = rand * @base * 2**attempt
      raise if attempt >= @attempts || now + pause > limit
      sleep pause
      retry
    end
  end

  private

  def perform(request)
    Net::HTTP.start(@uri.host, @uri.port, use_ssl: @uri.scheme == "https",
                    open_timeout: 2, read_timeout: 3, write_timeout: 3, max_retries: 0) do |http|
      http.request(request)
    end
  end

  def now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
end
```

Quatro decisões estão ali: um máximo de tentativas, um prazo total, uma pausa que cresce e uma
parte aleatória na pausa. Sem a parte aleatória, todos os clientes que falharam juntos voltam
juntos, e derrubam o serviço outra vez.

Contra um servidor que falhou duas vezes e depois respondeu, o cliente recebeu `201` depois de
três requisições. As três levaram a mesma chave, e o servidor registrou uma cobrança:

```ruby
{ seen: ["order-42", "order-42", "order-42"], charges: 1 }
```

Se o servidor mandar `Retry-After`, respeite: o cabeçalho diz quanto esperar.

### Reaproveite a conexão

O `Net::HTTP.get` abre e fecha uma conexão a cada chamada. Dentro do bloco do `start`, ela é
reaproveitada. Para 50 requisições, o servidor viu 50 conexões na primeira forma e 1 na segunda.
Com HTTPS, cada conexão nova custa também uma negociação TLS.

## Trade-offs

- **Um timeout curto também cancela trabalho que terminaria.** Olhe o percentil 99 do serviço
  antes de escolher. Abaixo dele, você cria erros e repetições.
- **Repetir aumenta a carga de quem já está mal.** Três tentativas em três camadas são 27
  chamadas. Repita em uma camada só, e pare por completo quando quase tudo falha: isso é o circuit
  breaker.
- **Em uma requisição web, o tempo é curto.** Se o usuário não precisa da resposta agora, mova a
  chamada para um job em segundo plano, que pode esperar minutos entre as tentativas.
- **`Net::HTTP` ou uma gem.** Sem dependências, ele cobre os casos simples. O Faraday com
  `faraday-retry` traz pausa, variação aleatória e lista de métodos prontas; por padrão, só repete
  métodos idempotentes. As perguntas deste concept são as mesmas para qualquer um deles.

## Documentation Links

- [Net::HTTP, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Net/HTTP.html) (doc)
- [RFC 9110, HTTP Semantics: 9.2.2 Idempotent Methods and 10.2.3 Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html) (doc)
- [faraday-retry, README](https://github.com/lostisland/faraday-retry) (doc)
