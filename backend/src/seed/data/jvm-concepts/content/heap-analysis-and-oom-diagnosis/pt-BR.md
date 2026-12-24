---
version: 1.1
updatedAt: 2026-12-24
title: Análise de Heap e Como Ler o OutOfMemoryError Corretamente
summary: Como ler cada mensagem de OutOfMemoryError, achar um vazamento com o histograma e o dump e evitar uma aplicação viva que não funciona.
---
## Objective

O `OutOfMemoryError` tem várias causas, e aumentar o `-Xmx` só resolve uma delas. Esta lição mostra como ler a mensagem, achar o que está ocupando a memória e preparar a aplicação para que o erro deixe pistas.

## Use Cases

- Achar um vazamento de memória em produção.
- Decidir entre aumentar a memória e corrigir o código.
- Evitar uma aplicação que continua viva, mas não funciona mais.

## Deep Dive

Rodei tudo com o JDK 25.

### Leia o fim da mensagem

| Mensagem | O que acabou | Onde olhar |
|---|---|---|
| `Java heap space` | o heap | um vazamento ou um heap pequeno |
| `Requested array size exceeds VM limit` | um array grande demais para o Java | o cálculo do tamanho |
| `Cannot reserve ... direct buffer memory` | a memória fora do heap | buffers de rede, `-XX:MaxDirectMemorySize` |
| `Metaspace` | o espaço das classes | código que gera classes sem parar |

Provoquei os quatro. Aumentar o `-Xmx` só ajuda no primeiro, e só se não for um vazamento.

Se o processo some **sem** mensagem, provavelmente foi o sistema ou o container que o matou: procure por `OOMKilled` (veja `native-memory-and-footprint`).

### O erro pode não derrubar a aplicação

Fiz uma thread secundária usar toda a memória:

```
Exception in thread "worker" java.lang.OutOfMemoryError: Java heap space
```

A thread morreu, e a aplicação **continuou viva**, com código de saída 0 no fim. Em produção, isso significa um servidor que responde "saudável" sem a thread que processa a fila. Com `-XX:+ExitOnOutOfMemoryError`, o processo termina com o código 3, e o orquestrador inicia outro.

Use as duas opções em produção:

```
-XX:+ExitOnOutOfMemoryError
-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps
```

### Primeiro olhar: o histograma

Criei um cache que nunca remove sessões e pedi:

```bash
jcmd <pid> GC.class_histogram | head
```

```
 num     #instances         #bytes  class name
   1:        608519       14783032  [B
   2:        608441       14602584  java.lang.String
   3:        301016        9632512  java.util.HashMap$Node
   4:        300000        7200000  Leak$Session
```

Os primeiros são quase sempre textos (`[B` são os bytes das `String`). Procure a primeira classe que é **sua**: 300.000 sessões. Repita depois de alguns minutos. O que só cresce é o suspeito.

### Segundo olhar: o dump

```bash
jcmd <pid> GC.heap_dump /tmp/heap.hprof
```

Abra no Eclipse MAT ou no VisualVM. Duas ideias bastam para começar:

- **Tamanho retido:** quanta memória ficaria livre se esse objeto sumisse. Ordene por ele.
- **Caminho até a raiz:** quem está segurando o objeto. Aqui, é o campo `static` `cache`.

### As causas de sempre

- Um mapa `static` usado como cache, sem limite. Use o Caffeine com um tamanho máximo.
- Um `ThreadLocal` sem `remove()` em um pool.
- Um listener que é registrado e nunca removido.
- Uma consulta sem limite que carrega a tabela inteira. Esta não é um vazamento: é um pico.

## Trade-offs

- **O dump pausa a aplicação** e tem o tamanho da memória em uso. Tire o servidor do tráfego primeiro.
- **O dump contém dados pessoais e senhas.** Trate o arquivo como você trata o banco.
- **O histograma também pausa,** porque faz uma coleta antes. É curto, mas não o deixe em um laço.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 7 "Heap Memory Best Practices", "Heap Analysis" section, pp. 203-215 — book
- [jcmd — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html) — doc
- [OutOfMemoryError — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/OutOfMemoryError.html) — doc
- [Eclipse Memory Analyzer (MAT)](https://eclipse.dev/mat/) — doc
