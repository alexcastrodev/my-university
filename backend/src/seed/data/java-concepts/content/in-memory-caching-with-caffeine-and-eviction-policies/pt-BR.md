---
version: 1.0
updatedAt: 2026-12-23
title: "Cache em memória com Caffeine e políticas de despejo"
summary: "Com o cache cheio, quem sai? No mesmo tamanho, o LRU acertou 34% das leituras e o Caffeine, 44%. Em um laço, 0% contra 72%. E como continuar respondendo com o banco fora do ar."
---
## Objective

Um `ConcurrentHashMap` usado como cache funciona no primeiro dia. Ele não tem limite, então cresce até acabar a memória. Quando você põe um limite, aparece uma pergunta: com o cache cheio, **quem sai?**

A resposta de sempre é LRU: quem está há mais tempo sem ser usado. É simples, está em todo curso, e perde para ideias mais novas que custam o mesmo.

Este conceito compara três políticas com os mesmos acessos, e mostra o **Caffeine**, a biblioteca que o Spring Boot usa para cache local, com os detalhes que importam em produção.

## Use Cases

- **Dados muito lidos e que mudam pouco**: produtos, permissões, configuração, câmbio.
- **Cálculos caros** com entradas que se repetem.
- **Na frente do Redis**, para economizar a viagem de rede das chaves mais pedidas.
- **Substituir um `static Map`** que ninguém nunca esvazia.

## Deep Dive

### Poucas chaves recebem quase tudo

Na maioria dos sistemas, os acessos são concentrados. Simulei 1 milhão de leituras sobre 100.000 produtos, com alguns muito mais populares que outros (uma distribuição de Zipf, expoente 0,9):

| O cache guarda | Acertos |
|---|---|
| 1% dos produtos | 44,5% |
| 5% | 59,5% |
| 10% | 66,2% |
| 20% | 74,2% |
| 50% | 85,1% |

O primeiro 1% vale 44 pontos. Ir de 20% para 50% custa 30 vezes isso, e dá 11. Um cache pequeno resolve a maior parte, e dobrar ajuda cada vez menos.

### Quem sai quando está cheio

As mesmas leituras, sempre com lugar para 1.000 itens:

| Acessos | LRU | SIEVE | Caffeine |
|---|---|---|---|
| produtos populares | 34,2% | 44,8% | 44,0% |
| os mesmos, mais um job que lê tudo de vez em quando | 28,4% | 37,3% | 35,5% |
| um laço sobre 1.200 itens | **0%** | **0%** | **72,1%** |

O LRU dá lugar a qualquer um que chega. Um produto pedido uma única vez tira um que é pedido a cada minuto, e sai depois sem nunca ter sido útil. E no laço de 1.200 com lugar para 1.000, ele sempre joga fora exatamente o que vai ser preciso em seguida: zero acertos.

O **TinyLFU**, a ideia por trás do Caffeine, pergunta antes de deixar entrar: "você é mais frequente que quem sairia?". Ele guarda uma contagem aproximada de cada chave, em pouquíssima memória, no estilo de um filtro de Bloom. As contagens são cortadas pela metade de tempos em tempos, para que o sucesso de ontem não fique para sempre.

O **SIEVE**, de 2024, é ainda mais simples que o LRU: uma fila, um bit "foi visitado" por item, e um ponteiro que anda por ela tirando quem não foi visitado. Um acerto só marca o bit, sem mover nada, então não precisa de lock. No paper, sobre 1.559 registros de acessos reais, ele teve a menor taxa de erros em mais de 45% deles. O meu laço mostra que nenhuma política ganha em tudo.

Você não precisa implementar nenhuma. Precisa saber que a política importa, e medir com os seus acessos.

### Usando o Caffeine

A dependência é `com.github.ben-manes.caffeine:caffeine`:

```java
LoadingCache<Integer, Product> products = Caffeine.newBuilder()
        .maximumSize(10_000)
        .refreshAfterWrite(Duration.ofMinutes(1))
        .expireAfterWrite(Duration.ofMinutes(10))
        .recordStats()
        .build(repository::find);

Product p = products.get(42);
```

