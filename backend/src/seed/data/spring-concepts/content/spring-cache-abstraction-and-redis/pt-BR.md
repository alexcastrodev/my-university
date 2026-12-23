---
version: 1.0
updatedAt: 2026-12-23
title: "Cache no Spring: @Cacheable e Redis"
summary: "O que @Cacheable não decide por você: validade, evicção junto com a transação, formato no Redis e o cache stampede. Com a medição que mostra sync = true sem efeito na configuração padrão do Redis, e como a aplicação se comporta com o cache fora do ar."
---
## Objective

`@Cacheable` guarda o resultado de um método e o devolve na próxima chamada com os mesmos argumentos, sem executar o método. Custa uma linha, e cria quatro perguntas que a linha não responde: por quanto tempo o valor vale, quem o apaga quando o dado muda, o que acontece quando cem requisições chegam logo depois de ele vencer, e o que acontece quando o cache está fora do ar.

A terceira tem nome, **cache stampede**. Vattani, Chierichetti e Lowenstein a descrevem em um paper de 2015 com uma conta simples: com 10 acessos por segundo e 3 segundos para recalcular, 30 requisições vão recalcular o mesmo item. A carga chega ao banco no exato momento em que ele perdeu a proteção.

Este concept responde às quatro com Spring Boot 4.2.1 e Valkey 8 (compatível com Redis), e mostra uma opção que não faz o que o nome sugere.

## Use Cases

- **Dados muito lidos e pouco alterados**: catálogo, configuração, cotação.
- **Resultados caros de calcular**, como um relatório ou a chamada a uma API paga.
- **Compartilhar o resultado entre instâncias** da mesma aplicação, o que um cache local não faz.

Não use cache para esconder uma consulta sem índice. Corrija a consulta, e depois veja se ainda precisa de cache.

## Deep Dive

### O mínimo

```java
@EnableCaching
@SpringBootApplication
class Application {}

@Service
class PriceService {
    @Cacheable("prices")
    public String price(String sku) { return slowLookup(sku); }

    @CacheEvict("prices")
    public void change(String sku, String price) { ... }
}
```

Com `spring-boot-starter-cache` e `spring-boot-starter-data-redis`, o Boot configura o Redis como armazenamento. Sem Redis no classpath, ele usa um mapa em memória, sem expiração e sem limite de tamanho.

`@Cacheable` é aplicado por um proxy: uma chamada por `this` executa o método todas as vezes (veja `spring-aop-proxies-aspects-and-self-invocation`).

### Defina sempre uma expiração

```properties
spring.cache.redis.time-to-live=10m
```

Sem ela, uma entrada no Redis nunca vence. O TTL é o tempo máximo que dura um erro na sua evicção, e sempre existe um que ninguém previu: uma alteração feita direto no banco, outro serviço, um script.

### O stampede, e a opção que não ajuda

50 threads pedem a mesma chave ausente, e a carga leva 100 ms:

| Configuração | Cargas |
|---|---|
| `@Cacheable` | 50 |
| `@Cacheable(sync = true)`, cache local | 1 |
| `@Cacheable(sync = true)`, Redis com o padrão do Boot | **50** |
| `@Cacheable(sync = true)`, Redis com writer que usa lock | 1 |

`sync = true` **pede** ao provedor que calcule uma vez só, e cada um atende do seu jeito. O writer que o Boot configura para o Redis não usa lock, então a opção é aceita e não tem efeito. Para funcionar:

```java
@Bean
RedisCacheManager cacheManager(RedisConnectionFactory connections) {
    var config = RedisCacheConfiguration.defaultCacheConfig()
        .entryTtl(Duration.ofMinutes(10))
        .serializeValuesWith(SerializationPair.fromSerializer(RedisSerializer.json()));
    return RedisCacheManager.builder(RedisCacheWriter.lockingRedisCacheWriter(connections))
        .cacheDefaults(config)
        .build();
}
```

O lock é do **cache inteiro**, e não da chave, então carregar um preço faz os outros preços esperarem. O paper segue outro caminho, sem lock: cada leitor pode decidir, por sorteio e com chance maior perto do vencimento, renovar o valor antes da hora. Na prática, duas medidas baratas resolvem a maioria dos casos: uma variação aleatória no TTL, para as chaves não vencerem juntas, e um cache local pequeno na frente do Redis.

### O que vai para o Redis

