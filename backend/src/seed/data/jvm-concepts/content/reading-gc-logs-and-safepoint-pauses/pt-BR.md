---
version: 1.0
updatedAt: 2026-12-23
title: "Ler logs de GC e pausas de safepoint"
summary: "O log dizia que a coleta levou 3 ms, e a aplicação ficou parada por 2 segundos. Como ligar, reconhecer um vazamento horas antes do OutOfMemoryError, e achar a pausa que a linha do GC não mostra."
---
## Objective

A aplicação congela por 2 segundos, de vez em quando. Alguém diz "deve ser o garbage collector". Pode ser, e há um arquivo que responde isso em um minuto, se ele estava ligado.

O log de GC custa quase nada e fica ligado em produção. O problema é que pouca gente aprendeu a ler, e que uma das pausas mais confusas **não aparece nele**.

Este conceito mostra como ligar, como reconhecer três padrões, e o caso de uma pausa que o log de GC diz que levou 3 ms, e na verdade levou 2 segundos.

## Use Cases

- **Descobrir se um congelamento é culpa do GC.**
- **Reconhecer um vazamento de memória** horas antes do `OutOfMemoryError`.
- **Decidir o tamanho do heap** com dados.
- **Conferir o efeito** de trocar o coletor ou a versão do Java.

## Deep Dive

### Ligar

```bash
java -Xlog:gc,safepoint:file=/var/log/app/gc.log:time,uptime,level,tags:filecount=5,filesize=20M -jar app.jar
```

Ele guarda 5 arquivos de 20 MB e dá a volta, então não enche o disco. As duas palavras do começo dizem o que registrar: `gc`, uma linha por coleta, e `safepoint`, de que vamos precisar no fim. Use `gc*` quando quiser todos os detalhes.

### Ler uma linha

```text
[4.030s][info][gc] GC(1120) Pause Young (Normal) (G1 Evacuation Pause) 76M->1M(128M) 1.792ms
```

Da esquerda para a direita: coleta número 1120, da área jovem, porque ela encheu. O heap foi de **76 MB para 1 MB**, com 128 MB de tamanho total, e a aplicação parou por **1,8 ms**.

O número que mais importa não é a pausa. É o que vem depois da seta: o que **sobrou**, ou seja, o que está mesmo em uso.

### Três padrões

**Saudável.** Um programa que cria muito e não guarda nada. Foram 1.121 pausas em 4 segundos, e depois de cada uma o heap voltou para 1 MB. Muitas coletas não são um problema: é o jeito normal de funcionar.

**Vazamento.** O mesmo número, em um programa que guarda o que não devia:

```text
[0.100s] GC(0)   Pause Young (Normal)              48M->3M(128M)     6.876ms
[0.133s] GC(1)   Pause Young (Normal)              60M->6M(128M)     5.780ms
[0.566s] GC(101) Pause Full (G1 Compaction Pause)  127M->116M(128M)  7.998ms
[0.616s] GC(115) Pause Full (G1 Compaction Pause)  126M->119M(128M)  7.880ms
[0.638s] GC(120) Pause Full (G1 Compaction Pause)  125M->120M(128M)  7.995ms
```

O que sobra vai subindo: 3, 6, 116, 119, 120. Quando chega perto do total, aparece `Pause Full`, a coleta mais cara, e cada uma libera menos. Neste exemplo foram 88. O `OutOfMemoryError` vem no fim, e o log já o anunciava desde os primeiros segundos. Em um sistema real, são horas ou dias. O próximo passo é ver **o que** está sendo guardado: `heap-analysis-and-oom-diagnosis`.

**Objetos grandes.** Um array que ocupa meia região do G1 ou mais é *humongous*, e segue outro caminho:

```text
[0.180s] GC(0) Pause Young (Concurrent Start) (G1 Humongous Allocation) 58M->3M(128M) 8.879ms
```

Criei arrays de 1,5 MB, com regiões de 1 MB. Se isso aparecer muito, procure quem cria arrays grandes (arquivos inteiros na memória, listas sem paginação), ou aumente a região com `-XX:G1HeapRegionSize`.

### A pausa que o log não mostra

Para coletar, a JVM precisa que todas as threads parem. Ela não as interrompe em qualquer lugar: ela pede, e cada uma para no próximo **safepoint**, um lugar do código onde isso é permitido. O compilador põe essas conferências no fim dos métodos e nos laços.

Mas em um laço contado com um `int`, ele pode tirar a conferência, para rodar mais rápido. Uma thread em um laço longo desses não para, e **todas as outras esperam por ela**, já paradas.

Rodei um laço com 1,5 bilhão de voltas em uma thread, e pedi uma coleta em outra:

```text
Safepoint "ParallelGCCollect", Reaching safepoint: 2065685751 ns, At safepoint: 3448500 ns, Total: 2069151584 ns
```

A coleta levou 3,4 ms. **Chegar** até ela levou 2.065 ms. Quem olha só a linha do `gc` vê uma pausa de 3 ms, e os usuários viram 2 segundos.

O mesmo programa, com dois coletores:

| Coletor | Maior espera para chegar ao safepoint, em 3 coletas |
|---|---|
| Parallel | 2.239 ms |
| G1 | 12 ms |

O G1 liga uma proteção, *loop strip mining*, que confere a cada 1.000 voltas. O ZGC e o Shenandoah também. No Parallel e no Serial ela vem desligada, e `-XX:+UseCountedLoopSafepoints` liga, com algum custo.

Confira qual você está usando: em um contêiner com menos de 2 CPUs ou pouca memória, a JVM pode escolher o **Serial** sozinha.

### Um roteiro para o próximo congelamento

1. Na hora do congelamento, há uma linha com pausa grande? Então é o GC.
2. Não apareceu, mas o `Reaching safepoint` está alto? É uma thread que demora a parar.
3. Os dois estão baixos? A JVM é inocente. Procure um lock, o banco, ou o limite de CPU do contêiner.

Para o terceiro caso, veja `thread-dumps-and-diagnosing-hangs-with-jcmd` e `java-flight-recorder`.

## Trade-offs

- **Deixe sempre ligado.** O custo é de algumas linhas por segundo, e ligar depois do problema significa esperar o próximo.
- **Não ajuste sem olhar.** Copiar opções da JVM de um artigo, sem log de antes e depois, é palpite. A solução mais comum é mais heap, ou criar menos lixo.
- **A pausa média engana.** Olhe as maiores, e o tempo total parado por minuto.
- **Um arquivo por instância.** Em um contêiner, mande para a saída padrão ou para um volume, ou ele some junto com o pod, justo quando era preciso.
- **Os meus números são de um heap de 128 MB.** Servem para reconhecer a forma. Em um heap grande, as pausas e os intervalos são outros.

## Documentation Links

- [The java command, Java 25: unified logging with -Xlog](https://docs.oracle.com/en/java/javase/25/docs/specs/man/java.html) - doc
- [JEP 271: Unified GC Logging](https://openjdk.org/jeps/271) - doc
- [Oracle: G1 Garbage Collector Tuning, Java 25](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector-tuning.html) - doc
- [HotSpot Glossary: safepoint](https://openjdk.org/groups/hotspot/docs/HotSpotGlossary.html) - doc