São dois tempos, e fazem coisas diferentes:

- **`expireAfterWrite`**: depois de 10 minutos, o valor não vale mais. Quem pedir espera a carga.
- **`refreshAfterWrite`**: depois de 1 minuto, o primeiro que pedir dispara uma recarga em segundo plano, e ninguém espera. Enquanto isso, o valor velho é servido.

Com 200 leitores ao mesmo tempo em um valor que já passou do tempo de recarga, e uma consulta de 200 ms, houve 1 consulta, e o leitor mais lento esperou 4 ms.

O par também protege contra um banco que cai. Com ele fora, a recarga falhou, o Caffeine registrou um aviso, e o `get` **continuou devolvendo o valor velho**. O erro só chegou a quem chamou depois do `expireAfterWrite`. Então a distância entre os dois tempos é quanto você tolera de banco fora do ar.

### Carregue dentro do cache

```java
Integer v = cache.getIfPresent(key);          // 200 cargas
if (v == null) { v = load(key); cache.put(key, v); }

Integer w = cache.get(key, this::load);       // 1 carga
```

200 threads pediram a mesma chave ausente. Na primeira forma, todas viram que faltava, e todas foram ao banco. Na segunda, uma carrega e as outras esperam. Esse problema se chama **cache stampede**, e com Redis ele tem outros detalhes: veja `spring-cache-abstraction-and-redis`.

A função roda segurando um lock daquela parte da tabela, então não mexa no mesmo cache dentro dela.

### Quando os itens têm tamanhos diferentes

`maximumSize` conta itens. Mil nomes e mil PDFs são iguais para ele, e não para a sua memória:

```java
Cache<String, byte[]> files = Caffeine.newBuilder()
        .maximumWeight(10 << 20)                                  // 10 MB
        .weigher((String name, byte[] content) -> content.length)
        .build();
```

Coloquei 50 arquivos de 1 MB, e ficaram 10.

### Duas surpresas

**O objeto é o mesmo, não uma cópia.** Quem muda o que recebeu muda para todos:

```java
Cache<Integer, List<String>> tags = Caffeine.newBuilder().maximumSize(10).build();
tags.get(1, k -> new ArrayList<>(List.of("a"))).add("b");
tags.getIfPresent(1);   // [a, b]
```

Guarde coisas imutáveis: um `record`, `List.copyOf`.

**`null` não é guardado.** Se a função devolve `null`, a próxima chamada consulta de novo. Alguém pedindo ids que não existem passa pelo cache toda vez. Guarde um `Optional`, com um tempo menor.

## Trade-offs

- **Cada instância tem a sua cópia.** Com 5 instâncias, uma mudança aparece em cada uma em um momento diferente, e apagar em uma não apaga nas outras. Se todos precisam ver o mesmo, use um cache compartilhado, ou um tempo bem curto.
- **Ele disputa o heap.** Objetos que vivem muito pesam no trabalho do coletor de lixo. Comece com um pequeno, e olhe a tabela do começo.
- **Cache sem métrica é palpite.** `recordStats()` dá a taxa de acerto. Um cache com 5% de acertos é memória gasta, e mais um lugar para dados velhos.
- **A política importa menos que a chave.** Se a chave inclui a hora ou o id da requisição, nada nunca vai acertar.
- **Reiniciar esvazia tudo.** Logo depois de um deploy, o banco recebe a carga inteira. Saiba se ele aguenta.
- **Nem tudo precisa de cache.** Se a consulta leva 1 ms com o índice certo, o cache só acrescenta a chance de mostrar algo velho.

## Documentation Links

- [Einziger, Friedman and Manes, "TinyLFU: A Highly Efficient Cache Admission Policy"](https://arxiv.org/abs/1512.00727) - doc
- [Zhang et al., "SIEVE is Simpler than LRU" (NSDI 2024)](https://www.usenix.org/conference/nsdi24/presentation/zhang-yazhuo) - doc
- [Caffeine: Refresh](https://github.com/ben-manes/caffeine/wiki/Refresh) - doc