Por padrão, o valor é gravado com a serialização do Java. Um `record` simples falha:

```
IllegalStateException: Cannot serialize value of type Money without a serializer
```

Acrescentar `implements Serializable` faz o erro sumir e cria dois problemas: o conteúdo não pode ser lido por fora, e uma mudança na classe pode quebrar a leitura do que já está gravado. Use JSON, como na configuração acima, e mude o nome do cache quando o formato mudar (`prices-v2`).

### Null também é guardado

Um método que devolvia `null` foi chamado duas vezes, e executou uma. Isso é bom, porque protege o banco de buscas repetidas por algo que não existe. É ruim quando o item é criado logo em seguida. Escolha:

```java
@Cacheable(cacheNames = "prices", unless = "#result == null")
```

### Evicção e a transação

`@CacheEvict` age depois que o método retorna, e não faz nada se ele lançar exceção. Quando é chamado dentro de uma transação maior, isso ainda é **antes** do commit. Nesse intervalo, outra requisição pode ler o valor antigo no banco e guardá-lo de novo, e ele fica errado até o TTL.

`RedisCacheManager.builder(...).transactionAware()` adia a evicção. Lendo o cache de dentro da transação, 150 ms depois da evicção:

| Cache manager | Dentro da transação | Depois do commit |
|---|---|---|
| padrão do Boot | já removido | removido |
| `transactionAware()` | ainda lá | removido |

Um segundo detalhe: com o cliente Lettuce, que é o padrão, o Spring Data Redis grava e remove de forma **assíncrona**. O método retorna antes de o Redis aplicar a mudança, e uma leitura feita logo após a evicção ainda pode encontrar o valor antigo. Quando isso importa, por exemplo em um teste, configure o writer com `immediateWrites()`.

Mesmo assim existe uma janela pequena entre o commit e a evicção. Um cache tem consistência eventual, e um dado que não pode estar velho por um segundo não deveria vir dele.

### Quando o Redis cai

A aplicação não passou sozinha a responder pelo banco. A chamada ao método falhou:

```
RedisConnectionFailureException: Unable to connect to Redis
```

Para um cache que é só otimização, trate a falha dele como uma ausência:

```java
@Configuration
class CacheErrors implements CachingConfigurer {
    @Override public CacheErrorHandler errorHandler() { return new LoggingCacheErrorHandler(); }
}
```

Com isso, o método executou normalmente com o Redis parado, e o erro foi para o log.

Defina também um timeout curto (`spring.data.redis.timeout=200ms`), ou cada requisição vai esperar por uma conexão que não vem. E verifique se o banco aguenta a carga sem o cache. Se não aguenta, o cache não é uma otimização, é uma parte obrigatória do sistema, e precisa ser operado como tal.

## Trade-offs

- **Local ou compartilhado.** Um cache local (Caffeine) não tem rede nem serialização, e cada instância tem a sua cópia, que pode discordar das outras. O Redis é compartilhado, custa uma viagem pela rede, e é mais uma coisa que cai.
- **TTL longo ou curto.** Um longo tira mais carga do banco e deixa erros vivos por mais tempo. Comece curto e aumente olhando a taxa de acerto.
- **A anotação é confortável e esconde a chave.** Por padrão a chave é formada por todos os argumentos. Um argumento que não muda o resultado, como um id de requisição, torna o cache inútil, e um que falta mistura dados entre usuários:
  ```java
  @Cacheable("orders")
  public List<Order> mine() { return orders.of(currentUser()); }   // mesma chave para todos
  ```
- **Dados pessoais pedem cuidado.** Uma vez no Redis, é mais um lugar para proteger, expirar e apagar.

## Documentation Links

- [Optimal Probabilistic Cache Stampede Prevention (Vattani, Chierichetti e Lowenstein, VLDB 2015)](https://doi.org/10.14778/2757807.2757813) - paper
- [Spring Framework Reference: Cache Abstraction](https://docs.spring.io/spring-framework/reference/integration/cache.html) - doc
- [Spring Framework Reference: Declarative Annotation-based Caching](https://docs.spring.io/spring-framework/reference/integration/cache/annotations.html) - doc
- [Spring Boot Reference: Caching](https://docs.spring.io/spring-boot/reference/io/caching.html) - doc
- [Spring Data Redis: Redis Cache](https://docs.spring.io/spring-data/redis/reference/redis/redis-cache.html) - doc
