---
version: 1.2
updatedAt: 2026-12-24
title: Java Flight Recorder: Profiling de Produção com Baixo Overhead
summary: "Qual método mais usa CPU em produção? O Java já sabe: é só perguntar ao Flight Recorder. Como gravar sem parar a aplicação, ler no terminal, e registrar os seus próprios eventos."
---
## Objective

O **Java Flight Recorder** (JFR) é como a caixa-preta de um avião: ele vem dentro do Java, e registra o que acontece enquanto a aplicação trabalha. Perguntei a ele quais métodos mais usavam CPU em uma pequena loja de teste:

```text
Method                                                          Samples Percent
--------------------------------------------------------------- ------- -------
Shop.tax(long)                                                      113  66.86%
jdk.internal.util.DecimalDigits.uncheckedGetCharsLatin1(...)         48  28.40%
```

Dois terços do tempo estão no cálculo do imposto. O segundo é a conversão de números em texto, ao montar o recibo.

Esta lição mostra como chegar a essa resposta na sua aplicação.

## Use Cases

- A CPU está alta em produção, e isso não acontece na sua máquina.
- Descobrir o que causou uma lentidão que durou 2 minutos.
- Medir algo do negócio, como quanto demora cada compra.

## Deep Dive

Rodei tudo com Java 25.

### Gravando

```bash
# desde o início da aplicação
java -XX:StartFlightRecording:filename=app.jfr -jar app.jar

# em uma que já está rodando
jcmd <pid> JFR.start duration=60s filename=/tmp/app.jfr
```

Você não precisa reiniciar nem instalar nada.

### Lendo no terminal

```bash
jfr view hot-methods app.jfr
```

| Visão | Responde |
|---|---|
| `hot-methods` | Para onde vai a CPU |
| `gc-pauses` | Quanto tempo o coletor parou a aplicação |
| `allocation-by-site` | Quem cria mais objetos |

No meu teste, o `gc-pauses` mostrou 32 pausas, 33 ms no total. Para ver gráficos, abra o arquivo no programa **JDK Mission Control**.

### Quanto custa

Rodei o teste 3 vezes com ele e 3 sem:

| | Tempo do meio |
|---|---|
| Sem JFR | 1.060 ms |
| Com JFR | 1.107 ms |

Cerca de 4%, em um caso extremo: o próprio teste registrou 60 mil eventos seus nesse segundo. A documentação fala em menos de 1% com a configuração padrão, em aplicações comuns.

### Gravando sempre

Como custa pouco, dá para deixá-lo ligado. Ele guarda só a parte mais recente, e você salva quando algo acontece:

```bash
java -XX:StartFlightRecording:maxage=30m,maxsize=200m -jar app.jar

jcmd <pid> JFR.dump filename=/tmp/problem.jfr
```

É o melhor uso dele: quando alguém avisa da lentidão, os dados já estão lá.

### Os seus próprios eventos

```java
@Name("shop.Checkout")
class Checkout extends jdk.jfr.Event {
    int items;
}

var event = new Checkout();
event.begin();
processOrder(order);
event.items = order.size();
event.commit();
```

```bash
jfr view shop.Checkout app.jfr
```

Cada compra aparece com o seu tempo e o número de itens, ao lado das pausas do coletor. Quando o evento não está sendo gravado, ele não custa quase nada.

### Cronometrar um método, sem mudar o código

Novo no Java 25:

```bash
java '-XX:StartFlightRecording:filename=app.jfr,method-timing=Shop::receipt' -jar app.jar
jfr view method-timing app.jfr
```

Ele respondeu: 7 mil chamadas, média de 0,013 ms, e a mais lenta com 3,8 ms.

## Trade-offs

- **Ele tira amostras**: olha as threads de tempos em tempos. Uma gravação rápida pode perder um método pouco usado. Grave por pelo menos um minuto, com carga.
- **O arquivo tem dados privados**: propriedades do sistema e variáveis de ambiente vão nele, e podem incluir senhas. Cuidado com quem você o compartilha.
- **Ele vê uma aplicação**: para seguir uma requisição por vários serviços, use rastreamento.
- **Gráficos detalhados da CPU**: para código nativo e o sistema operacional, veja o [async-profiler](async-profiler-and-flame-graphs).

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 3 "A Java Performance Toolbox", "Java Flight Recorder", pp. 74-88 — book
- [JDK Flight Recorder documentation — Java SE 25](https://docs.oracle.com/en/java/javase/25/jfapi/index.html) — doc
- [jcmd — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html) — doc
- [jfr — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jfr.html) — doc
- [JEP 509: JFR CPU-Time Profiling (Experimental)](https://openjdk.org/jeps/509) - doc
- [JEP 518: JFR Cooperative Sampling](https://openjdk.org/jeps/518) - doc
- [JEP 520: JFR Method Timing & Tracing](https://openjdk.org/jeps/520) - doc
