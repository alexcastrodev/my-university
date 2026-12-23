---
version: 1.0
updatedAt: 2026-12-23
title: "Tempo, datas e decimais exatos"
summary: De onde vêm o centavo que some e o evento no dia errado, e quais tipos do Ruby evitam cada um. Float, BigDecimal, fusos, horário de verão e por que Date.parse aceita monday is fine.
---
## Objective

Dinheiro e tempo parecem números simples, e os dois têm um erro clássico que só aparece em
produção: o centavo que some e o evento no dia errado. Este concept mostra de onde vem cada
erro e quais tipos do Ruby o evitam. Testado em Ruby 4.0.10 com bigdecimal 4.0.1; os exemplos
de fuso também em Active Support 8.1.4.1.

## Use Cases

- Guardar e dividir quantias em dinheiro.
- Agendar algo para "amanhã na mesma hora".
- Ler uma data digitada por uma pessoa ou recebida de uma API.
- Medir quanto tempo uma operação levou.

## Deep Dive

### O Float não guarda 0,1

Um `Float` é binário, e 0,1 não tem forma exata em binário, do mesmo jeito que 1/3 não tem em
decimal:

```ruby
0.1 + 0.2        # => 0.30000000000000004
0.1 + 0.2 == 0.3 # => false
4.35 * 100       # => 434.99999999999994
(4.35 * 100).to_i # => 434
```

A última linha é um preço de 4,35 que virou 434 centavos. Sem exceção, sem aviso.

### Centavos inteiros, ou BigDecimal

Para dinheiro em uma só moeda, guarde centavos inteiros. As somas são exatas, e a coluna no
banco é um inteiro simples. A divisão pede uma decisão sobre o resto:

```ruby
def split(cents, parts)
  share, rest = cents.divmod(parts)
  Array.new(parts) { |i| i < rest ? share + 1 : share }
end

split(1000, 3) # => [334, 333, 333]
```

A soma continua 1000. Dividir e arredondar cada parte daria 999.

Para taxas, impostos e quantidades com casas decimais, use `BigDecimal`, sempre a partir de
uma string:

```ruby
require "bigdecimal"

BigDecimal("0.1") + BigDecimal("0.2") == BigDecimal("0.3") # => true
(BigDecimal("4.35") * 100).to_i  # => 435
BigDecimal("10.5").to_s          # => "0.105e2"
BigDecimal("10.5").to_s("F")     # => "10.5"
```

Cuidado ao ler o que uma pessoa digitou. O `BigDecimal()` recusa, o `to_d` adivinha:

```ruby
BigDecimal("1,50") # ArgumentError: invalid value for BigDecimal(): "1,50"
"1,50".to_d        # => 0.1e1, the cents are gone
```

O `bigdecimal` é uma bundled gem desde o Ruby 3.4: em um projeto com Bundler, coloque no
Gemfile.

### Arredondar é regra de negócio

```ruby
2.5.round              # => 3
2.5.round(half: :even) # => 2
3.5.round(half: :even) # => 4
```

A segunda forma, o "arredondamento do banqueiro", não empurra o total sempre para cima.
Pergunte qual delas a nota fiscal usa, e arredonde uma vez, no fim.

A divisão inteira é outra surpresa: `7 / 2` é 3 e `-7 / 2` é -4, porque o Ruby arredonda para
baixo.

### Um instante não é uma data

Um instante é o mesmo para o mundo inteiro. A data depende de onde você está:

```ruby
t = Time.new(2026, 12, 23, 22, 30, 0) # in São Paulo
t.to_date        # 2026-12-23
t.getutc.to_date # 2026-12-24
```

Um servidor em UTC que usa `Date.today` fecha o dia às 21:00 para um cliente em São Paulo.
Duas regras resolvem a maioria dos casos:

- O que aconteceu (um pagamento, um login): guarde o instante, em UTC. Converta ao mostrar.
- O que foi combinado no calendário (um aniversário, um vencimento): guarde uma `Date`, sem
  hora.

No Rails, `Time.zone.today` e `Time.current` seguem o fuso configurado. `Date.today` e
`Time.now` seguem a máquina.

### Um dia nem sempre tem 24 horas

Em Nova York, em 8 de março de 2026, o relógio pulou das 2:00 para as 3:00. Entre o meio-dia do
dia 7 e o meio-dia do dia 8 houve 23 horas:

```ruby
noon = Time.new(2026, 3, 7, 12, 0, 0) # in New York
noon + 86_400 # => 2026-03-08 13:00:00 -0400
```

Somar segundos avança o instante. Para avançar o calendário, use o Active Support, que separa
os dois:

```ruby
noon = Time.zone.local(2026, 3, 7, 12)
noon + 1.day    # => 2026-03-08 12:00:00 -0400
noon + 24.hours # => 2026-03-08 13:00:00 -0400
```

E as 2:30 daquele dia não existiram: o Ruby devolve 3:30 sem avisar.

Meses têm o mesmo tipo de armadilha. Somar um mês duas vezes não é somar dois:

```ruby
d = Date.new(2026, 1, 31)
d >> 1        # 2026-02-28
(d >> 1) >> 1 # 2026-03-28
d >> 2        # 2026-03-31
```

Para uma cobrança mensal, calcule sempre a partir da primeira data.

### Leia datas com rigor

O `parse` tenta ajudar e aceita quase tudo:

```ruby
Date.parse("monday is fine") # => 2026-12-21
Date.parse("01/02/2026")     # => 2026-02-01, day first
Time.parse("2026-02-30")     # => 2026-03-02, a day that does not exist
```

Na fronteira do sistema, declare o formato:

```ruby
Time.iso8601("2026-12-23T10:00:00Z")          # => 2026-12-23 10:00:00 UTC
Time.iso8601("2026-12-23 10:00")              # ArgumentError
Date.iso8601("01/02/2026")                    # Date::Error: invalid date
Date.strptime("01/02/2026", "%m/%d/%Y")       # => 2026-01-02
```

### Meça com o outro relógio

O `Time.now` pode voltar, quando a máquina ajusta o relógio. Para uma duração, use o relógio
monotônico, que só avança:

```ruby
start = Process.clock_gettime(Process::CLOCK_MONOTONIC)
work
elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - start
```

## Trade-offs

- **Centavos inteiros precisam de uma escala.** Nem toda moeda tem duas casas, e um preço
  unitário pode precisar de quatro. Se isso aparecer, guarde a escala ou use `BigDecimal` com
  uma coluna `numeric`.
- **O BigDecimal não resolve 1/3.** A divisão para em alguma precisão: o resultado teve 32
  dígitos. Para frações exatas existe o `Rational`, como `1/3r`.
- **O Float é certo para medidas.** Temperatura, distância e médias já têm um erro maior que o
  do tipo, e o `Float` é mais rápido. A regra é sobre valores que pessoas conferem à mão.
- **UTC não basta para o futuro.** Um compromisso às 9:00 daqui a um ano depende da lei daquele
  lugar, que pode mudar. Guarde a hora local e o nome do fuso, como `America/Sao_Paulo`, e não
  só o instante convertido.

## Documentation Links

- [Time, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Time.html) (doc)
- [Date, Ruby 4.0 docs](https://docs.ruby-lang.org/en/4.0/Date.html) (doc)
- [bigdecimal, README](https://github.com/ruby/bigdecimal) (doc)
- [ActiveSupport::TimeZone, Rails API](https://api.rubyonrails.org/classes/ActiveSupport/TimeZone.html) (doc)
