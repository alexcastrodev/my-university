---
version: 1.1
updatedAt: 2026-12-24
title: "Otimização de Memória e Codificações Internas do Redis"
summary: Como funciona o formato compacto do Redis, onde ele acaba e uma técnica que reduziu a memória de 59 para 14 MB.
---
## Objective

Os mesmos dados podem ocupar 59 MB ou 14 MB no Redis. A diferença está em um formato interno compacto, usado enquanto o grupo é pequeno. Esta lição mostra onde fica o limite, uma técnica que economiza quatro vezes e o que fazer antes dela.

## Use Cases

- Reduzir a conta de memória.
- Descobrir quais chaves ocupam mais.
- Evitar que o servidor fique sem memória.

## Deep Dive

Rodei tudo com Redis 8.12.

### Primeiro, descubra quem ocupa

```bash
redis-cli --memkeys
redis-cli INFO memory
redis-cli MEMORY USAGE user:7
redis-cli OBJECT ENCODING user:7
```

Quase sempre a maior economia está aqui: chaves sem prazo, que ninguém mais lê. Corrija isso antes de mudar qualquer formato.

### O formato compacto

Um hash pequeno é guardado como uma lista em sequência (`listpack`), sem ponteiros internos. Quando ele cresce, vira uma tabela de verdade:

| Hash | Formato | Memória |
|---|---|---|
| 512 campos | `listpack` | 5,8 kB |
| 513 campos | `hashtable` | **22,9 kB** |

**Um campo a mais, e quatro vezes mais memória.** O mesmo acontece se um único valor passa de 64 bytes. Remover campos não o traz de volta ao formato compacto.

| Tipo | Limite de itens | Limite do valor |
|---|---|---|
| Hash | 512 | 64 bytes |
| Set | 128 (512 se todos são inteiros) | 64 bytes |
| Sorted set | 128 | 64 bytes |

Livros antigos citam outros números. Veja os seus com `CONFIG GET '*max-listpack*'`.

### Junte chaves pequenas

Cada chave tem um custo fixo, além do valor. Com 1 milhão de nomes curtos:

```text
SET user:123456:name ana
HSET user:1234 56 ana
```

| | Memória |
|---|---|
| Uma chave para cada | 59 MB |
| Hashes com 100 campos cada | **14 MB** |

O número é dividido em dois: o começo é a chave, e os dois últimos dígitos são o campo. Cada hash fica abaixo do limite.

Você perde algo: a leitura fica menos clara, e o prazo é por campo (`HEXPIRE`), e não por chave. Vale a pena com **milhões** de valores pequenos.

### Coloque um teto

```ini
maxmemory 2gb
maxmemory-policy allkeys-lru
```

Por padrão não há limite, e o Redis cresce até o sistema matá-lo. Ao chegar ao teto:

| Política | O que faz | Para |
|---|---|---|
| `noeviction` (padrão) | recusa escritas | dados que não podem ser perdidos |
| `allkeys-lru` | apaga os usados há mais tempo | cache |
| `volatile-ttl` | apaga os que expiram primeiro | cache e dados misturados |

Deixe folga na máquina: ao salvar no disco, o Redis pode precisar de mais memória por um tempo.

## Trade-offs

- **Aumentar os limites do formato compacto economiza memória e gasta CPU:** nele, o Redis procura de item em item.
- **Encurtar nomes ajuda pouco** e deixa tudo mais difícil de entender. Comece pelos prazos.
- **Meça com os seus dados,** com `MEMORY USAGE`, antes de mudar o código.

## Documentation Links

- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013), Chapter 9, "Reducing memory use," Sections 9.1-9.3, p. 209-226] - doc
- [Redis Documentation: Memory optimization (special encodings, hash-based plain key-value store pattern)](https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/) - doc
- [Redis Documentation: OBJECT ENCODING](https://redis.io/docs/latest/commands/object-encoding/) - doc
- [Redis Documentation: GETRANGE / SETRANGE](https://redis.io/docs/latest/commands/getrange/) - doc
- [Redis Documentation: GETBIT / SETBIT](https://redis.io/docs/latest/commands/setbit/) - doc
- [Redis Documentation: HyperLogLog](https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/) - doc
- [Redis Documentation: Sets (set-max-listpack-entries, Redis 7.2)](https://redis.io/docs/latest/develop/data-types/sets/) - doc
