---
version: 1.1
updatedAt: 2026-12-24
title: "ZGC Coleta Concorrente: Colored Pointers e Allocation Stalls"
summary: Como o ZGC mantém pausas abaixo de um milissegundo, uma comparação medida com o G1 e por que a aplicação ainda pode esperar quando falta memória.
---
## Objective

O ZGC é um coletor de lixo com pausas de menos de um milissegundo, mesmo com um heap muito grande. Mas "pausa curta" não significa "nunca espera". Esta lição explica como ele funciona, compara com o G1 e mostra o que acontece quando falta memória.

## Use Cases

- Reduzir as respostas mais lentas de uma API.
- Decidir entre o G1 e o ZGC.
- Entender `Allocation Stall` no log.

## Deep Dive

Rodei tudo com o JDK 25: 4 threads criando objetos sem parar, por 6 segundos.

### A ideia

O G1 para a aplicação para mover objetos. O ZGC os move **enquanto a aplicação roda**. Para isso, ele usa alguns bits da própria referência, a "cor", para saber se aquele endereço ainda vale. Ao ler uma referência, um pequeno trecho de código verifica a cor e corrige o endereço se for preciso.

Você não vê nada disso no código. O custo está nessa verificação e em mais CPU e memória.

### A comparação

| Coletor e heap | Maior pausa no log | Maior espera da aplicação | Trabalho feito |
|---|---|---|---|
| G1, 2 GB | 22,5 ms | 23,3 ms | 6,56 milhões de lotes |
| Parallel, 2 GB | 39,3 ms | 39,5 ms | 6,52 milhões |
| **ZGC, 2 GB** | **0,014 ms** | **2,9 ms** | 5,22 milhões |
| **ZGC, 512 MB** | **0,009 ms** | **4,9 ms** | 3,53 milhões |

Duas lições:

1. O ZGC reduziu a maior espera em 8 vezes e fez 20% menos trabalho.
2. A espera da aplicação foi muito maior do que a pausa no log.

### De onde vem a diferença: `Allocation Stall`

No meu teste, as threads criam objetos mais rápido do que o ZGC limpa. Quando a memória acaba, a thread que pediu **espera**. O ZGC não conta isso como pausa, porque as outras podem continuar. Para o usuário, é a mesma coisa.

Com 512 MB, houve 3.240 linhas com `Allocation Stall` no log. Com 2 GB, 519.

```bash
grep -c 'Allocation Stall' gc.log
```

Se não for zero:

1. **Aumente o heap.** É o que resolve na maioria das vezes. O ZGC precisa de espaço livre para trabalhar com calma.
2. Crie menos objetos (veja `async-profiler-and-flame-graphs`).
3. Verifique se sobra CPU: o ZGC trabalha ao mesmo tempo que a aplicação.

### Como ligar

```
-XX:+UseZGC -Xmx4g -Xlog:gc*:file=gc.log
```

Não há quase mais nada para ajustar. No JDK 25, o ZGC é sempre geracional. A opção `-XX:+ZGenerational`, do JDK 21, não é mais necessária.

### Quando escolher

| Situação | Escolha |
|---|---|
| aplicação comum, heap de até alguns GB | G1, o padrão |
| as respostas mais lentas importam, e sobra memória | **ZGC** |
| processamento à noite, em que só o tempo total importa | Parallel |
| container com uma CPU ou pouca memória | não o ZGC |

## Trade-offs

- **Ele não resolve lentidão que vem do banco ou de um lock.** Veja no log se as pausas coincidem com os pedidos lentos.
- **Ele usa mais memória do que o G1** para a mesma aplicação. Deixe folga no limite do container.
- **O teste precisa ser com a sua aplicação.** O meu cria objetos em um ritmo exagerado, para mostrar o limite.

## Documentation Links

- [JEP 439: Generational ZGC](https://openjdk.org/jeps/439) — doc
- [JEP 474: ZGC: Generational Mode by Default](https://openjdk.org/jeps/474) — doc
- [JEP 490: ZGC: Remove the Non-Generational Mode](https://openjdk.org/jeps/490) — doc
- [The Z Garbage Collector — HotSpot GC Tuning Guide, Java SE 25](https://docs.oracle.com/en/java/javase/25/gctuning/z-garbage-collector.html) — doc
