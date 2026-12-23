---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Calling another service is the part of the program that you do not control: it can be slow,
fail, or do the work and lose the answer. This concept shows what `Net::HTTP` does by
default, which limits to set, and how to repeat a call without charging the customer twice.
Everything was measured on Ruby 4.0.10, with net-http 0.9.1, against small local servers
that fail on purpose.

## Use Cases

- Integrating with a payment, shipping or e-mail API.
- Finding out why all the threads of the application are stuck.
- Deciding what can be repeated, and how many times.
- Reviewing the configuration of an HTTP client gem.

## Deep Dive

### The default waits for one minute

```ruby
http = Net::HTTP.new("api.example.com")
http.open_timeout  # => 60
http.read_timeout  # => 60
http.write_timeout # => 60
http.max_retries   # => 1
```

With Puma running 3 threads, three calls to a service that stopped answering block the
process for a minute, including the pages that do not use that service. Set the limits:

```ruby
Net::HTTP.start(uri.host, uri.port, use_ssl: true,
                open_timeout: 2, read_timeout: 3, write_timeout: 3) do |http|
  http.get("/orders/1")
end
```

### It repeats without telling you

`max_retries` is 1: for methods that HTTP defines as idempotent, such as `GET`, `PUT` and
`DELETE`, `Net::HTTP` tries again by itself. Against a server that never answers, with
`read_timeout: 1`:

| Call | Time until the error | Requests received |
| --- | --- | --- |
| `GET` | 2.02 s | 2 |
| `POST` | 1.0 s | 1 |
| `GET` with `max_retries: 0` | 1.0 s | 1 |

So the real wait is double the number that you wrote. If your code also repeats, the two
layers multiply. Choose one: set `max_retries: 0` and control it yourself.

### read_timeout is not the total time

It limits the wait for **each block**, not for the whole answer. A server that sends one
byte every half second passed calmly:

```ruby
# read_timeout: 1, answer of 8 bytes, one every 0.5 s
http.get("/").body # => "xxxxxxxx", after 4.03 s
```

A total limit needs another mechanism, such as a deadline between the attempts, as in the
client below. `Timeout.timeout(1.5)` did interrupt the call at 1.5 s, but it raises an
exception at any point of the code, including in the middle of an `ensure`. Avoid it around
anything that changes data.

### An error status is not an exception

```ruby
Net::HTTP.get(URI("http://localhost:9000/")) # server answers 503
# => "oops"
```

`Net::HTTP.get` returns the body, whatever the status. Use the response:

```ruby
response = Net::HTTP.get_response(uri)
case response
when Net::HTTPSuccess     then JSON.parse(response.body)
when Net::HTTPNotFound    then nil
else response.value # raises an exception with the status
end
```

It also does not follow redirects, which is good for security: a `302` to an internal
address stays as a `302`.

### What can be repeated

After a timeout you do not know whether the server did the work. That is why the method
matters. RFC 9110 calls idempotent the request that has the same effect once or many times,
and says that a client should not automatically repeat the others without knowing that it is
safe.

| Situation | Repeat? |
| --- | --- |
| Connection refused | yes, it did not even arrive |
| `GET` with a timeout | yes |
| `503` or `429` | yes, after waiting |
| `400`, `401`, `422` | no, the answer will be the same |
| `POST` with a timeout | only with an idempotency key |

The key is an identifier created by who calls. The server stores it, and for a second
request with the same key returns the first answer. It has to be supported by the API, and
it must be created **before** the first attempt, from something stable such as the id of the
order.

### A small and complete client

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

Four decisions are there: a maximum of attempts, a total deadline, a pause that grows, and a
random part in the pause. Without the random part, all the clients that failed together come
back together, and knock the service down again.

Against a server that failed twice and then answered, the client received `201` after three
requests. All three carried the same key, and the server recorded one charge:

```ruby
{ seen: ["order-42", "order-42", "order-42"], charges: 1 }
```

If the server sends `Retry-After`, respect it: the header says how long to wait.

### Reuse the connection

`Net::HTTP.get` opens and closes a connection on each call. Inside the `start` block, it is
reused. For 50 requests, the server saw 50 connections in the first form and 1 in the
second. With HTTPS, each new connection also costs a TLS negotiation.

## Trade-offs

- **A short timeout also cancels work that would finish.** Look at the 99th percentile of the
  service before choosing. Below it, you create errors and repetitions.
- **Repeating increases the load on who is already bad.** Three attempts in three layers are
  27 calls. Repeat in one layer only, and stop completely when almost everything fails: that
  is the circuit breaker.
- **In a web request, the time is short.** If the user does not need the answer now, move
  the call to a background job, which can wait minutes between attempts.
- **`Net::HTTP` or a gem.** Without dependencies, it covers simple cases. Faraday with
  `faraday-retry` brings pause, jitter and a list of methods ready to use; by default it only
  repeats idempotent methods. The questions of this concept are the same for any of them.

## Documentation Links

- [Net::HTTP, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Net/HTTP.html) (doc)
- [RFC 9110, HTTP Semantics: 9.2.2 Idempotent Methods and 10.2.3 Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html) (doc)
- [faraday-retry, README](https://github.com/lostisland/faraday-retry) (doc)
